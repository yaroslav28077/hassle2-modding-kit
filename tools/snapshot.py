"""Capture a full filesystem, text-blob, shallow-dir, and registry snapshot."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import time
import winreg
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import config

HIVE_MAP = {
    "HKCU": winreg.HKEY_CURRENT_USER,
    "HKLM": winreg.HKEY_LOCAL_MACHINE,
}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(config.HASH_CHUNK_BYTES)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def _safe_reg_value(val: Any) -> Any:
    if isinstance(val, (str, int, float, bool)) or val is None:
        return val
    if isinstance(val, bytes):
        return f"<bytes:{len(val)}>"
    if isinstance(val, (list, tuple)):
        return [_safe_reg_value(item) for item in val]
    return str(val)


def read_registry_snapshot() -> dict[str, Any]:
    result: dict[str, Any] = {}
    for hive_name, subkey_path in config.REGISTRY_KEYS:
        key_id = f"{hive_name}\\{subkey_path}"
        hive = HIVE_MAP[hive_name]
        entry: dict[str, Any] = {"values": {}, "subkeys": {}}
        try:
            with winreg.OpenKey(hive, subkey_path, 0, winreg.KEY_READ) as key:
                # Direct values (important for Run key)
                idx = 0
                while True:
                    try:
                        name, val, vtype = winreg.EnumValue(key, idx)
                    except OSError:
                        break
                    entry["values"][name] = {
                        "type": vtype,
                        "value": _safe_reg_value(val),
                    }
                    idx += 1

                # Subkeys (important for Uninstall keys)
                sidx = 0
                while True:
                    try:
                        sub_name = winreg.EnumKey(key, sidx)
                    except OSError:
                        break
                    sub_values: dict[str, Any] = {}
                    try:
                        with winreg.OpenKey(key, sub_name, 0, winreg.KEY_READ) as sk:
                            vidx = 0
                            while True:
                                try:
                                    vn, vv, vt = winreg.EnumValue(sk, vidx)
                                except OSError:
                                    break
                                if vn in {
                                    "DisplayName",
                                    "DisplayVersion",
                                    "Publisher",
                                    "InstallLocation",
                                    "UninstallString",
                                    "QuietUninstallString",
                                    "InstallDate",
                                    "DisplayIcon",
                                }:
                                    sub_values[vn] = _safe_reg_value(vv)
                                vidx += 1
                    except OSError:
                        sub_values["_error"] = "access_denied"
                    entry["subkeys"][sub_name] = sub_values
                    sidx += 1
        except FileNotFoundError:
            entry["_missing"] = True
        except PermissionError:
            entry["_error"] = "access_denied"
        result[key_id] = entry
    return result


def scan_shallow_dirs() -> dict[str, dict[str, Any]]:
    snapshot: dict[str, dict[str, Any]] = {}
    for label, dir_path in config.SHALLOW_DISCOVERY_DIRS.items():
        entries: dict[str, Any] = {}
        root = Path(dir_path)
        if not root.exists():
            snapshot[label] = {"_path": dir_path, "_missing": True, "entries": {}}
            continue
        try:
            with os.scandir(root) as it:
                for de in it:
                    try:
                        st = de.stat(follow_symlinks=False)
                        entries[de.name] = {
                            "is_dir": de.is_dir(follow_symlinks=False),
                            "size": st.st_size if not de.is_dir(follow_symlinks=False) else None,
                            "mtime_ns": st.st_mtime_ns,
                        }
                    except OSError as exc:
                        entries[de.name] = {"error": str(exc)}
        except OSError as exc:
            snapshot[label] = {"_path": dir_path, "_error": str(exc), "entries": {}}
            continue
        snapshot[label] = {"_path": dir_path, "_missing": False, "entries": entries}
    return snapshot


def _process_file(
    scope: str,
    root: Path,
    full_path: Path,
    blob_root: Path,
    skip_large_hash: bool,
) -> tuple[str, dict[str, Any]]:
    rel = full_path.relative_to(root).as_posix()
    try:
        st = full_path.stat()
    except OSError as exc:
        return rel, {"error": str(exc)}

    record: dict[str, Any] = {
        "size": st.st_size,
        "mtime_ns": st.st_mtime_ns,
        "sha256": None,
        "hash_skipped": False,
        "text_blob": None,
    }

    if skip_large_hash and st.st_size > config.LARGE_FILE_SKIP_THRESHOLD:
        record["hash_skipped"] = True
    else:
        try:
            record["sha256"] = sha256_file(full_path)
        except OSError as exc:
            record["hash_error"] = str(exc)

    ext = full_path.suffix.lower()
    if ext in config.TEXT_EXTENSIONS and st.st_size <= config.MAX_TEXT_BLOB_BYTES:
        dest = blob_root / scope / Path(*rel.split("/"))
        try:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(full_path, dest)
            record["text_blob"] = f"text_blobs/{scope}/{rel}"
        except OSError as exc:
            record["blob_error"] = str(exc)

    return rel, record


def scan_scope(
    scope: str,
    root_str: str,
    blob_root: Path,
    skip_large_hash: bool,
    workers: int = 8,
) -> dict[str, Any]:
    root = Path(root_str)
    if not root.exists():
        return {
            "_path": root_str,
            "_missing": True,
            "file_count": 0,
            "total_bytes": 0,
            "files": {},
        }

    file_paths: list[Path] = []
    for dirpath, _dirnames, filenames in os.walk(root):
        dp = Path(dirpath)
        for name in filenames:
            file_paths.append(dp / name)

    files: dict[str, dict[str, Any]] = {}
    total_bytes = 0
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [
            pool.submit(_process_file, scope, root, fp, blob_root, skip_large_hash)
            for fp in file_paths
        ]
        for fut in as_completed(futures):
            rel, rec = fut.result()
            files[rel] = rec
            total_bytes += rec.get("size") or 0

    ordered_files = dict(sorted(files.items(), key=lambda kv: kv[0].lower()))
    return {
        "_path": root_str,
        "_missing": False,
        "file_count": len(ordered_files),
        "total_bytes": total_bytes,
        "files": ordered_files,
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Capture forensic filesystem snapshot.")
    parser.add_argument("name", help="Snapshot name (e.g. baseline, after_potapych)")
    parser.add_argument(
        "--skip-large-hash",
        action="store_true",
        help="Skip SHA-256 hashing for files larger than 250 MB.",
    )
    parser.add_argument(
        "--scope-override",
        action="append",
        default=[],
        metavar="NAME=PATH",
        help="Replace configured scopes with explicit NAME=PATH entries (used for self-tests).",
    )
    parser.add_argument(
        "--no-system",
        action="store_true",
        help="Skip shallow discovery dirs and registry snapshot (used for self-tests).",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=8,
        help="Number of SHA-256 hashing worker threads (default: 8).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    started = time.perf_counter()

    if args.scope_override:
        scopes: dict[str, str] = {}
        for item in args.scope_override:
            if "=" not in item:
                print(f"ERROR: invalid --scope-override '{item}', expected NAME=PATH", file=sys.stderr)
                return 2
            k, v = item.split("=", 1)
            scopes[k.strip()] = v.strip()
    else:
        scopes = dict(config.SCOPES)

    snap_dir = config.SNAPSHOTS_DIR / args.name
    blob_root = snap_dir / "text_blobs"
    snap_dir.mkdir(parents=True, exist_ok=True)
    blob_root.mkdir(parents=True, exist_ok=True)

    manifest: dict[str, Any] = {
        "name": args.name,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "skip_large_hash": bool(args.skip_large_hash),
        "scopes": {},
        "shallow_dirs": {},
        "registry": {},
    }

    total_files = 0
    total_bytes = 0
    for scope, path_str in scopes.items():
        data = scan_scope(scope, path_str, blob_root, args.skip_large_hash, workers=args.workers)
        manifest["scopes"][scope] = data
        total_files += data["file_count"]
        total_bytes += data["total_bytes"]
        status = "MISSING" if data["_missing"] else f"{data['file_count']} files, {data['total_bytes']:,} bytes"
        print(f"[snapshot:{args.name}] scope '{scope}' ({path_str}): {status}")

    if not args.no_system:
        manifest["shallow_dirs"] = scan_shallow_dirs()
        manifest["registry"] = read_registry_snapshot()

    manifest_path = snap_dir / "manifest.json"
    with manifest_path.open("w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2, ensure_ascii=False)

    elapsed = time.perf_counter() - started
    print(
        f"[snapshot:{args.name}] DONE | {total_files} files | {total_bytes / (1024 ** 2):.2f} MB "
        f"| {elapsed:.2f}s | {manifest_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
