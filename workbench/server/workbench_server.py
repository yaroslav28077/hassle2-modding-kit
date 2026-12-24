"""Local Live Cohtml UI Workbench dev server for Hassle 2.0.

Routes:
  - `/`                 -> Clean Ukrainian 2-pane Studio Shell (`studio.html`)
  - `/game/`            -> Exact 1920x1080 transparent Hassle 2.0 Cohtml viewport
  - `/__studio/*`       -> Studio CSS/JS
  - `/__workbench/*`    -> Cohtml runtime emulator + API
  - `/__mod/*`          -> Live mod files from `mod/src/`
  - `/custom-telemetry.txt` -> Live Lua-format telemetry
  - `/*`                -> Live stock `pakchunk166..183-Windows.pak` VFS (read-only)
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse
import struct

from pak_vfs import StockPakVFS

WB_ROOT = Path(__file__).resolve().parent.parent
SERVER_DIR = Path(__file__).resolve().parent
MOD_SRC_DIR = WB_ROOT / "mod" / "src"
MOD_ASSETS_DIR = MOD_SRC_DIR / "assets"
PLUGINS_DIR = WB_ROOT / "plugins"
DIST_DIR = WB_ROOT / "dist"
AUTH_MUSIC_DIR = PLUGINS_DIR / "auth-music" / "sounds" / "hassle_mod"
WALLPAPERS_DIR = PLUGINS_DIR / "phone-wallpapers" / "wall"
OVERRIDES_DIR = MOD_SRC_DIR / "overrides"

PAK_PREVIEW_MAP = {
    "gta-vi-assets": PLUGINS_DIR / "gta-vi-assets" / "pakchunk955-Windows_P.pak",
    "map-3d": PLUGINS_DIR / "map-3d" / "pakchunk952-Windows_P.pak",
    "original-badges": PLUGINS_DIR / "original-badges" / "pakchunk953-Windows_P.pak",
}

TEXT_EXTS = {".lua", ".js", ".mjs", ".css", ".json", ".txt", ".ini", ".html", ".md", ".svg"}


class PakAssetIndex:
    """Lightweight read-only index for uncompressed UE5 pak v11/v12 archives."""

    def __init__(self, pak_path: Path) -> None:
        self.pak_path = pak_path
        self.lock = threading.Lock()
        self.entries: dict[str, tuple[int, int]] = {}  # norm_path -> (file_offset, size)
        self.sorted_paths: list[str] = []
        self._loaded = False

    def _ensure_loaded(self) -> None:
        if self._loaded:
            return
        with self.lock:
            if self._loaded:
                return
            if not self.pak_path.is_file():
                self._loaded = True
                return
            with self.pak_path.open("rb") as f:
                f.seek(-221, 2)
                footer = f.read(221)
                _guid, _enc_idx, magic, ver, idx_off, idx_size = struct.unpack_from("<16sBIIQQ", footer, 0)
                if magic != 0x5A6F12E1 or ver not in (11, 12):
                    self._loaded = True
                    return
                f.seek(idx_off)
                idx = f.read(idx_size)
                mlen = struct.unpack_from("<i", idx, 0)[0]
                pos = 4 + abs(mlen) + 12  # mount + entry_count + seed
                has_ph = struct.unpack_from("<I", idx, pos)[0]
                pos += 4 + (36 if has_ph else 0)
                has_di = struct.unpack_from("<I", idx, pos)[0]
                pos += 4
                if not has_di:
                    self._loaded = True
                    return
                di_off, di_sz = struct.unpack_from("<QQ", idx, pos)
                pos += 36
                enc_len = struct.unpack_from("<i", idx, pos)[0]
                pos += 4
                enc_buf = idx[pos : pos + enc_len]
                f.seek(di_off)
                di = f.read(di_sz)

            p2 = 0
            ndirs = struct.unpack_from("<I", di, p2)[0]
            p2 += 4
            entries: dict[str, tuple[int, int]] = {}
            for _ in range(ndirs):
                dlen = struct.unpack_from("<i", di, p2)[0]
                p2 += 4
                dname = di[p2 : p2 + abs(dlen)].rstrip(b"\x00").decode("utf-8", "replace")
                p2 += abs(dlen)
                nfiles = struct.unpack_from("<I", di, p2)[0]
                p2 += 4
                for _ in range(nfiles):
                    flen = struct.unpack_from("<i", di, p2)[0]
                    p2 += 4
                    fname = di[p2 : p2 + abs(flen)].rstrip(b"\x00").decode("utf-8", "replace")
                    p2 += abs(flen)
                    eoff = struct.unpack_from("<i", di, p2)[0]
                    p2 += 4
                    norm = (dname + fname).replace("\\", "/").lstrip("/")
                    flags = struct.unpack_from("<I", enc_buf, eoff)[0]
                    comp_method = (flags >> 23) & 0x3F
                    if comp_method != 0:
                        continue
                    ep = eoff + 4
                    is_off32 = bool(flags & (1 << 31))
                    is_unc32 = bool(flags & (1 << 30))
                    off = struct.unpack_from("<I" if is_off32 else "<Q", enc_buf, ep)[0]
                    ep += 4 if is_off32 else 8
                    unc = struct.unpack_from("<I" if is_unc32 else "<Q", enc_buf, ep)[0]
                    entries[norm] = (off + 53, unc)
            self.entries = entries
            self.sorted_paths = sorted(entries.keys())
            self._loaded = True

    def list_entries(self, prefix: str = "", query: str = "", offset: int = 0, limit: int = 48) -> dict[str, Any]:
        self._ensure_loaded()
        pref = prefix.replace("\\", "/").lstrip("/")
        q = query.strip().lower()
        filtered = [
            p for p in self.sorted_paths
            if (not pref or p.startswith(pref)) and (not q or q in p.lower())
        ]
        total = len(filtered)
        safe_off = max(0, offset)
        safe_lim = max(1, min(120, limit))
        chunk = filtered[safe_off : safe_off + safe_lim]
        items = [
            {"path": p, "size": self.entries[p][1], "ext": Path(p).suffix.lower()}
            for p in chunk
        ]
        # Top sub-prefixes under current prefix for quick chips
        sub_prefixes: dict[str, int] = {}
        plen = len(pref)
        for p in self.sorted_paths:
            if pref and not p.startswith(pref):
                continue
            rest = p[plen:]
            if "/" in rest:
                key = rest.split("/", 1)[0]
                sub_prefixes[key] = sub_prefixes.get(key, 0) + 1
        return {
            "total": total,
            "offset": safe_off,
            "limit": safe_lim,
            "prefixes": sorted(sub_prefixes.items(), key=lambda kv: (-kv[1], kv[0]))[:40],
            "items": items,
        }

    def read_entry(self, rel_path: str) -> bytes | None:
        self._ensure_loaded()
        norm = rel_path.replace("\\", "/").lstrip("/")
        info = self.entries.get(norm)
        if not info:
            return None
        off, size = info
        with self.pak_path.open("rb") as f:
            f.seek(off)
            return f.read(size)


PAK_INDEXES: dict[str, PakAssetIndex] = {
    pid: PakAssetIndex(pp) for pid, pp in PAK_PREVIEW_MAP.items()
}


def build_catalog_payload() -> dict[str, Any]:
    plugins: list[dict[str, Any]] = []
    if PLUGINS_DIR.is_dir():
        for d in sorted(PLUGINS_DIR.iterdir()):
            if not d.is_dir():
                continue
            manifest_path = d / "plugin.json"
            manifest: dict[str, Any] = {}
            if manifest_path.is_file():
                try:
                    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                except Exception:
                    manifest = {}
            all_files = sorted(p for p in d.rglob("*") if p.is_file())
            total_bytes = sum(p.stat().st_size for p in all_files)
            files_info = [
                {
                    "path": p.relative_to(d).as_posix(),
                    "size": p.stat().st_size,
                    "ext": p.suffix.lower(),
                }
                for p in all_files[:200]
            ]
            plugins.append({
                "id": d.name,
                "name": manifest.get("name") or d.name,
                "type": manifest.get("type") or "plugin",
                "fileCount": len(all_files),
                "totalBytes": total_bytes,
                "manifest": manifest,
                "pakId": d.name if d.name in PAK_INDEXES else None,
                "files": files_info,
            })

    mod_files: list[dict[str, Any]] = []
    if MOD_SRC_DIR.is_dir():
        for p in sorted(MOD_SRC_DIR.rglob("*")):
            if p.is_file() and p.suffix.lower() in (".js", ".css", ".woff2"):
                mod_files.append({
                    "path": p.relative_to(MOD_SRC_DIR).as_posix(),
                    "size": p.stat().st_size,
                    "ext": p.suffix.lower(),
                })

    dist_files: list[dict[str, Any]] = []
    if DIST_DIR.is_dir():
        for p in sorted(DIST_DIR.rglob("*")):
            if p.is_file():
                dist_files.append({
                    "path": p.relative_to(DIST_DIR).as_posix(),
                    "size": p.stat().st_size,
                    "ext": p.suffix.lower(),
                })

    return {"plugins": plugins, "modFiles": mod_files, "distFiles": dist_files}

MIME_OVERRIDES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ttf": "font/ttf",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".txt": "text/plain; charset=utf-8",
}


def guess_mime(path_str: str) -> str:
    ext = Path(path_str).suffix.lower()
    if ext in MIME_OVERRIDES:
        return MIME_OVERRIDES[ext]
    mt, _ = mimetypes.guess_type(path_str)
    return mt or "application/octet-stream"


class WorkbenchState:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.state: dict[str, Any] = {
            "rpm": 2800,
            "maxRpm": 7200,
            "speed": 94,
            "gear": 3,
            "gas": 0.4,
            "brake": 0.0,
            "reverse": False,
            "modEnabled": True,
            "seq": 1,
        }
        self.discovery: dict[str, Any] = {"events": []}

    def update_state(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self.lock:
            for k, v in patch.items():
                if k in self.state:
                    self.state[k] = v
            return dict(self.state)

    def get_state(self) -> dict[str, Any]:
        with self.lock:
            return dict(self.state)

    def update_discovery(self, data: dict[str, Any]) -> None:
        with self.lock:
            self.discovery = {"events": list(data.get("events") or [])}

    def get_discovery(self) -> dict[str, Any]:
        with self.lock:
            return dict(self.discovery)

    def telemetry_line(self) -> str:
        s = self.get_state()
        rev = "R" if s.get("reverse") else "-"
        return f"rpm {s['seq']} {s['rpm']:.4f} {s['maxRpm']:.4f} {s['gas']:.3f} {s['brake']:.3f} {rev} 100.0\n"


def inject_game_html(stock_html: bytes) -> bytes:
    html = stock_html.decode("utf-8", errors="replace")
    base_inject = '\n    <base href="/">\n'
    head_inject = (
        '\n    <style>html,body{margin:0;padding:0;width:1920px;height:1080px;overflow:hidden;background:transparent!important;}</style>'
        '\n    <script src="/__workbench/dev_shim.js"></script>\n'
    )
    body_inject = (
        '\n    <link rel="stylesheet" href="/__mod/mod.css" data-wb-mod="1">'
        '\n    <script src="/__mod/mod.js" data-wb-mod="1"></script>\n'
    )

    if "<head>" in html:
        html = html.replace("<head>", "<head>" + base_inject, 1)
    else:
        html = base_inject + html

    if "</head>" in html:
        html = html.replace("</head>", head_inject + "  </head>", 1)
    else:
        html = head_inject + html

    if "</body>" in html:
        html = html.replace("</body>", body_inject + "  </body>", 1)
    else:
        html = html + body_inject

    return html.encode("utf-8")


class CloudMockVFS:
    """Fallback VFS for remote/Linux environments without Windows Hassle 2.0 game files."""

    def read(self, rel_path: str) -> bytes | None:
        return None

    def stats(self) -> dict[str, Any]:
        return {"mode": "cloud-mock", "file_count": 0, "indexed_paks": []}


def make_mock_svg(kind: str, label: str) -> bytes:
    safe_lbl = (label or kind).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")[:28]
    if kind == "arrow":
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
            '<path d="M32 6L52 54L32 42L12 54Z" fill="#60A5FA" stroke="#0B0F17" stroke-width="3" stroke-linejoin="round"/>'
            '</svg>'
        )
    elif kind == "login":
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">'
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0%" stop-color="#0b1326"/><stop offset="55%" stop-color="#172542"/><stop offset="100%" stop-color="#090d16"/>'
            '</linearGradient></defs>'
            '<rect width="1280" height="720" fill="url(#g)"/>'
            '<rect x="120" y="340" width="90" height="380" fill="#0d1729" opacity="0.9"/>'
            '<rect x="240" y="260" width="130" height="460" fill="#101d35" opacity="0.92"/>'
            '<rect x="920" y="290" width="140" height="430" fill="#0e192d" opacity="0.92"/>'
            '<rect x="1090" y="380" width="100" height="340" fill="#0c1524" opacity="0.9"/>'
            f'<text x="640" y="685" fill="rgba(255,255,255,0.22)" font-family="sans-serif" font-size="16" text-anchor="middle">cloud mock · {safe_lbl}</text>'
            '</svg>'
        )
    elif kind == "map-g":
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">'
            '<rect width="256" height="256" fill="#182230"/>'
            '<path d="M0 128H256M128 0V256M0 64H256M64 0V256M0 192H256M192 0V256" stroke="rgba(255,255,255,0.08)" stroke-width="2"/>'
            '<path d="M0 128H256M128 0V256" stroke="rgba(96,165,250,0.25)" stroke-width="6"/>'
            '</svg>'
        )
    elif kind == "map-b":
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272 184">'
            '<rect x="24" y="20" width="64" height="54" rx="4" fill="rgba(148,163,184,0.22)" stroke="rgba(226,232,240,0.3)" stroke-width="1"/>'
            '<rect x="152" y="96" width="88" height="60" rx="4" fill="rgba(96,165,250,0.16)" stroke="rgba(147,197,253,0.32)" stroke-width="1"/>'
            '</svg>'
        )
    else:
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">'
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0%" stop-color="#141c2c"/><stop offset="100%" stop-color="#0b1019"/>'
            '</linearGradient></defs>'
            '<rect width="320" height="200" fill="url(#g)"/>'
            '<rect x="1" y="1" width="318" height="198" rx="6" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>'
            f'<text x="160" y="106" fill="rgba(226,232,240,0.75)" font-family="sans-serif" font-size="14" text-anchor="middle">{safe_lbl}</text>'
            '</svg>'
        )
    return svg.encode("utf-8")


def make_handler(vfs: Any, wb: WorkbenchState, cloud_mock: bool = False):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:
            pass

        def _send_bytes(self, body: bytes, content_type: str, status: int = 200, no_store: bool = False) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            if no_store:
                self.send_header("Cache-Control", "no-store")
            else:
                self.send_header("Cache-Control", "public, max-age=300")
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, obj: Any, status: int = 200) -> None:
            self._send_bytes(
                json.dumps(obj, ensure_ascii=False, indent=2).encode("utf-8"),
                "application/json; charset=utf-8",
                status=status,
                no_store=True,
            )

        def _safe_join(self, root: Path, rel: str) -> Path | None:
            try:
                candidate = (root / rel.lstrip("/")).resolve()
                candidate.relative_to(root.resolve())
                return candidate
            except (ValueError, OSError):
                return None

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            route = unquote(parsed.path)

            if route in ("/", "/index.html"):
                p = SERVER_DIR / "studio.html"
                self._send_bytes(p.read_bytes(), MIME_OVERRIDES[".html"], no_store=True)
                return

            if route in ("/game", "/game/", "/game/index.html"):
                if cloud_mock:
                    mock_html = SERVER_DIR / "cloud_mock_game.html"
                    self._send_bytes(mock_html.read_bytes(), MIME_OVERRIDES[".html"], no_store=True)
                    return
                stock_html = vfs.read("index.html")
                if stock_html is None:
                    self._send_bytes(b"index.html not found in stock paks", "text/plain", status=500, no_store=True)
                    return
                self._send_bytes(inject_game_html(stock_html), MIME_OVERRIDES[".html"], no_store=True)
                return

            if route.startswith("/__studio/"):
                rel = route[len("/__studio/"):]
                fp = self._safe_join(SERVER_DIR, rel)
                if fp and fp.is_file() and fp.suffix.lower() in (".css", ".js", ".html"):
                    self._send_bytes(fp.read_bytes(), guess_mime(fp.name), no_store=True)
                    return
                self._send_bytes(b"not found", "text/plain", status=404, no_store=True)
                return

            if route in ("/custom-telemetry.txt", "/street-rpm.txt"):
                self._send_bytes(wb.telemetry_line().encode("utf-8"), "text/plain; charset=utf-8", no_store=True)
                return

            if route == "/__workbench/dev_shim.js":
                self._send_bytes((SERVER_DIR / "dev_shim.js").read_bytes(), MIME_OVERRIDES[".js"], no_store=True)
                return

            if route == "/__workbench/api/state":
                self._send_json(wb.get_state())
                return

            if route == "/__workbench/api/events":
                self._send_json(wb.get_discovery())
                return

            if route == "/__workbench/api/vfs":
                self._send_json(vfs.stats())
                return

            if route == "/__workbench/api/catalog":
                self._send_json(build_catalog_payload())
                return

            if route == "/__workbench/api/file":
                qs = parse_qs(parsed.query)
                root_name = (qs.get("root") or [""])[0]
                rel = (qs.get("path") or [""])[0]
                base_dir = PLUGINS_DIR if root_name == "plugins" else (MOD_SRC_DIR if root_name == "mod" else None)
                if base_dir is None or not rel:
                    self._send_json({"error": "bad params"}, status=400)
                    return
                fp = self._safe_join(base_dir, rel)
                if not fp or not fp.is_file():
                    self._send_json({"error": "not found"}, status=404)
                    return
                if fp.suffix.lower() not in TEXT_EXTS:
                    self._send_json({"error": "binary file"}, status=415)
                    return
                raw = fp.read_bytes()
                max_bytes = 180_000
                truncated = len(raw) > max_bytes
                text = raw[:max_bytes].decode("utf-8", errors="replace")
                self._send_json({"path": rel, "size": len(raw), "truncated": truncated, "text": text})
                return

            if route == "/__workbench/api/pak-list":
                qs = parse_qs(parsed.query)
                pak_id = (qs.get("id") or [""])[0]
                idx = PAK_INDEXES.get(pak_id)
                if not idx:
                    self._send_json({"error": "unknown pak id"}, status=404)
                    return
                prefix = (qs.get("prefix") or [""])[0]
                query = (qs.get("q") or [""])[0]
                try:
                    offset = int((qs.get("offset") or ["0"])[0])
                    limit = int((qs.get("limit") or ["48"])[0])
                except ValueError:
                    offset, limit = 0, 48
                res = idx.list_entries(prefix=prefix, query=query, offset=offset, limit=limit)
                res["id"] = pak_id
                self._send_json(res)
                return

            if route.startswith("/__plugins/"):
                rel = route[len("/__plugins/"):]
                fp = self._safe_join(PLUGINS_DIR, rel)
                if fp and fp.is_file():
                    self._send_bytes(fp.read_bytes(), guess_mime(fp.name), no_store=False)
                    return
                self._send_bytes(b"plugin file not found", "text/plain", status=404, no_store=True)
                return

            if route.startswith("/__pakfile/"):
                parts = route[len("/__pakfile/"):].split("/", 1)
                if len(parts) == 2 and parts[0] in PAK_INDEXES:
                    blob = PAK_INDEXES[parts[0]].read_entry(parts[1])
                    if blob is not None:
                        self._send_bytes(blob, guess_mime(parts[1]), no_store=False)
                        return
                self._send_bytes(b"pak entry not found", "text/plain", status=404, no_store=True)
                return

            if route.startswith("/__mod/fonts/"):
                rel = route[len("/__mod/"):]
                fp = self._safe_join(MOD_ASSETS_DIR, rel)
                if fp and fp.is_file():
                    self._send_bytes(fp.read_bytes(), guess_mime(fp.name), no_store=False)
                    return
                self._send_bytes(b"mod font not found", "text/plain", status=404, no_store=True)
                return

            if route.startswith("/__mod/"):
                rel = route[len("/__mod/"):]
                fp = self._safe_join(MOD_SRC_DIR, rel)
                if fp and fp.is_file():
                    self._send_bytes(fp.read_bytes(), guess_mime(fp.name), no_store=True)
                    return
                self._send_bytes(b"mod file not found", "text/plain", status=404, no_store=True)
                return

            rel = route.lstrip("/")
            # Also tolerate /game/... relative fetches if any dynamic import resolves against /game/
            if rel.startswith("game/"):
                rel = rel[len("game/"):]
            if rel.startswith("sounds/hassle_mod/") and AUTH_MUSIC_DIR.is_dir():
                mf = self._safe_join(AUTH_MUSIC_DIR, rel[len("sounds/hassle_mod/"):])
                if mf and mf.is_file():
                    self._send_bytes(mf.read_bytes(), guess_mime(mf.name), no_store=False)
                    return

            if rel.startswith("street/wall/"):
                if WALLPAPERS_DIR.is_dir():
                    wf = self._safe_join(WALLPAPERS_DIR, rel[len("street/wall/"):])
                    if wf and wf.is_file():
                        self._send_bytes(wf.read_bytes(), guess_mime(wf.name), no_store=False)
                        return
                if cloud_mock:
                    self._send_bytes(make_mock_svg("wall", rel), "image/svg+xml", no_store=False)
                    return

            if rel.startswith(("street/login/", "street/prop/")):
                if "gta-vi-assets" in PAK_INDEXES:
                    blob = PAK_INDEXES["gta-vi-assets"].read_entry(rel)
                    if blob is not None:
                        self._send_bytes(blob, guess_mime(rel), no_store=False)
                        return
                if cloud_mock:
                    kind = "login" if rel.startswith("street/login/") else "prop"
                    self._send_bytes(make_mock_svg(kind, Path(rel).name), "image/svg+xml", no_store=False)
                    return

            if rel.startswith("street/map/"):
                if "map-3d" in PAK_INDEXES:
                    blob = PAK_INDEXES["map-3d"].read_entry(rel)
                    if blob is not None:
                        self._send_bytes(blob, guess_mime(rel), no_store=False)
                        return
                if cloud_mock:
                    if rel.endswith("player_arrow.png"):
                        self._send_bytes(make_mock_svg("arrow", ""), "image/svg+xml", no_store=False)
                    elif "/g/" in rel:
                        self._send_bytes(make_mock_svg("map-g", rel), "image/svg+xml", no_store=False)
                    else:
                        self._send_bytes(make_mock_svg("map-b", rel), "image/svg+xml", no_store=False)
                    return

            if rel.startswith("assets/") and MOD_ASSETS_DIR.is_dir():
                ma = self._safe_join(MOD_ASSETS_DIR, rel[len("assets/"):])
                if ma and ma.is_file():
                    self._send_bytes(ma.read_bytes(), guess_mime(ma.name), no_store=True)
                    return
            if OVERRIDES_DIR.is_dir():
                ov = self._safe_join(OVERRIDES_DIR, rel)
                if ov and ov.is_file():
                    self._send_bytes(ov.read_bytes(), guess_mime(ov.name), no_store=True)
                    return

            try:
                blob = vfs.read(rel)
            except Exception as exc:
                self._send_bytes(f"VFS error for {rel}: {exc}".encode("utf-8"), "text/plain", status=500, no_store=True)
                return

            if blob is not None:
                self._send_bytes(blob, guess_mime(rel), no_store=False)
                return

            self._send_bytes(f"Not found: {rel}".encode("utf-8"), "text/plain", status=404, no_store=True)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            route = unquote(parsed.path)
            length = int(self.headers.get("Content-Length") or "0")
            body = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(body.decode("utf-8"))
            except json.JSONDecodeError:
                self._send_json({"error": "invalid json"}, status=HTTPStatus.BAD_REQUEST)
                return

            if route == "/__workbench/api/state":
                self._send_json(wb.update_state(data))
                return

            if route == "/__workbench/api/events":
                wb.update_discovery(data)
                self._send_json({"ok": True})
                return

            self._send_json({"error": "unknown endpoint"}, status=HTTPStatus.NOT_FOUND)

    return Handler


def main() -> int:
    parser = argparse.ArgumentParser(description="Hassle 2.0 Live Cohtml UI Studio server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--cloud-mock", action="store_true", help="Run with mock Cohtml viewport (no Windows game files required)")
    args = parser.parse_args()

    t0 = time.perf_counter()
    cloud_mock = bool(args.cloud_mock)
    vfs: Any
    if cloud_mock:
        vfs = CloudMockVFS()
        print("[studio] Running in --cloud-mock mode (no local game files required)")
    else:
        try:
            vfs = StockPakVFS()
            stats = vfs.stats()
            elapsed = time.perf_counter() - t0
            print(
                f"[studio] Indexed {stats['file_count']} stock UI files from "
                f"{len(stats['indexed_paks'])} paks in {elapsed:.2f}s"
            )
        except Exception as exc:
            cloud_mock = True
            vfs = CloudMockVFS()
            print(f"[studio] StockPakVFS unavailable ({exc}); auto-switched to --cloud-mock mode")

    wb = WorkbenchState()
    server = ThreadingHTTPServer((args.host, args.port), make_handler(vfs, wb, cloud_mock=cloud_mock))
    print(f"[studio] Serving Hassle 2.0 Studio at http://{args.host}:{args.port}/ (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[studio] Stopped.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
