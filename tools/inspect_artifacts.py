"""Static forensic inspector for PE binaries, UE4/UE5 .pak, UE5 .utoc, archives, and Electron .asar."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import struct
import subprocess
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pefile

import config

PROXY_DLL_NAMES = {
    "dxgi.dll",
    "d3d11.dll",
    "d3d12.dll",
    "d3d9.dll",
    "version.dll",
    "winmm.dll",
    "dwmapi.dll",
    "xinput1_3.dll",
    "xinput1_4.dll",
    "xinput9_1_0.dll",
    "dbghelp.dll",
    "dsound.dll",
    "msimg32.dll",
    "uxtheme.dll",
    "profapi.dll",
    "hid.dll",
    "opengl32.dll",
    "crypt32.dll",
}

NOTABLE_API_PATTERNS = re.compile(
    r"(LoadLibrary|GetProcAddress|VirtualProtect|VirtualAlloc|WriteProcessMemory|"
    r"CreateRemoteThread|SetWindowsHook|Detour|MH_|WinHttp|InternetOpen|"
    r"URLDownload|WSAStartup|connect|send|recv|RegSetValue|RegCreateKey|"
    r"ShellExecute|CreateProcess|NtQuery|LdrLoadDll|ReadProcessMemory|"
    r"CreateFileMapping|MapViewOfFile)",
    re.IGNORECASE,
)

FRAMEWORK_MARKERS = [
    "Electron",
    "Tauri",
    "UE4SS",
    "ReShade",
    "MinHook",
    "Detours",
    "Nullsoft",
    "NSIS",
    "Inno Setup",
    "PyInstaller",
    "Squirrel",
    "Cohtml",
    "PakFile",
    "IoStore",
    "LuaJIT",
    "imgui",
    "DirectX",
    "VMProtect",
    "Themida",
    "UPX",
    "Discord",
    "WebView2",
]

PACKER_SECTION_NAMES = {"upx0", "upx1", "upx2", ".vmp0", ".vmp1", ".themida", ".enigma", ".mpress", "aspack"}

URL_RE = re.compile(r"https?://[^\s\"'<>\\\x00]{4,180}", re.IGNORECASE)
ASCII_STR_RE = re.compile(rb"[\x20-\x7e]{5,}")
UTF16_STR_RE = re.compile(rb"(?:[\x20-\x7e]\x00){5,}")
WIN_PATH_RE = re.compile(r"[A-Za-z]:\\(?:[^\\/:*?\"<>|\r\n\x00]{1,64}\\){1,6}[^\\/:*?\"<>|\r\n\x00]{1,64}")

PAK_MAGIC = 0x5A6F12E1
UTOC_MAGIC = b"-==--==--==--==-"


def shannon_entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = Counter(data)
    length = len(data)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


def sha256_prefix(path: Path, length: int = 16) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(4 * 1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()[:length]


def extract_strings_bounded(path: Path, head_mb: int = 16, tail_mb: int = 4) -> tuple[list[str], bool]:
    size = path.stat().st_size
    limit = (head_mb + tail_mb) * 1024 * 1024
    partial = False
    with path.open("rb") as fh:
        if size <= limit:
            blob = fh.read()
        else:
            partial = True
            head = fh.read(head_mb * 1024 * 1024)
            fh.seek(max(0, size - tail_mb * 1024 * 1024))
            tail = fh.read()
            blob = head + b"\n" + tail

    strings: list[str] = []
    for m in ASCII_STR_RE.finditer(blob):
        strings.append(m.group(0).decode("ascii", errors="ignore"))
    for m in UTF16_STR_RE.finditer(blob):
        strings.append(m.group(0).decode("utf-16le", errors="ignore"))
    return strings, partial


def scan_indicators(strings: list[str]) -> dict[str, Any]:
    urls = sorted({m.group(0) for s in strings for m in URL_RE.finditer(s)})[:40]
    markers: dict[str, int] = {}
    for marker in FRAMEWORK_MARKERS:
        if len(marker) <= 5:
            pat = re.compile(rf"\b{re.escape(marker)}\b", re.IGNORECASE)
            hits = sum(1 for s in strings if pat.search(s))
        else:
            ml = marker.lower()
            hits = sum(1 for s in strings if ml in s.lower())
        if hits:
            markers[marker] = hits
    paths = sorted({m.group(0) for s in strings for m in WIN_PATH_RE.finditer(s)})[:30]
    return {"urls": urls, "markers": markers, "sample_paths": paths}


def inspect_pe(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {
        "kind": "pe",
        "path": str(path),
        "size": path.stat().st_size,
        "sha256_prefix": sha256_prefix(path, 64),
        "proxy_dll_candidate": path.name.lower() in PROXY_DLL_NAMES,
    }
    try:
        pe = pefile.PE(str(path), fast_load=False)
    except pefile.PEFormatError as exc:
        info["error"] = f"Not a valid PE file: {exc}"
        return info

    try:
        machine = pefile.MACHINE_TYPE.get(pe.FILE_HEADER.Machine, hex(pe.FILE_HEADER.Machine))
        ts = pe.FILE_HEADER.TimeDateStamp
        try:
            ts_iso = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
        except (OSError, ValueError, OverflowError):
            ts_iso = f"invalid({ts})"

        overlay_offset = pe.get_overlay_data_start_offset()
        file_size = info["size"]
        overlay_size = (file_size - overlay_offset) if overlay_offset is not None and overlay_offset < file_size else 0

        sections: list[dict[str, Any]] = []
        packer_flags: list[str] = []
        for sec in pe.sections:
            sname = sec.Name.rstrip(b"\x00").decode("ascii", errors="replace")
            ent = round(shannon_entropy(sec.get_data()), 3)
            flagged = sname.lower() in PACKER_SECTION_NAMES or ent > 7.3
            if sname.lower() in PACKER_SECTION_NAMES:
                packer_flags.append(f"section:{sname}")
            elif ent > 7.3 and sec.SizeOfRawData > 4096:
                packer_flags.append(f"high_entropy:{sname}({ent})")
            sections.append(
                {
                    "name": sname,
                    "virtual_size": sec.Misc_VirtualSize,
                    "raw_size": sec.SizeOfRawData,
                    "entropy": ent,
                    "flagged": flagged,
                }
            )

        imported_dlls: list[str] = []
        notable_apis: list[str] = []
        if hasattr(pe, "DIRECTORY_ENTRY_IMPORT"):
            for entry in pe.DIRECTORY_ENTRY_IMPORT:
                dll_name = entry.dll.decode("ascii", errors="replace")
                imported_dlls.append(dll_name)
                for imp in entry.imports:
                    if imp.name:
                        api = imp.name.decode("ascii", errors="replace")
                        if NOTABLE_API_PATTERNS.search(api):
                            notable_apis.append(f"{dll_name}!{api}")

        exports: list[dict[str, Any]] = []
        forwarded_exports = 0
        if hasattr(pe, "DIRECTORY_ENTRY_EXPORT"):
            for exp in pe.DIRECTORY_ENTRY_EXPORT.symbols:
                ename = exp.name.decode("ascii", errors="replace") if exp.name else f"ord_{exp.ordinal}"
                fwd = exp.forwarder.decode("ascii", errors="replace") if exp.forwarder else None
                if fwd:
                    forwarded_exports += 1
                exports.append({"name": ename, "ordinal": exp.ordinal, "forwarder": fwd})

        version_info: dict[str, str] = {}
        if hasattr(pe, "FileInfo"):
            for fi in pe.FileInfo:
                for sub in fi:
                    if getattr(sub, "Key", b"") == b"StringFileInfo":
                        for st in sub.StringTable:
                            for k, v in st.entries.items():
                                ks = k.decode("utf-8", errors="replace")
                                vs = v.decode("utf-8", errors="replace")
                                if vs:
                                    version_info[ks] = vs

        strings, partial = extract_strings_bounded(path)
        indicators = scan_indicators(strings)

        info.update(
            {
                "architecture": machine,
                "is_dll": pe.is_dll(),
                "is_exe": pe.is_exe(),
                "compile_timestamp_utc": ts_iso,
                "entry_point_rva": hex(pe.OPTIONAL_HEADER.AddressOfEntryPoint),
                "image_base": hex(pe.OPTIONAL_HEADER.ImageBase),
                "subsystem": pefile.SUBSYSTEM_TYPE.get(
                    pe.OPTIONAL_HEADER.Subsystem, hex(pe.OPTIONAL_HEADER.Subsystem)
                ),
                "overlay_offset": overlay_offset,
                "overlay_size": overlay_size,
                "packer_flags": packer_flags,
                "sections": sections,
                "imported_dlls": sorted(set(imported_dlls)),
                "notable_apis": sorted(set(notable_apis))[:60],
                "export_count": len(exports),
                "forwarded_export_count": forwarded_exports,
                "sample_exports": exports[:25],
                "version_info": version_info,
                "strings_partial_scan": partial,
                "indicators": indicators,
            }
        )
    finally:
        pe.close()

    return info


def _read_fstring(buf: bytes, offset: int) -> tuple[str, int]:
    (length,) = struct.unpack_from("<i", buf, offset)
    offset += 4
    if length == 0:
        return "", offset
    if length > 0:
        raw = buf[offset : offset + length]
        offset += length
        return raw.rstrip(b"\x00").decode("utf-8", errors="replace"), offset
    count = -length
    raw = buf[offset : offset + count * 2]
    offset += count * 2
    return raw.rstrip(b"\x00\x00").decode("utf-16le", errors="replace"), offset


def inspect_pak(path: Path) -> dict[str, Any]:
    size = path.stat().st_size
    info: dict[str, Any] = {"kind": "ue_pak", "path": str(path), "size": size}
    tail_len = min(size, 4096)
    with path.open("rb") as fh:
        fh.seek(size - tail_len)
        tail = fh.read(tail_len)

    magic_bytes = struct.pack("<I", PAK_MAGIC)
    pos = tail.rfind(magic_bytes)
    if pos == -1:
        info["error"] = "UE Pak magic 0x5A6F12E1 not found in file tail."
        return info

    # Determine footer fields relative to magic offset.
    # Modern v8+ footer ends with:
    #   [16B guid (v7+)] [1B bEncryptedIndex (v4+)] [4B Magic] [4B Version]
    #   [8B IndexOffset] [8B IndexSize] [20B IndexHash] [1B bFrozen (v9)] [N*32B CompressionMethods (v8+)]
    try:
        version, index_offset, index_size = struct.unpack_from("<IQQ", tail, pos + 4)
        index_hash = tail[pos + 24 : pos + 44].hex() if pos + 44 <= len(tail) else None
        encrypted_index = bool(tail[pos - 1]) if version >= 4 and pos >= 1 else False
        key_guid = tail[pos - 17 : pos - 1].hex() if version >= 7 and pos >= 17 else None

        after_hash = pos + 44
        frozen = False
        methods: list[str] = []
        if version >= 9 and after_hash < len(tail):
            # In v9 there is a 1-byte bFrozenIndex before compression methods; in v10+ it was removed.
            if version == 9:
                frozen = bool(tail[after_hash])
                after_hash += 1
        if version >= 8 and after_hash < len(tail):
            rem = len(tail) - after_hash
            slot_count = rem // 32
            for i in range(min(slot_count, 5)):
                raw_m = tail[after_hash + i * 32 : after_hash + (i + 1) * 32]
                m = raw_m.split(b"\x00", 1)[0].decode("ascii", errors="ignore").strip()
                if m:
                    methods.append(m)

        info.update(
            {
                "magic": hex(PAK_MAGIC),
                "pak_version": version,
                "encrypted_index": encrypted_index,
                "encryption_key_guid": key_guid,
                "index_offset": index_offset,
                "index_size": index_size,
                "index_hash_sha1": index_hash,
                "frozen_index": frozen,
                "compression_methods": methods,
            }
        )

        # Attempt to read mount point & entry list when index is unencrypted and in bounds.
        if not encrypted_index and 0 <= index_offset < size and index_size > 0 and index_offset + index_size <= size:
            read_len = min(index_size, 2 * 1024 * 1024)
            with path.open("rb") as fh:
                fh.seek(index_offset)
                idx_buf = fh.read(read_len)
            if len(idx_buf) >= 8:
                mount_point, cursor = _read_fstring(idx_buf, 0)
                info["mount_point"] = mount_point
                if version <= 9 and cursor + 4 <= len(idx_buf):
                    (entry_count,) = struct.unpack_from("<I", idx_buf, cursor)
                    cursor += 4
                    info["entry_count"] = entry_count
                    entries: list[dict[str, Any]] = []
                    for _ in range(min(entry_count, 100)):
                        try:
                            fname, cursor = _read_fstring(idx_buf, cursor)
                            if cursor + 28 > len(idx_buf):
                                break
                            offset, comp_size, uncomp_size, comp_method = struct.unpack_from("<QQQI", idx_buf, cursor)
                            cursor += 28 + 20  # skip SHA1 hash
                            if version >= 3 and comp_method != 0 and cursor + 4 <= len(idx_buf):
                                (blk_cnt,) = struct.unpack_from("<I", idx_buf, cursor)
                                cursor += 4 + blk_cnt * 16
                            if version >= 4 and cursor + 5 <= len(idx_buf):
                                cursor += 1 + 4  # flags + compression block size
                            entries.append(
                                {
                                    "name": fname,
                                    "offset": offset,
                                    "compressed_size": comp_size,
                                    "uncompressed_size": uncomp_size,
                                    "compression_method_index": comp_method,
                                }
                            )
                        except (struct.error, ValueError):
                            break
                    info["sample_entries"] = entries
                elif version >= 10:
                    if cursor + 4 <= len(idx_buf):
                        (entry_count,) = struct.unpack_from("<i", idx_buf, cursor)
                        info["num_entries_v10_plus"] = entry_count
                    info["index_note"] = (
                        "UE Pak v10+ uses encoded path-hash index; mount point extracted."
                    )
        elif encrypted_index:
            info["index_note"] = "Index is AES-encrypted; mount point and entries cannot be read without key."
    except struct.error as exc:
        info["error"] = f"Failed parsing pak footer: {exc}"
    return info


def inspect_utoc(path: Path) -> dict[str, Any]:
    size = path.stat().st_size
    info: dict[str, Any] = {"kind": "ue5_utoc", "path": str(path), "size": size}
    with path.open("rb") as fh:
        header = fh.read(144)
        if len(header) < 128 or header[:16] != UTOC_MAGIC:
            info["error"] = "Invalid IoStore .utoc magic header."
            return info

        # FIoStoreTocHeader layout (144 bytes)
        (
            version,
            _reserved0,
            _reserved1,
            header_size,
            entry_count,
            compressed_block_count,
            compressed_block_entry_size,
            comp_method_name_count,
            comp_method_name_len,
            comp_block_size,
            dir_index_size,
            partition_count,
            container_id,
        ) = struct.unpack_from("<BBHIIIIIIIIIQ", header, 16)

        # FIoStoreTocHeader layout (144 bytes):
        # 0..16   TocMagic
        # 16..64  Version(1), Reserved0(1), Reserved1(2), HeaderSize(4), EntryCount(4),
        #         CompressedBlockEntryCount(4), CompressedBlockEntrySize(4),
        #         CompressionMethodNameCount(4), CompressionMethodNameLength(4),
        #         CompressionBlockSize(4), DirectoryIndexSize(4), PartitionCount(4),
        #         ContainerId(8)
        # 64..80  EncryptionKeyGuid (16)
        # 80..81  ContainerFlags (1)
        # 81..84  Reserved3(1), Reserved4(2)
        # 84..88  TocChunkPerfectHashSeedsCount (4)
        # 88..96  PartitionSize (8)
        # 96..100 TocChunksWithoutPerfectHashCount (4)
        encryption_guid = header[64:80].hex()
        container_flags = header[80]
        toc_perfect_hash_seeds_count = struct.unpack_from("<I", header, 84)[0] if len(header) >= 88 else 0
        partition_size = struct.unpack_from("<Q", header, 88)[0] if len(header) >= 96 else 0
        toc_without_perfect_hash_count = struct.unpack_from("<I", header, 96)[0] if len(header) >= 100 else 0

        flags = {
            "compressed": bool(container_flags & (1 << 0)),
            "encrypted": bool(container_flags & (1 << 1)),
            "signed": bool(container_flags & (1 << 2)),
            "indexed": bool(container_flags & (1 << 3)),
            "on_demand": bool(container_flags & (1 << 4)),
        }

        info.update(
            {
                "utoc_version": version,
                "header_size": header_size,
                "entry_count": entry_count,
                "compressed_block_count": compressed_block_count,
                "compressed_block_entry_size": compressed_block_entry_size,
                "compression_method_name_count": comp_method_name_count,
                "compression_method_name_length": comp_method_name_len,
                "compression_block_size": comp_block_size,
                "directory_index_size": dir_index_size,
                "partition_count": partition_count,
                "partition_size": partition_size,
                "container_id": hex(container_id),
                "encryption_key_guid": encryption_guid,
                "container_flags_raw": hex(container_flags),
                "container_flags": flags,
                "perfect_hash_seeds_count": toc_perfect_hash_seeds_count,
                "chunks_without_perfect_hash_count": toc_without_perfect_hash_count,
            }
        )

        # Read compression method names using known header table offsets when feasible.
        methods: list[str] = []
        if 0 < comp_method_name_count <= 16 and 0 < comp_method_name_len <= 64:
            # Compute offset after chunk IDs (12B), offsets/lengths (10B), optional perfect hashes, and compressed blocks.
            base = header_size if 128 <= header_size <= 256 else 144
            chunks_bytes = entry_count * (12 + 10)
            ph_bytes = (toc_perfect_hash_seeds_count * 4) + (toc_without_perfect_hash_count * 4)
            blocks_bytes = compressed_block_count * compressed_block_entry_size
            # Signature block (if signed) precedes compression methods in v2+, so scan a bounded window too.
            cand_offset = base + chunks_bytes + ph_bytes + blocks_bytes
            if cand_offset + comp_method_name_count * comp_method_name_len <= size:
                fh.seek(cand_offset)
                raw_methods = fh.read(comp_method_name_count * comp_method_name_len)
                for i in range(comp_method_name_count):
                    chunk = raw_methods[i * comp_method_name_len : (i + 1) * comp_method_name_len]
                    name = chunk.split(b"\x00", 1)[0].decode("ascii", errors="ignore").strip()
                    if name and all(32 <= ord(ch) < 127 for ch in name):
                        methods.append(name)

        if not methods:
            # Fallback scan in last 512 KB for common UE compression method names.
            scan_len = min(size, 512 * 1024)
            fh.seek(max(0, size - scan_len))
            tail = fh.read(scan_len)
            for cname in (b"Oodle", b"Zlib", b"Zstd", b"LZ4", b"Gzip"):
                if cname in tail:
                    methods.append(cname.decode("ascii"))
        info["compression_methods"] = methods

        if flags["indexed"] and not flags["encrypted"] and dir_index_size > 0:
            read_len = min(size, 1024 * 1024)
            fh.seek(max(0, size - read_len))
            tail = fh.read(read_len)
            found = [
                m.group(0).decode("ascii", errors="ignore")
                for m in re.finditer(rb"[\x20-\x7e]{4,120}", tail)
            ]
            # Filter for plausible asset/mount paths
            path_strings = [
                s for s in found if ("/" in s or s.endswith((".uasset", ".umap", ".ubulk", ".json", ".ini")))
            ]
            info["sample_index_paths"] = path_strings[:50]
        elif flags["encrypted"]:
            info["index_note"] = "Container is encrypted; directory index cannot be extracted without AES key."

    return info


def inspect_asar(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"kind": "electron_asar", "path": str(path), "size": path.stat().st_size}
    js = (
        "const asar = require('@electron/asar');"
        f"const files = asar.listPackage({json.dumps(str(path))});"
        "console.log(JSON.stringify({count: files.length, sample: files.slice(0, 80)}));"
    )
    try:
        proc = subprocess.run(
            ["node", "-e", js],
            cwd=str(config.WORKSPACE_ROOT),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if proc.returncode == 0:
            info.update(json.loads(proc.stdout))
        else:
            info["error"] = proc.stderr.strip() or f"node exited {proc.returncode}"
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError) as exc:
        info["error"] = str(exc)
    return info


def inspect_archive_7z(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"kind": "archive_7z", "path": str(path), "size": path.stat().st_size}
    if not Path(config.SEVEN_ZIP).is_file():
        info["error"] = f"7-Zip not found at {config.SEVEN_ZIP}"
        return info
    try:
        proc = subprocess.run(
            [config.SEVEN_ZIP, "l", str(path)],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        lines = (proc.stdout or "").splitlines()
        info["exit_code"] = proc.returncode
        info["listing_preview"] = lines[:80]
        if proc.returncode != 0 and proc.stderr:
            info["stderr"] = proc.stderr.strip()[:400]
    except (OSError, subprocess.SubprocessError) as exc:
        info["error"] = str(exc)
    return info


def inspect_file(path: Path) -> dict[str, Any]:
    ext = path.suffix.lower()
    if ext in {".dll", ".exe", ".asi", ".flt", ".pyd"}:
        res = inspect_pe(path)
        if ext == ".exe" and Path(config.SEVEN_ZIP).is_file():
            res["archive_probe"] = inspect_archive_7z(path)
        return res
    if ext == ".pak":
        return inspect_pak(path)
    if ext == ".utoc":
        return inspect_utoc(path)
    if ext == ".asar":
        return inspect_asar(path)
    if ext in {".zip", ".7z", ".rar", ".tar", ".gz", ".xz"}:
        return inspect_archive_7z(path)
    return {
        "kind": "generic",
        "path": str(path),
        "size": path.stat().st_size,
        "sha256_prefix": sha256_prefix(path, 16),
    }


def render_markdown(results: list[dict[str, Any]]) -> str:
    lines: list[str] = ["# Artifact Inspection Report", ""]
    lines.append(f"- Generated: `{datetime.now(timezone.utc).isoformat()}`")
    lines.append(f"- Items inspected: **{len(results)}**")
    lines.append("")

    for r in results:
        lines.append(f"## `{r.get('path')}`")
        lines.append("")
        lines.append(f"- Kind: `{r.get('kind')}` | Size: `{r.get('size')}` bytes")
        if r.get("error"):
            lines.append(f"- Error: `{r['error']}`")
            lines.append("")
            continue

        if r["kind"] == "pe":
            lines.append(
                f"- Arch: `{r['architecture']}` | DLL: `{r['is_dll']}` | Compile UTC: `{r['compile_timestamp_utc']}`"
            )
            lines.append(
                f"- Entry: `{r['entry_point_rva']}` | Subsystem: `{r['subsystem']}` | Overlay: `{r['overlay_size']}` B"
            )
            if r["proxy_dll_candidate"]:
                lines.append(f"- **Proxy DLL candidate** (forwarded exports: {r['forwarded_export_count']}/{r['export_count']})")
            if r["packer_flags"]:
                lines.append(f"- Packer/entropy flags: {', '.join(f'`{x}`' for x in r['packer_flags'])}")
            if r["version_info"]:
                lines.append("- VersionInfo: " + ", ".join(f"`{k}={v}`" for k, v in r["version_info"].items()))
            if r["imported_dlls"]:
                lines.append("- Imported DLLs: " + ", ".join(f"`{d}`" for d in r["imported_dlls"][:20]))
            if r["notable_apis"]:
                lines.append("- Notable APIs: " + ", ".join(f"`{a}`" for a in r["notable_apis"][:25]))
            ind = r.get("indicators") or {}
            if ind.get("markers"):
                lines.append("- Framework markers: " + ", ".join(f"`{k} ({v})`" for k, v in ind["markers"].items()))
            if ind.get("urls"):
                lines.append("- URLs found: " + ", ".join(f"`{u}`" for u in ind["urls"][:15]))
            if r.get("archive_probe") and r["archive_probe"].get("exit_code") == 0:
                lines.append("- 7-Zip archive listing succeeded (self-extracting/installer container detected).")
        elif r["kind"] == "ue_pak":
            lines.append(
                f"- Pak v{r['pak_version']} | Encrypted index: `{r['encrypted_index']}` | "
                f"Compression: `{r['compression_methods']}`"
            )
            lines.append(f"- Index offset: `{r['index_offset']}` | Index size: `{r['index_size']}`")
            if r.get("mount_point") is not None:
                lines.append(f"- Mount point: `{r['mount_point']}`")
            if r.get("sample_entries"):
                lines.append(f"- Sample entries ({len(r['sample_entries'])} shown):")
                for e in r["sample_entries"][:20]:
                    lines.append(f"  - `{e['name']}` ({e['uncompressed_size']} B)")
            if r.get("index_note"):
                lines.append(f"- Note: {r['index_note']}")
        elif r["kind"] == "ue5_utoc":
            lines.append(
                f"- IoStore `.utoc` v{r['utoc_version']} | Entries: `{r['entry_count']}` | "
                f"Blocks: `{r['compressed_block_count']}` | Flags: `{r['container_flags']}`"
            )
            lines.append(f"- Compression: `{r['compression_methods']}` | Container ID: `{r['container_id']}`")
            if r.get("sample_index_paths"):
                lines.append("- Sample paths: " + ", ".join(f"`{p}`" for p in r["sample_index_paths"][:20]))
            if r.get("index_note"):
                lines.append(f"- Note: {r['index_note']}")
        elif r["kind"] == "electron_asar":
            lines.append(f"- Entries: `{r.get('count')}`")
            for s in (r.get("sample") or [])[:25]:
                lines.append(f"  - `{s}`")
        elif r["kind"] == "archive_7z":
            lines.append(f"- 7-Zip exit code: `{r.get('exit_code')}`")
            if r.get("listing_preview"):
                lines.append("```text")
                lines.extend(r["listing_preview"][:40])
                lines.append("```")

        lines.append("")
    return "\n".join(lines)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Inspect PE, UE Pak, UE5 IoStore .utoc, archives, and .asar.")
    parser.add_argument("target", help="File or directory to inspect")
    parser.add_argument("--out", default=None, help="Optional Markdown report output path")
    parser.add_argument("--json", dest="json_out", default=None, help="Optional JSON report output path")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    target = Path(args.target)
    if not target.exists():
        print(f"ERROR: target does not exist: {target}", file=sys.stderr)
        return 2

    files: list[Path]
    if target.is_file():
        files = [target]
    else:
        files = sorted(p for p in target.rglob("*") if p.is_file())

    results = [inspect_file(fp) for fp in files]
    md = render_markdown(results)

    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(md, encoding="utf-8")
        print(f"[inspect] MD report written: {out_path}")
    else:
        print(md)

    if args.json_out:
        jp = Path(args.json_out)
        jp.parent.mkdir(parents=True, exist_ok=True)
        jp.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"[inspect] JSON report written: {jp}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
