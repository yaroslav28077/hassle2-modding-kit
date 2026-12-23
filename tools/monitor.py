"""Live filesystem monitor using watchdog; logs timestamped events to JSONL."""

from __future__ import annotations

import argparse
import json
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

import config


class JsonlEventHandler(FileSystemEventHandler):
    def __init__(self, scope: str, out_fh, lock: threading.Lock) -> None:
        super().__init__()
        self.scope = scope
        self.out_fh = out_fh
        self.lock = lock

    def _emit(self, event_type: str, event: FileSystemEvent) -> None:
        record = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "event": event_type,
            "scope": self.scope,
            "path": event.src_path,
            "dest_path": getattr(event, "dest_path", None),
            "is_directory": bool(event.is_directory),
        }
        line = json.dumps(record, ensure_ascii=False)
        with self.lock:
            self.out_fh.write(line + "\n")
            self.out_fh.flush()

    def on_created(self, event: FileSystemEvent) -> None:
        self._emit("created", event)

    def on_modified(self, event: FileSystemEvent) -> None:
        self._emit("modified", event)

    def on_deleted(self, event: FileSystemEvent) -> None:
        self._emit("deleted", event)

    def on_moved(self, event: FileSystemEvent) -> None:
        self._emit("moved", event)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Live filesystem monitor for Hassle 2.0.")
    parser.add_argument(
        "--out",
        default=str(config.REPORTS_DIR / "live_events.jsonl"),
        help="Path to output JSONL event log.",
    )
    parser.add_argument(
        "--stop-file",
        default=str(config.SNAPSHOTS_DIR / ".stop_monitor"),
        help="Stop gracefully when this file is created.",
    )
    parser.add_argument(
        "--scope-override",
        action="append",
        default=[],
        metavar="NAME=PATH",
        help="Override watched scopes (NAME=PATH).",
    )
    parser.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="Optional auto-stop duration in seconds (0 = run until Ctrl+C or stop-file).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    stop_file = Path(args.stop_file)
    if stop_file.exists():
        stop_file.unlink()

    if args.scope_override:
        scopes = {}
        for item in args.scope_override:
            k, v = item.split("=", 1)
            scopes[k.strip()] = v.strip()
    else:
        scopes = dict(config.SCOPES)

    lock = threading.Lock()
    observer = Observer()
    watched_count = 0

    with out_path.open("a", encoding="utf-8") as fh:
        for scope, path_str in scopes.items():
            p = Path(path_str)
            if not p.exists():
                print(f"[monitor] WARNING: scope '{scope}' missing, skipping: {path_str}")
                continue
            handler = JsonlEventHandler(scope, fh, lock)
            observer.schedule(handler, str(p), recursive=True)
            watched_count += 1
            print(f"[monitor] watching '{scope}': {path_str}")

        if watched_count == 0:
            print("[monitor] ERROR: no existing directories to watch.")
            return 2

        observer.start()
        start_time = time.monotonic()
        print(f"[monitor] logging events to {out_path} (stop file: {stop_file})")
        try:
            while True:
                if stop_file.exists():
                    print("[monitor] stop file detected, shutting down.")
                    break
                if args.duration > 0 and (time.monotonic() - start_time) >= args.duration:
                    print(f"[monitor] duration {args.duration}s reached, shutting down.")
                    break
                time.sleep(0.25)
        except KeyboardInterrupt:
            print("[monitor] interrupted, shutting down.")
        finally:
            observer.stop()
            observer.join(timeout=5)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
