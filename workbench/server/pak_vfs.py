"""Read-only UE5 Pak v11/v12 Virtual Filesystem with native Oodle decompression.

Indexes stock Hassle 2.0 UI pakchunks (`pakchunk166..183-Windows.pak` or any
stock pak mounted at `UserInterface/Main`) in memory without extracting 1.5 GB
of game assets to disk.
"""

from __future__ import annotations

import ctypes
import hashlib
import os
import struct
import threading
import zlib
from collections import OrderedDict
from pathlib import Path
from typing import Any

PAK_MAGIC = 0x5A6F12E1
DEFAULT_PAKS_DIR = os.environ.get(
    "HASSLE_PAKS_DIR",
    r"C:\Program Files (x86)\HASSLE GAMES\Hassle Online\HassleOnline\Content\Paks",
)
DEFAULT_OOZ_DLL = Path(__file__).resolve().parent.parent / "native" / "ooz_bridge" / "target" / "release" / "ooz_bridge.dll"
TARGET_MOUNT_SUBSTR = "userinterface/main"


def _read_fstring(buf: bytes, offset: int) -> tuple[str, int]:
    (length,) = struct.unpack_from("<i", buf, offset)
    offset += 4
    if length == 0:
        return "", offset
    if length > 0:
        raw = buf[offset : offset + length]
        return raw.rstrip(b"\x00").decode("utf-8", errors="replace"), offset + length
    count = -length
    raw = buf[offset : offset + count * 2]
    return raw.rstrip(b"\x00\x00").decode("utf-16le", errors="replace"), offset + count * 2


class OodleDecoder:
    def __init__(self, dll_path: Path = DEFAULT_OOZ_DLL) -> None:
        if not dll_path.is_file():
            raise FileNotFoundError(f"ooz_bridge.dll not found at {dll_path}")
        self._lib = ctypes.CDLL(str(dll_path))
        fn = self._lib.ooz_decompress
        fn.argtypes = [ctypes.c_char_p, ctypes.c_size_t, ctypes.c_char_p, ctypes.c_size_t]
        fn.restype = ctypes.c_int
        self._fn = fn

    def decompress(self, src: bytes, uncomp_size: int) -> bytes:
        dst = ctypes.create_string_buffer(uncomp_size)
        rc = self._fn(src, len(src), dst, uncomp_size)
        if rc != 0:
            raise RuntimeError(f"ooz_decompress failed with code {rc} (src={len(src)}, dst={uncomp_size})")
        return dst.raw


class PakEntryRef:
    __slots__ = ("pak_path", "pak_version", "methods", "entry_offset", "uncomp_size", "comp_idx")

    def __init__(
        self,
        pak_path: Path,
        pak_version: int,
        methods: list[str],
        entry_offset: int,
        uncomp_size: int,
        comp_idx: int,
    ) -> None:
        self.pak_path = pak_path
        self.pak_version = pak_version
        self.methods = methods
        self.entry_offset = entry_offset
        self.uncomp_size = uncomp_size
        self.comp_idx = comp_idx


class StockPakVFS:
    def __init__(
        self,
        paks_dir: str | Path = DEFAULT_PAKS_DIR,
        ooz_dll: Path = DEFAULT_OOZ_DLL,
        cache_max_bytes: int = 256 * 1024 * 1024,
    ) -> None:
        self.paks_dir = Path(paks_dir)
        self.decoder = OodleDecoder(ooz_dll)
        self.cache_max_bytes = cache_max_bytes
        self._cache: OrderedDict[str, bytes] = OrderedDict()
        self._cache_bytes = 0
        self._lock = threading.Lock()
        self._entries: dict[str, PakEntryRef] = {}
        self._display_names: dict[str, str] = {}
        self._indexed_paks: list[str] = []
        self._index_stock_ui_paks()

    def _index_stock_ui_paks(self) -> None:
        if not self.paks_dir.is_dir():
            raise FileNotFoundError(f"Paks directory not found: {self.paks_dir}")

        for pak_path in sorted(self.paks_dir.glob("pakchunk*-Windows.pak")):
            # Strictly skip patch/mod chunks (*_P.pak) so VFS always represents pure stock Hassle 2.0
            if "_P." in pak_path.name:
                continue
            self._try_index_pak(pak_path)

    def _try_index_pak(self, pak_path: Path) -> None:
        size = pak_path.stat().st_size
        if size < 221:
            return
        with pak_path.open("rb") as fh:
            tail_len = min(size, 4096)
            fh.seek(size - tail_len)
            tail = fh.read(tail_len)
            pos = tail.rfind(struct.pack("<I", PAK_MAGIC))
            if pos == -1:
                return
            ver, ioff, isz = struct.unpack_from("<IQQ", tail, pos + 4)
            encrypted = bool(tail[pos - 1]) if ver >= 4 and pos >= 1 else False
            if encrypted or ver < 10:
                return

            after_hash = pos + 44 + (1 if ver == 9 else 0)
            methods: list[str] = []
            for i in range((len(tail) - after_hash) // 32):
                raw_m = tail[after_hash + i * 32 : after_hash + (i + 1) * 32]
                name = raw_m.split(b"\x00", 1)[0].decode("ascii", errors="ignore").strip()
                if name:
                    methods.append(name)

            fh.seek(ioff)
            idx = fh.read(isz)
            mount, c = _read_fstring(idx, 0)
            if TARGET_MOUNT_SUBSTR not in mount.replace("\\", "/").lower():
                return

            _num_entries, _seed = struct.unpack_from("<iQ", idx, c)
            c += 12
            has_ph, = struct.unpack_from("<I", idx, c)
            c += 4
            if has_ph:
                c += 36
            has_di, = struct.unpack_from("<I", idx, c)
            c += 4
            if not has_di:
                return
            di_off, di_sz = struct.unpack_from("<QQ", idx, c)
            c += 36
            enc_size, = struct.unpack_from("<i", idx, c)
            c += 4
            enc_buf = idx[c : c + enc_size]

            fh.seek(di_off)
            di = fh.read(di_sz)
            dc = 0
            (dir_count,) = struct.unpack_from("<I", di, dc)
            dc += 4

            added = 0
            for _ in range(dir_count):
                dname, dc = _read_fstring(di, dc)
                (file_count,) = struct.unpack_from("<I", di, dc)
                dc += 4
                for _ in range(file_count):
                    fname, dc = _read_fstring(di, dc)
                    (enc_off,) = struct.unpack_from("<i", di, dc)
                    dc += 4
                    raw_rel = f"{dname}{fname}".replace("\\", "/").lstrip("/")
                    key = raw_rel.lower()

                    if enc_off < 0 or enc_off + 4 > len(enc_buf):
                        continue
                    (flags,) = struct.unpack_from("<I", enc_buf, enc_off)
                    is_off32 = bool(flags & (1 << 31))
                    is_unc32 = bool(flags & (1 << 30))
                    comp_idx = (flags >> 23) & 0x3F
                    ec = enc_off + 4
                    entry_offset = struct.unpack_from("<I" if is_off32 else "<Q", enc_buf, ec)[0]
                    ec += 4 if is_off32 else 8
                    uncomp_size = struct.unpack_from("<I" if is_unc32 else "<Q", enc_buf, ec)[0]

                    self._entries[key] = PakEntryRef(
                        pak_path=pak_path,
                        pak_version=ver,
                        methods=methods,
                        entry_offset=entry_offset,
                        uncomp_size=uncomp_size,
                        comp_idx=comp_idx,
                    )
                    self._display_names[key] = raw_rel
                    added += 1

            if added:
                self._indexed_paks.append(pak_path.name)

    def exists(self, rel_path: str) -> bool:
        key = rel_path.replace("\\", "/").lstrip("/").lower()
        return key in self._entries

    def list_files(self, prefix: str = "", limit: int = 500) -> list[str]:
        pref = prefix.replace("\\", "/").lstrip("/").lower()
        out = [self._display_names[k] for k in sorted(self._entries) if not pref or k.startswith(pref)]
        return out[:limit]

    def stats(self) -> dict[str, Any]:
        return {
            "paks_dir": str(self.paks_dir),
            "indexed_paks": self._indexed_paks,
            "file_count": len(self._entries),
            "cache_entries": len(self._cache),
            "cache_bytes": self._cache_bytes,
        }

    def read(self, rel_path: str, verify_sha1: bool = False) -> bytes | None:
        key = rel_path.replace("\\", "/").lstrip("/").lower()
        ref = self._entries.get(key)
        if ref is None:
            return None

        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
                return cached

        data = self._read_from_pak(ref, verify_sha1=verify_sha1)

        if len(data) <= self.cache_max_bytes:
            with self._lock:
                self._cache[key] = data
                self._cache.move_to_end(key)
                self._cache_bytes += len(data)
                while self._cache_bytes > self.cache_max_bytes and self._cache:
                    _old_k, old_v = self._cache.popitem(last=False)
                    self._cache_bytes -= len(old_v)

        return data

    def _read_from_pak(self, ref: PakEntryRef, verify_sha1: bool = False) -> bytes:
        with ref.pak_path.open("rb") as fh:
            fh.seek(ref.entry_offset)
            hdr = fh.read(48)
            _off_field, comp_size, uncomp_size, comp_method = struct.unpack_from("<QQQI", hdr, 0)
            entry_hash = hdr[28:48]

            if comp_method == 0:
                _flags_blk = fh.read(5)  # 1B flags + 4B compression block size
                raw = fh.read(uncomp_size)
                if verify_sha1 and hashlib.sha1(raw).digest() != entry_hash:
                    raise ValueError(f"SHA-1 mismatch for uncompressed entry at {ref.entry_offset} in {ref.pak_path.name}")
                return raw

            # Compressed entry: block_count(4B) + block_count*(start:Q, end:Q) + flags(1B) + block_size(4B)
            (block_count,) = struct.unpack("<I", fh.read(4))
            blocks = [struct.unpack("<QQ", fh.read(16)) for _ in range(block_count)]
            _flags, block_size = struct.unpack("<BI", fh.read(5))

            method_idx = comp_method - 1
            method_name = ref.methods[method_idx].lower() if 0 <= method_idx < len(ref.methods) else ""

            out = bytearray()
            remaining = uncomp_size
            for start, end in blocks:
                abs_start = ref.entry_offset + start if ref.pak_version >= 7 else start
                abs_end = ref.entry_offset + end if ref.pak_version >= 7 else end
                blk_comp_len = abs_end - abs_start
                expected = min(block_size, remaining) if block_size > 0 else remaining
                fh.seek(abs_start)
                blk_src = fh.read(blk_comp_len)

                if method_name == "oodle":
                    blk_dst = self.decoder.decompress(blk_src, expected)
                elif method_name == "zlib":
                    blk_dst = zlib.decompress(blk_src)
                else:
                    raise NotImplementedError(f"Unsupported pak compression method '{method_name}' in {ref.pak_path.name}")

                out.extend(blk_dst[:expected])
                remaining -= len(blk_dst[:expected])

            result = bytes(out)
            if verify_sha1:
                # Note: UE stores SHA-1 of compressed payload stream in FPakEntry.Hash when compressed,
                # so callers comparing uncompressed data should check length/content directly.
                if len(result) != uncomp_size:
                    raise ValueError(f"Size mismatch: got {len(result)}, expected {uncomp_size}")
            return result


if __name__ == "__main__":
    vfs = StockPakVFS()
    print("VFS STATS:", vfs.stats())
    for test in ("index.html", "assets/index.css", "assets/index.js"):
        blob = vfs.read(test, verify_sha1=True)
        print(f"  {test}: {len(blob) if blob is not None else 'MISSING'} bytes | head={blob[:60] if blob else None!r}")
