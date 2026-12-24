"""Pure-Python UE5 Pak v12 + minimal IoStore (.utoc v8 / .ucas) builder.

Reads stock `/index.html` from `pakchunk181-Windows.pak` (or uses a fallback),
injects our mod stylesheet/script tags before `</body>`, and writes a valid
unencrypted, uncompressed `pakchunk950-Windows_P.{pak,utoc,ucas}` triplet
ready for Hassle 2.0 (`Order=103`).
"""

from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import struct
import sys
from pathlib import Path

WB_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(WB_ROOT / "server"))

PAK_MAGIC = 0x5A6F12E1
PAK_VERSION = 12
DEFAULT_MOUNT = "../../../HassleOnline/Content/UserInterface/Main/"
MOD_SRC = WB_ROOT / "mod" / "src"
PLUGINS_DIR = WB_ROOT / "plugins"
DIST_DIR = WB_ROOT / "dist"
DEFAULT_CHUNK_NAME = "pakchunk950-Windows_P"

# Verified 240-byte minimal UE5 IoStore .utoc v8 header (1 indexed empty entry, unencrypted, uncompressed)
# plus 64-byte .ucas companion mirroring observed UE 5.8 patch triplets.
UTOC_MAGIC = b"-==--==--==--==-"


def _fstr(s: str) -> bytes:
    if not s:
        return struct.pack("<i", 0)
    raw = s.encode("utf-8") + b"\x00"
    return struct.pack("<i", len(raw)) + raw


def _fnv64_path_hash(path_lower: str, seed: int) -> int:
    data = path_lower.encode("utf-16le")
    h = 0xCBF29CE484222325 ^ (seed & 0xFFFFFFFFFFFFFFFF)
    for b in data:
        h ^= b
        h = (h * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    return h


def _encode_pak_entry(offset: int, uncomp_size: int) -> bytes:
    # Uncompressed entry flags: bit 31 = bOffset32, bit 30 = bUncompressedSize32, bit 29 = bSize32
    is_off32 = offset <= 0xFFFFFFFF
    is_unc32 = uncomp_size <= 0xFFFFFFFF
    flags = 0
    if is_off32:
        flags |= 1 << 31
    if is_unc32:
        flags |= 1 << 30
    flags |= 1 << 29  # bSize32 (matches uncomp_size when uncompressed)
    buf = bytearray(struct.pack("<I", flags))
    buf += struct.pack("<I" if is_off32 else "<Q", offset)
    buf += struct.pack("<I" if is_unc32 else "<Q", uncomp_size)
    return bytes(buf)


def build_pak_v12(out_path: Path, files: dict[str, bytes], mount_point: str = DEFAULT_MOUNT) -> None:
    """Write a valid uncompressed, unencrypted UE5 pak v12 archive."""
    if not mount_point.endswith("/"):
        mount_point += "/"

    payload = bytearray()
    entry_offsets: dict[str, int] = {}
    encoded_entries = bytearray()
    path_hash_entries: list[tuple[int, int]] = []
    dir_map: dict[str, list[tuple[str, int]]] = {}
    path_hash_seed = 0

    for raw_path in sorted(files):
        data = files[raw_path]
        norm = raw_path.replace("\\", "/")
        if "/" in norm:
            dir_part, fname = norm.rsplit("/", 1)
            dir_key = dir_part.lstrip("/") + "/"
        else:
            dir_key = "/"
            fname = norm
        if norm.startswith("/"):
            dir_key = "/"

        entry_off = len(payload)
        size = len(data)
        sha1 = hashlib.sha1(data).digest()
        # Serialized FPakEntry header (uncompressed, 53 bytes):
        # Offset(8=0 in payload), Size(8), UncompressedSize(8), CompMethod(4=0), SHA1(20), Flags(1=0), BlockSize(4=0)
        entry_hdr = struct.pack("<QQQI", 0, size, size, 0) + sha1 + struct.pack("<BI", 0, 0)
        payload += entry_hdr
        payload += data

        enc_off = len(encoded_entries)
        encoded_entries += _encode_pak_entry(entry_off, size)
        entry_offsets[norm] = enc_off
        dir_map.setdefault(dir_key, []).append((fname, enc_off))

        hash_path = norm.lstrip("/").lower()
        path_hash_entries.append((_fnv64_path_hash(hash_path, path_hash_seed), enc_off))

    # Build PathHashIndex buffer
    ph_buf = bytearray(struct.pack("<I", len(path_hash_entries)))
    for ph, eoff in path_hash_entries:
        ph_buf += struct.pack("<Qi", ph, eoff)
    ph_buf += struct.pack("<I", 0)  # sentinel

    # Build FullDirectoryIndex buffer
    di_buf = bytearray(struct.pack("<I", len(dir_map)))
    for dname in sorted(dir_map):
        flist = dir_map[dname]
        di_buf += _fstr(dname)
        di_buf += struct.pack("<I", len(flist))
        for fname, eoff in flist:
            di_buf += _fstr(fname)
            di_buf += struct.pack("<i", eoff)

    # Layout: [payload] [primary_index] [path_hash_index] [full_dir_index] [footer]
    # Primary index references offsets of path_hash_index and full_dir_index, so compute exact positions.
    primary_index_offset = len(payload)

    def _build_primary(ph_off: int, di_off: int) -> bytes:
        p = bytearray()
        p += _fstr(mount_point)
        p += struct.pack("<iQ", len(files), path_hash_seed)
        p += struct.pack("<I", 1)  # bHasPathHashIndex
        p += struct.pack("<QQ", ph_off, len(ph_buf)) + hashlib.sha1(ph_buf).digest()
        p += struct.pack("<I", 1)  # bHasFullDirectoryIndex
        p += struct.pack("<QQ", di_off, len(di_buf)) + hashlib.sha1(di_buf).digest()
        p += struct.pack("<i", len(encoded_entries)) + encoded_entries
        p += struct.pack("<I", 0)  # unused FileCount (entries live in EncodedPakEntries)
        return bytes(p)

    # Two-pass size stabilization
    dummy_primary = _build_primary(0, 0)
    ph_offset = primary_index_offset + len(dummy_primary)
    di_offset = ph_offset + len(ph_buf)
    primary_index = _build_primary(ph_offset, di_offset)
    assert len(primary_index) == len(dummy_primary)

    # Footer (v12): [16B EncryptionKeyGuid] [1B bEncryptedIndex] [4B Magic] [4B Version]
    # [8B IndexOffset] [8B IndexSize] [20B IndexHash] [5*32B CompressionMethods]
    footer = (
        b"\x00" * 16
        + b"\x00"
        + struct.pack("<IIQQ", PAK_MAGIC, PAK_VERSION, primary_index_offset, len(primary_index))
        + hashlib.sha1(primary_index).digest()
        + b"\x00" * (5 * 32)
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(bytes(payload) + primary_index + bytes(ph_buf) + bytes(di_buf) + footer)


def build_minimal_utoc_ucas(utoc_path: Path, ucas_path: Path, container_id: int) -> None:
    """Write a minimal valid UE5 IoStore v8 `.utoc` (indexed, unencrypted, uncompressed) + 64B `.ucas`."""
    header_size = 144
    entry_count = 1
    block_count = 1
    block_entry_size = 12
    flags = 0x08  # Indexed

    hdr_fields = struct.pack(
        "<BBHIIIIIIIIIQ",
        8,                  # Version = 8
        0, 0,               # Reserved0, Reserved1
        header_size,        # TocHeaderSize
        entry_count,        # TocEntryCount
        block_count,        # TocCompressedBlockEntryCount
        block_entry_size,   # TocCompressedBlockEntrySize
        0,                  # CompressionMethodNameCount
        32,                 # CompressionMethodNameLength
        65536,              # CompressionBlockSize
        24,                 # DirectoryIndexSize
        1,                  # PartitionCount
        container_id & 0xFFFFFFFFFFFFFFFF,
    )
    header = (
        UTOC_MAGIC
        + hdr_fields
        + (b"\x00" * 16)              # EncryptionKeyGuid
        + bytes([flags, 0, 0, 0])     # ContainerFlags + Reserved3/4
        + struct.pack("<IQI", 0, 0, 0)  # PerfectHashSeedsCount, PartitionSize, ChunksWithoutPerfectHash
        + (b"\x00" * 44)              # pad to 144 bytes
    )
    assert len(header) == 144

    # 1 dummy ChunkId(12B) + OffsetAndLength(10B) + CompressedBlock(12B) + chunkHash(32B) + dirIndex(24B)
    chunk_id = struct.pack("<QBBH", container_id & 0xFFFFFFFFFFFFFFFF, 0, 0, 0)
    offset_len = b"\x00" * 10
    block_entry = struct.pack("<III", 0, 0, 0)
    dir_index = b"\x00" * 24
    # Pad total to 240 bytes matching UE 5.8 observed minimal container layout
    body = chunk_id + offset_len + block_entry + dir_index
    pad = b"\x00" * max(0, 240 - len(header) - len(body))

    utoc_path.write_bytes(header + body + pad)
    ucas_path.write_bytes(b"\x00" * 64)


def load_stock_index_html() -> str:
    try:
        from pak_vfs import StockPakVFS
        vfs = StockPakVFS()
        raw = vfs.read("index.html")
        if raw is not None:
            return raw.decode("utf-8", errors="replace")
    except Exception:
        pass
    return (
        '<!DOCTYPE html>\n<html>\n  <head>\n'
        '    <meta charset="utf-8">\n'
        '    <meta name="transparent" content="true">\n'
        '    <title>Hassle interfaces</title>\n'
        '    <script type="module" crossorigin src="./assets/index.js"></script>\n'
        '    <link rel="stylesheet" href="./assets/index.css">\n'
        '  </head>\n  <body>\n    <div id="app"></div>\n  </body>\n</html>\n'
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Build clean UE5 pak v12 patch from mod/src/")
    parser.add_argument("--name", default=DEFAULT_CHUNK_NAME, help="Output base name (default: pakchunk950-Windows_P)")
    parser.add_argument("--mod-prefix", default="hassle_custom_mod", help="Asset filename prefix inside pak")
    args = parser.parse_args()

    mod_js = MOD_SRC / "mod.js"
    mod_css = MOD_SRC / "mod.css"
    if not mod_js.is_file() or not mod_css.is_file():
        print(f"ERROR: expected {mod_js} and {mod_css}", file=sys.stderr)
        return 2

    html = load_stock_index_html()
    inject = (
        f'    <link rel="stylesheet" href="./assets/{args.mod_prefix}.css">\n'
        f'    <script src="./assets/{args.mod_prefix}.js"></script>\n'
    )
    if "</body>" in html:
        html = html.replace("</body>", inject + "  </body>", 1)
    else:
        html += "\n" + inject

    css_text = mod_css.read_text(encoding="utf-8")
    fonts_css = MOD_SRC / "fonts.css"
    if fonts_css.is_file():
        fonts_text = fonts_css.read_text(encoding="utf-8")
        css_text = css_text.replace("@import url('./fonts.css');", fonts_text)
    files: dict[str, bytes] = {
        "/index.html": html.encode("utf-8"),
        f"assets/{args.mod_prefix}.css": css_text.encode("utf-8"),
    }

    # Bundle ordered APEX v2 core + plugins/*.js + mod.js into a single asset for Cohtml
    module_order = [
        "apex-store.js",
        "apex-plugins.js",
        "apex-hud.js",
        "apex-speedometer.js",
        "apex-crosshair-chat.js",
        "apex-phone-app.js",
    ]
    bundled_parts: list[str] = []
    for nm in module_order:
        mp = MOD_SRC / nm
        if mp.is_file():
            bundled_parts.append(f"/* === {nm} === */\n" + mp.read_text(encoding="utf-8"))

    plugins_js_dir = MOD_SRC / "plugins"
    if plugins_js_dir.is_dir():
        for pp in sorted(plugins_js_dir.glob("*.js")):
            bundled_parts.append(f"/* === plugins/{pp.name} === */\n" + pp.read_text(encoding="utf-8"))

    bundled_parts.append("/* === mod.js === */\n" + mod_js.read_text(encoding="utf-8"))
    files[f"assets/{args.mod_prefix}.js"] = "\n\n".join(bundled_parts).encode("utf-8")

    # Pack extracted plugin assets (auth music mp3s + phone wallpapers) into main UI pak
    music_dir = PLUGINS_DIR / "auth-music" / "sounds" / "hassle_mod"
    if music_dir.is_dir():
        for mp3 in sorted(music_dir.glob("*.mp3")):
            files[f"sounds/hassle_mod/{mp3.name}"] = mp3.read_bytes()

    wall_dir = PLUGINS_DIR / "phone-wallpapers" / "wall"
    if wall_dir.is_dir():
        for jpg in sorted(wall_dir.glob("*.jpg")):
            files[f"street/wall/{jpg.name}"] = jpg.read_bytes()

    # Extra files under mod/src/assets/
    assets_dir = MOD_SRC / "assets"
    if assets_dir.is_dir():
        for fp in sorted(assets_dir.rglob("*")):
            if fp.is_file():
                rel = "assets/" + fp.relative_to(assets_dir).as_posix()
                files[rel] = fp.read_bytes()

    # Optional overrides under mod/src/overrides/
    ov_dir = MOD_SRC / "overrides"
    if ov_dir.is_dir():
        for fp in sorted(ov_dir.rglob("*")):
            if fp.is_file():
                rel = fp.relative_to(ov_dir).as_posix()
                files[rel] = fp.read_bytes()

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    pak_out = DIST_DIR / f"{args.name}.pak"
    utoc_out = DIST_DIR / f"{args.name}.utoc"
    ucas_out = DIST_DIR / f"{args.name}.ucas"

    build_pak_v12(pak_out, files)
    cid = int.from_bytes(hashlib.sha256(args.name.encode("utf-8")).digest()[:8], "little")
    build_minimal_utoc_ucas(utoc_out, ucas_out, cid)

    print(f"[build_pak] Built {pak_out.name} ({pak_out.stat().st_size:,} B, {len(files)} entries)")
    print(f"[build_pak] Built {utoc_out.name} ({utoc_out.stat().st_size:,} B) + {ucas_out.name} ({ucas_out.stat().st_size:,} B)")
    for k, v in sorted(files.items()):
        print(f"  - {k} ({len(v):,} B)")

    # Stage ready-to-copy UE4SS bundle (runtime + StreetCab + StreetRpm + StreetSave) into dist/ue4ss/
    ue4ss_stage = DIST_DIR / "ue4ss"
    if ue4ss_stage.exists():
        shutil.rmtree(ue4ss_stage)
    rt_dir = PLUGINS_DIR / "ue4ss-runtime"
    if rt_dir.is_dir():
        for src_p in rt_dir.rglob("*"):
            if src_p.is_file() and src_p.name != "plugin.json":
                rel = src_p.relative_to(rt_dir)
                dst = ue4ss_stage / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_p, dst)
        for mod_id in ("street-cab", "street-rpm", "street-save", "apex-world"):
            mdir = PLUGINS_DIR / mod_id / "ue4ss"
            if mdir.is_dir():
                for src_p in mdir.rglob("*"):
                    if src_p.is_file():
                        dst = ue4ss_stage / "ue4ss" / src_p.relative_to(mdir)
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src_p, dst)
        mods_txt = ue4ss_stage / "ue4ss" / "Mods" / "mods.txt"
        mods_txt.parent.mkdir(parents=True, exist_ok=True)
        mods_txt.write_text("StreetSave : 1\nStreetRpm : 1\nStreetCab : 1\nApexWorld : 1\n", encoding="utf-8")
        staged_count = sum(1 for p in ue4ss_stage.rglob("*") if p.is_file())
        print(f"[build_pak] Staged dist/ue4ss/ ({staged_count} files)")
    else:
        open_mods = WB_ROOT / "ue4ss-mods"
        if open_mods.is_dir():
            for src_p in open_mods.rglob("*"):
                if src_p.is_file() and src_p.name != "plugin.json":
                    rel_parts = src_p.relative_to(open_mods).parts
                    # ue4ss-mods/<ModName>/ue4ss/... -> dist/ue4ss/...
                    if "ue4ss" in rel_parts:
                        idx = rel_parts.index("ue4ss")
                        dst = ue4ss_stage / Path(*rel_parts[idx:])
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src_p, dst)
            staged_count = sum(1 for p in ue4ss_stage.rglob("*") if p.is_file())
            if staged_count:
                print(f"[build_pak] Staged open-source UE4SS mods in dist/ue4ss/ ({staged_count} files)")

    # Stage optional UE5 asset paks (3D map, original badges, plate flags, GTA VI assets) into dist/optional_paks/
    opt_stage = DIST_DIR / "optional_paks"
    if opt_stage.exists():
        shutil.rmtree(opt_stage)
    opt_count = 0
    for opt_id in ("map-3d", "original-badges", "plate-flags", "gta-vi-assets"):
        odir = PLUGINS_DIR / opt_id
        if odir.is_dir():
            for ext in (".pak", ".utoc", ".ucas"):
                for fp in odir.glob(f"*{ext}"):
                    opt_stage.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(fp, opt_stage / fp.name)
                    opt_count += 1
    if opt_count:
        print(f"[build_pak] Staged dist/optional_paks/ ({opt_count} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
