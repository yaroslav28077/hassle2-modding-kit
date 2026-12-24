"""Safe install / uninstall / status manager for built Hassle 2.0 `_P` patch paks."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

WB_ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = WB_ROOT / "dist"
MANIFEST = DIST_DIR / "deploy-manifest.json"
DEFAULT_PAKS_DIR = Path(
    os.environ.get(
        "HASSLE_PAKS_DIR",
        r"C:\Program Files (x86)\HASSLE GAMES\Hassle Online\HassleOnline\Content\Paks",
    )
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for ch in iter(lambda: f.read(1024 * 1024), b""):
            h.update(ch)
    return h.hexdigest()


def cmd_status() -> int:
    if not MANIFEST.is_file():
        print("[deploy] Not installed (no deploy-manifest.json).")
        return 0
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    print(f"[deploy] Target: {data['paks_dir']}")
    for entry in data.get("files", []):
        dst = Path(entry["dest"])
        state = "OK" if dst.is_file() else "MISSING"
        print(f"  [{state}] {dst.name}")
    return 0


def cmd_install(chunk_name: str, paks_dir: Path) -> int:
    if "_P" not in chunk_name:
        print("ERROR: refusing to install non-patch chunk name (must contain '_P').", file=sys.stderr)
        return 2
    if not paks_dir.is_dir():
        print(f"ERROR: paks dir not found: {paks_dir}", file=sys.stderr)
        return 2

    sources = [DIST_DIR / f"{chunk_name}{ext}" for ext in (".pak", ".utoc", ".ucas")]
    for src in sources:
        if not src.is_file():
            print(f"ERROR: missing build artifact {src}; run tools/build_pak.py first.", file=sys.stderr)
            return 2

    installed = []
    for src in sources:
        dst = paks_dir / src.name
        shutil.copy2(src, dst)
        installed.append({"dest": str(dst), "sha256": sha256_file(dst), "size": dst.stat().st_size})
        print(f"[deploy] Installed {dst}")

    MANIFEST.write_text(json.dumps({"paks_dir": str(paks_dir), "files": installed}, indent=2), encoding="utf-8")
    return 0


def cmd_uninstall() -> int:
    if not MANIFEST.is_file():
        print("[deploy] Nothing to uninstall.")
        return 0
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    for entry in data.get("files", []):
        dst = Path(entry["dest"])
        if "_P." not in dst.name:
            print(f"[deploy] SKIP non-patch file: {dst}")
            continue
        if dst.is_file():
            dst.unlink()
            print(f"[deploy] Removed {dst}")
    MANIFEST.unlink()
    print("[deploy] Uninstall complete.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Deploy/remove Hassle 2.0 patch paks safely.")
    parser.add_argument("action", choices=("status", "install", "uninstall"))
    parser.add_argument("--name", default="pakchunk950-Windows_P")
    parser.add_argument("--paks-dir", default=str(DEFAULT_PAKS_DIR))
    args = parser.parse_args()

    if args.action == "status":
        return cmd_status()
    if args.action == "install":
        return cmd_install(args.name, Path(args.paks_dir))
    return cmd_uninstall()


if __name__ == "__main__":
    raise SystemExit(main())
