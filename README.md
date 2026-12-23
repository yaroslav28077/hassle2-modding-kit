# hassle2-modding-kit

Compact, public-safe engineering handoff repository for building clean-room UI and gameplay mods for **Hassle 2.0 (Hassle Online)** — built on **Unreal Engine 5.8 Shipping (Win64)** and **Coherent Gameface (Cohtml)**.

Designed specifically so another developer or AI assistant gets **100% of the structural and architectural context** without 12+ GB of game binaries, copyrighted assets, or personal data.

> **Important:** This repository contains **zero** game executables, DLLs, `.pak`/`.ucas`/`.utoc` archives, proprietary source dumps, tokens, or personal user data. Everything here is structural metadata, sanitized forensic analysis, original starter templates, and standalone Python inspection tools.

## Repository Layout

| Path | Contents |
|---|---|
| [`AI_HANDOFF.md`](AI_HANDOFF.md) | Complete technical specification for AI/developers (engine, pak priority order, Cohtml injection, RE-UE4SS, vehicle reflection, IPC bridges, clean-room architecture). |
| [`stock-reference/game_directory_tree.txt`](stock-reference/game_directory_tree.txt) | Relative paths and byte sizes of 782 stock Hassle 2.0 files (personal JSON configs excluded). |
| [`stock-reference/pakchunk_mount_map.json`](stock-reference/pakchunk_mount_map.json) | Metadata map of 242 stock `pakchunk*` and IoStore `.utoc` containers (versions, mount points, entry counts, flags, compression). |
| [`stock-reference/ui_structure_index.txt`](stock-reference/ui_structure_index.txt) | Path index of stock `.html`/`.js`/`.css`/`.json` assets in `pakchunk0`, `pakchunk165`, and `pakchunk166..183` plus `/index.html` structural outline. |
| [`forensics/POTAPYCH_ARCHITECTURE_ANALYSIS.md`](forensics/POTAPYCH_ARCHITECTURE_ANALYSIS.md) | Sanitized forensic breakdown of how a third-party launcher/modpack (Potapych Studio v0.3.34) integrates into Hassle 2.0. |
| [`forensics/diff_summary.md`](forensics/diff_summary.md) | Sanitized `baseline` → `after_potapych` file/registry diff summary. |
| [`templates/`](templates/) | Original clean-room starter templates: `UE4SS-settings.reference.ini`, `lua_telemetry_bridge_template.lua`, `cohtml_mod_entry_template.js`. |
| [`tools/`](tools/) | Standalone Python forensic toolkit (`snapshot.py`, `diff.py`, `inspect_artifacts.py`, `monitor.py`, `config.py`, `requirements.txt`). |

## Quickstart (Local Forensic Toolkit)

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools\requirements.txt

# Optional: override game path via env var (default: C:\Program Files (x86)\HASSLE GAMES\Hassle Online)
$env:HASSLE_GAME_ROOT = "C:\Program Files (x86)\HASSLE GAMES\Hassle Online"

# Take baseline & post-change snapshots, then diff
.\.venv\Scripts\python.exe tools\snapshot.py baseline
.\.venv\Scripts\python.exe tools\snapshot.py after_mod
.\.venv\Scripts\python.exe tools\diff.py baseline after_mod

# Inspect a PE binary, UE .pak, or UE5 IoStore .utoc
.\.venv\Scripts\python.exe tools\inspect_artifacts.py path\to\file.pak
```

## How to Hand This Repo to Another AI

Share the repository URL and ask it to read `AI_HANDOFF.md` first, then `stock-reference/pakchunk_mount_map.json`, `stock-reference/ui_structure_index.txt`, and `templates/`.
