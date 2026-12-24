"""Cross-platform verification script for Hassle 2.0 APEX v3 workbench.

Runs cleanly on Linux/macOS/Windows with zero game files required:
  1. Syntax-checks all `.js` files (if `node` is installed).
  2. Syntax-checks all `.py` files with `py_compile`.
  3. Runs `tools/build_pak.py` and round-trip validates UE5 pak v12 output.
  4. Boots `server/workbench_server.py --cloud-mock` and verifies HTTP 200 on core routes.
"""

from __future__ import annotations

import json
import shutil
import struct
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

WB_ROOT = Path(__file__).resolve().parent.parent
PORT = 4199


def check_js() -> None:
    node = shutil.which("node")
    if not node:
        print("[verify] WARN: node not found, skipping JS syntax check")
        return
    js_files = sorted(
        list((WB_ROOT / "mod" / "src").rglob("*.js")) + list((WB_ROOT / "server").glob("*.js"))
    )
    for fp in js_files:
        subprocess.run([node, "--check", str(fp)], check=True)
    print(f"[verify] JS syntax OK ({len(js_files)} files)")


def check_py() -> None:
    py_files = sorted(
        list((WB_ROOT / "server").glob("*.py")) + list((WB_ROOT / "tools").glob("*.py"))
    )
    for fp in py_files:
        subprocess.run([sys.executable, "-m", "py_compile", str(fp)], check=True)
    print(f"[verify] Python syntax OK ({len(py_files)} files)")


def check_pak_build() -> None:
    subprocess.run([sys.executable, str(WB_ROOT / "tools" / "build_pak.py")], check=True)
    pak_path = WB_ROOT / "dist" / "pakchunk950-Windows_P.pak"
    raw = pak_path.read_bytes()
    _guid, _enc, magic, ver, idx_off, idx_size = struct.unpack_from("<16sBIIQQ", raw[-221:], 0)
    assert magic == 0x5A6F12E1, f"bad pak magic: 0x{magic:08X}"
    assert ver == 12, f"bad pak version: {ver}"
    idx = raw[idx_off : idx_off + idx_size]
    mlen = struct.unpack_from("<i", idx, 0)[0]
    n_entries, _seed = struct.unpack_from("<iQ", idx, 4 + abs(mlen))
    assert n_entries >= 10, f"unexpected entry count: {n_entries}"
    for needle in (
        b"ApexPlugins",
        b"prop-index.json",
        b"map-3d-index.json",
        b"font-family: 'Exo 2'",
        b"font-family: 'Onest'",
    ):
        assert needle in raw, f"missing expected marker {needle!r} in built pak"
    print(f"[verify] Pak v12 round-trip OK ({len(raw):,} B, {n_entries} entries)")


def check_cloud_mock_server() -> None:
    proc = subprocess.Popen(
        [sys.executable, "-u", str(WB_ROOT / "server" / "workbench_server.py"), "--cloud-mock", "--host", "127.0.0.1", "--port", str(PORT)],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        base = f"http://127.0.0.1:{PORT}"
        deadline = time.time() + 10
        ready = False
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(base + "/", timeout=1) as r:
                    if r.status == 200:
                        ready = True
                        break
            except Exception:
                time.sleep(0.15)
        assert ready, "cloud-mock server did not become ready in time"

        routes = [
            "/",
            "/game/",
            "/__mod/mod.css",
            "/__mod/mod.js",
            "/__mod/apex-plugins.js",
            "/__mod/plugins/map-3d.js",
            "/__workbench/api/catalog",
            "/assets/prop-index.json",
            "/assets/map-3d-index.json",
            "/street/login/bg0_0.jpg",
            "/street/prop/houses/1.jpg",
            "/street/map/0/12_10.png",
            "/street/map/g/5/12_10.png",
            "/street/map/gps/player_arrow.png",
        ]
        for route in routes:
            with urllib.request.urlopen(base + route, timeout=5) as r:
                data = r.read()
                assert r.status == 200 and len(data) > 0, f"bad response on {route}: {r.status}"
                if route == "/__workbench/api/catalog":
                    cat = json.loads(data.decode("utf-8"))
                    assert "modFiles" in cat and len(cat["modFiles"]) >= 15
        print(f"[verify] Cloud-mock HTTP routes OK ({len(routes)} endpoints)")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()


def main() -> int:
    check_js()
    check_py()
    check_pak_build()
    check_cloud_mock_server()
    print("[verify] ALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
