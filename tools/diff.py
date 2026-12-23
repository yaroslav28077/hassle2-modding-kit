"""Compare two forensic snapshots and emit categorized JSON + Markdown reports."""

from __future__ import annotations

import argparse
import difflib
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import config

UE5_EXTS = {".pak", ".utoc", ".ucas", ".sig"}
BINARY_EXTS = {".dll", ".exe", ".asi", ".flt", ".pyd"}
SHADER_EXTS = {".fx", ".fxh", ".hlsl", ".usf", ".ush"}
UI_EXTS = {".html", ".css", ".js", ".mjs", ".cjs", ".svg", ".woff", ".woff2", ".ttf", ".png", ".webp"}
CONFIG_EXTS = {".ini", ".json", ".cfg", ".sav", ".xml", ".yml", ".yaml", ".toml"}


def categorize(rel_path: str) -> str:
    low = rel_path.lower()
    ext = Path(low).suffix
    if ext in UE5_EXTS or "~mods" in low:
        return "ue5_pak_iostore"
    if ext in BINARY_EXTS:
        return "native_binary_hook"
    if ext in SHADER_EXTS or "reshade" in low or "enb" in low or "/shaders/" in low or low.startswith("shaders/"):
        return "shader_postprocess"
    if "userinterface" in low or ext in UI_EXTS:
        return "ui_cohtml"
    if ext in CONFIG_EXTS:
        return "config_settings"
    return "other"


def read_text_safely(path: Path) -> list[str] | None:
    if not path.is_file():
        return None
    for enc in ("utf-8", "utf-8-sig", "cp1251", "latin-1"):
        try:
            return path.read_text(encoding=enc).splitlines(keepends=True)
        except UnicodeDecodeError:
            continue
        except OSError:
            return None
    return None


def make_unified_diff(
    before_blob: Path | None,
    after_blob: Path | None,
    label: str,
    max_lines: int = 200,
) -> tuple[str | None, bool]:
    if not before_blob or not after_blob:
        return None, False
    b_lines = read_text_safely(before_blob)
    a_lines = read_text_safely(after_blob)
    if b_lines is None or a_lines is None:
        return None, False
    diff_lines = list(
        difflib.unified_diff(
            b_lines,
            a_lines,
            fromfile=f"before/{label}",
            tofile=f"after/{label}",
            n=3,
        )
    )
    if not diff_lines:
        return None, False
    truncated = len(diff_lines) > max_lines
    if truncated:
        diff_lines = diff_lines[:max_lines] + [f"\n... (truncated, {len(diff_lines) - max_lines} more lines)\n"]
    return "".join(diff_lines), truncated


def file_changed(before: dict[str, Any], after: dict[str, Any]) -> list[str]:
    reasons: list[str] = []
    if before.get("size") != after.get("size"):
        reasons.append("size")
    bh = before.get("sha256")
    ah = after.get("sha256")
    if bh is not None and ah is not None:
        if bh != ah:
            reasons.append("sha256")
    elif before.get("mtime_ns") != after.get("mtime_ns"):
        reasons.append("mtime_ns")
    return reasons


def diff_shallow(before_shallow: dict[str, Any], after_shallow: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    all_keys = sorted(set(before_shallow) | set(after_shallow))
    for k in all_keys:
        be = (before_shallow.get(k) or {}).get("entries") or {}
        ae = (after_shallow.get(k) or {}).get("entries") or {}
        added = sorted(set(ae) - set(be))
        deleted = sorted(set(be) - set(ae))
        if added or deleted:
            out[k] = {
                "path": (after_shallow.get(k) or before_shallow.get(k) or {}).get("_path"),
                "added": [
                    {"name": name, "is_dir": ae[name].get("is_dir"), "size": ae[name].get("size")}
                    for name in added
                ],
                "deleted": [
                    {"name": name, "is_dir": be[name].get("is_dir"), "size": be[name].get("size")}
                    for name in deleted
                ],
            }
    return out


def diff_registry(before_reg: dict[str, Any], after_reg: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    all_keys = sorted(set(before_reg) | set(after_reg))
    for key_id in all_keys:
        b = before_reg.get(key_id) or {}
        a = after_reg.get(key_id) or {}
        bv = b.get("values") or {}
        av = a.get("values") or {}
        bs = b.get("subkeys") or {}
        as_ = a.get("subkeys") or {}

        val_added = {k: av[k] for k in sorted(set(av) - set(bv))}
        val_deleted = {k: bv[k] for k in sorted(set(bv) - set(av))}
        val_modified = {
            k: {"before": bv[k], "after": av[k]}
            for k in sorted(set(bv) & set(av))
            if bv[k] != av[k]
        }

        sub_added = {k: as_[k] for k in sorted(set(as_) - set(bs))}
        sub_deleted = {k: bs[k] for k in sorted(set(bs) - set(as_))}
        sub_modified = {
            k: {"before": bs[k], "after": as_[k]}
            for k in sorted(set(bs) & set(as_))
            if bs[k] != as_[k]
        }

        if any([val_added, val_deleted, val_modified, sub_added, sub_deleted, sub_modified]):
            out[key_id] = {
                "values_added": val_added,
                "values_deleted": val_deleted,
                "values_modified": val_modified,
                "subkeys_added": sub_added,
                "subkeys_deleted": sub_deleted,
                "subkeys_modified": sub_modified,
            }
    return out


def format_bytes(num: int | None) -> str:
    if num is None:
        return "n/a"
    for unit in ("B", "KB", "MB", "GB"):
        if abs(num) < 1024 or unit == "GB":
            return f"{num:.1f} {unit}" if unit != "B" else f"{num} B"
        num = num / 1024  # type: ignore[assignment]
    return str(num)


def write_markdown(report: dict[str, Any], out_path: Path) -> None:
    lines: list[str] = []
    lines.append(f"# Forensic Diff: `{report['before']}` → `{report['after']}`")
    lines.append("")
    lines.append(f"- Generated: `{report['generated_utc']}`")
    summary = report["summary"]
    lines.append(
        f"- Totals: **+{summary['added']} added**, **~{summary['modified']} modified**, "
        f"**-{summary['deleted']} deleted**"
    )
    lines.append("")

    lines.append("## Category Breakdown")
    lines.append("")
    lines.append("| Category | Added | Modified | Deleted |")
    lines.append("|---|---:|---:|---:|")
    for cat in (
        "ue5_pak_iostore",
        "native_binary_hook",
        "shader_postprocess",
        "ui_cohtml",
        "config_settings",
        "other",
    ):
        c = summary["by_category"].get(cat, {})
        lines.append(f"| `{cat}` | {c.get('added', 0)} | {c.get('modified', 0)} | {c.get('deleted', 0)} |")
    lines.append("")

    for scope_name, sdata in report["scopes"].items():
        if not (sdata["added"] or sdata["modified"] or sdata["deleted"]):
            continue
        lines.append(f"## Scope: `{scope_name}` (`{sdata['path']}`)")
        lines.append("")

        if sdata["added"]:
            lines.append(f"### Added ({len(sdata['added'])})")
            lines.append("")
            lines.append("| Path | Category | Size | SHA-256 (prefix) |")
            lines.append("|---|---|---:|---|")
            for item in sdata["added"]:
                sha = (item.get("sha256") or "skipped")[:12]
                lines.append(
                    f"| `{item['path']}` | `{item['category']}` | {format_bytes(item.get('size'))} | `{sha}` |"
                )
            lines.append("")

        if sdata["modified"]:
            lines.append(f"### Modified ({len(sdata['modified'])})")
            lines.append("")
            lines.append("| Path | Category | Size (before → after) | Reason |")
            lines.append("|---|---|---|---|")
            for item in sdata["modified"]:
                lines.append(
                    f"| `{item['path']}` | `{item['category']}` | "
                    f"{format_bytes(item['before'].get('size'))} → {format_bytes(item['after'].get('size'))} | "
                    f"{', '.join(item['reasons'])} |"
                )
            lines.append("")

            for item in sdata["modified"]:
                udiff = item.get("unified_diff")
                if udiff:
                    lines.append(f"#### Diff: `{item['path']}`")
                    lines.append("")
                    lines.append("```diff")
                    lines.append(udiff.rstrip("\n"))
                    lines.append("```")
                    lines.append("")

        if sdata["deleted"]:
            lines.append(f"### Deleted ({len(sdata['deleted'])})")
            lines.append("")
            lines.append("| Path | Category | Size |")
            lines.append("|---|---|---:|")
            for item in sdata["deleted"]:
                lines.append(
                    f"| `{item['path']}` | `{item['category']}` | {format_bytes(item.get('size'))} |"
                )
            lines.append("")

    if report["shallow_dirs"]:
        lines.append("## Shallow Discovery Directories")
        lines.append("")
        for label, ddata in report["shallow_dirs"].items():
            lines.append(f"### `{label}` (`{ddata.get('path')}`)")
            if ddata["added"]:
                lines.append("- Added: " + ", ".join(f"`{x['name']}`{'/' if x['is_dir'] else ''}" for x in ddata["added"]))
            if ddata["deleted"]:
                lines.append("- Deleted: " + ", ".join(f"`{x['name']}`{'/' if x['is_dir'] else ''}" for x in ddata["deleted"]))
            lines.append("")

    if report["registry"]:
        lines.append("## Registry Changes")
        lines.append("")
        for key_id, rdata in report["registry"].items():
            lines.append(f"### `{key_id}`")
            lines.append("```json")
            lines.append(json.dumps(rdata, indent=2, ensure_ascii=False))
            lines.append("```")
            lines.append("")

    if report["possible_moves"]:
        lines.append("## Identical SHA-256 Deleted → Added (Possible Moves/Copies)")
        lines.append("")
        for m in report["possible_moves"]:
            lines.append(f"- `{m['sha256'][:12]}`: `{m['from']}` → `{m['to']}`")
        lines.append("")

    out_path.write_text("\n".join(lines), encoding="utf-8")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Diff two forensic snapshots.")
    parser.add_argument("before", help="Baseline snapshot name")
    parser.add_argument("after", help="Post-change snapshot name")
    parser.add_argument("--out-prefix", default=None, help="Custom output basename prefix under reports/")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    b_dir = config.SNAPSHOTS_DIR / args.before
    a_dir = config.SNAPSHOTS_DIR / args.after
    b_manifest_path = b_dir / "manifest.json"
    a_manifest_path = a_dir / "manifest.json"

    if not b_manifest_path.is_file():
        print(f"ERROR: missing manifest: {b_manifest_path}", file=sys.stderr)
        return 2
    if not a_manifest_path.is_file():
        print(f"ERROR: missing manifest: {a_manifest_path}", file=sys.stderr)
        return 2

    before_manifest = json.loads(b_manifest_path.read_text(encoding="utf-8"))
    after_manifest = json.loads(a_manifest_path.read_text(encoding="utf-8"))

    by_cat: dict[str, Counter[str]] = defaultdict(Counter)
    deleted_by_sha: dict[str, list[str]] = defaultdict(list)
    added_by_sha: dict[str, list[str]] = defaultdict(list)

    report: dict[str, Any] = {
        "before": args.before,
        "after": args.after,
        "generated_utc": datetime.now(timezone.utc).isoformat(),
        "summary": {"added": 0, "modified": 0, "deleted": 0, "by_category": {}},
        "scopes": {},
        "shallow_dirs": {},
        "registry": {},
        "possible_moves": [],
    }

    all_scopes = sorted(set(before_manifest.get("scopes", {})) | set(after_manifest.get("scopes", {})))
    for scope in all_scopes:
        b_scope = before_manifest.get("scopes", {}).get(scope, {})
        a_scope = after_manifest.get("scopes", {}).get(scope, {})
        b_files = b_scope.get("files", {})
        a_files = a_scope.get("files", {})

        added_keys = sorted(set(a_files) - set(b_files))
        deleted_keys = sorted(set(b_files) - set(a_files))
        common_keys = sorted(set(a_files) & set(b_files))

        added_list: list[dict[str, Any]] = []
        for rel in added_keys:
            rec = a_files[rel]
            cat = categorize(rel)
            by_cat[cat]["added"] += 1
            report["summary"]["added"] += 1
            sha = rec.get("sha256")
            if sha:
                added_by_sha[sha].append(f"{scope}:{rel}")
            added_list.append(
                {
                    "path": rel,
                    "category": cat,
                    "size": rec.get("size"),
                    "sha256": sha,
                    "mtime_ns": rec.get("mtime_ns"),
                }
            )

        deleted_list: list[dict[str, Any]] = []
        for rel in deleted_keys:
            rec = b_files[rel]
            cat = categorize(rel)
            by_cat[cat]["deleted"] += 1
            report["summary"]["deleted"] += 1
            sha = rec.get("sha256")
            if sha:
                deleted_by_sha[sha].append(f"{scope}:{rel}")
            deleted_list.append(
                {
                    "path": rel,
                    "category": cat,
                    "size": rec.get("size"),
                    "sha256": sha,
                    "mtime_ns": rec.get("mtime_ns"),
                }
            )

        modified_list: list[dict[str, Any]] = []
        for rel in common_keys:
            b_rec = b_files[rel]
            a_rec = a_files[rel]
            reasons = file_changed(b_rec, a_rec)
            if not reasons:
                continue
            cat = categorize(rel)
            by_cat[cat]["modified"] += 1
            report["summary"]["modified"] += 1
            b_blob = b_dir / b_rec["text_blob"] if b_rec.get("text_blob") else None
            a_blob = a_dir / a_rec["text_blob"] if a_rec.get("text_blob") else None
            udiff, truncated = make_unified_diff(b_blob, a_blob, f"{scope}/{rel}")
            modified_list.append(
                {
                    "path": rel,
                    "category": cat,
                    "reasons": reasons,
                    "before": {
                        "size": b_rec.get("size"),
                        "sha256": b_rec.get("sha256"),
                        "mtime_ns": b_rec.get("mtime_ns"),
                    },
                    "after": {
                        "size": a_rec.get("size"),
                        "sha256": a_rec.get("sha256"),
                        "mtime_ns": a_rec.get("mtime_ns"),
                    },
                    "unified_diff": udiff,
                    "diff_truncated": truncated,
                }
            )

        report["scopes"][scope] = {
            "path": a_scope.get("_path") or b_scope.get("_path"),
            "added": added_list,
            "modified": modified_list,
            "deleted": deleted_list,
        }

    for sha in sorted(set(deleted_by_sha) & set(added_by_sha)):
        for src in deleted_by_sha[sha]:
            for dst in added_by_sha[sha]:
                report["possible_moves"].append({"sha256": sha, "from": src, "to": dst})

    report["summary"]["by_category"] = {cat: dict(cnt) for cat, cnt in sorted(by_cat.items())}
    report["shallow_dirs"] = diff_shallow(
        before_manifest.get("shallow_dirs", {}), after_manifest.get("shallow_dirs", {})
    )
    report["registry"] = diff_registry(
        before_manifest.get("registry", {}), after_manifest.get("registry", {})
    )

    config.REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    prefix = args.out_prefix or f"diff_{args.before}_vs_{args.after}"
    json_path = config.REPORTS_DIR / f"{prefix}.json"
    md_path = config.REPORTS_DIR / f"{prefix}.md"

    json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    write_markdown(report, md_path)

    print(
        f"[diff] +{report['summary']['added']} added | ~{report['summary']['modified']} modified "
        f"| -{report['summary']['deleted']} deleted"
    )
    print(f"[diff] JSON: {json_path}")
    print(f"[diff] MD:   {md_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
