# Hassle 2.0 Modding Kit — APEX v3

Open-source UI workbench, **APEX v3** Cohtml/Gameface mod suite, UE5 `pak v12` builder, and architecture reference for **Hassle 2.0 (`Hassle Online`, UE 5.8 Shipping)**.

> **Remote / Cloud Agent (Devin):** Start with [`DEVIN_HANDOFF.md`](DEVIN_HANDOFF.md) and [`docs/STOCK_COHTML_CONTRACTS.md`](docs/STOCK_COHTML_CONTRACTS.md). You can run the full Studio preview & verify builds with zero Windows game files via `--cloud-mock`.

## Quickstart
```bash
python workbench/tools/verify_build.py
python workbench/server/workbench_server.py --cloud-mock --host 127.0.0.1 --port 4173
python workbench/tools/build_pak.py
```

## Key Docs
- [`DEVIN_HANDOFF.md`](DEVIN_HANDOFF.md) — Quickstart, repo map, and prioritized next tasks
- [`docs/STOCK_COHTML_CONTRACTS.md`](docs/STOCK_COHTML_CONTRACTS.md) — Verified PC DOM contracts & solved pitfalls
- [`docs/UE4SS_PROTOCOLS.md`](docs/UE4SS_PROTOCOLS.md) — JS ↔ UE4SS Lua IPC formats & deployment
- [`docs/DESIGN_BRIEF.md`](docs/DESIGN_BRIEF.md) — APEX v3 visual tokens, motion rules, and locked UX decisions
- [`forensics/POTAPYCH_ARCHITECTURE_ANALYSIS.md`](forensics/POTAPYCH_ARCHITECTURE_ANALYSIS.md) — Runtime architecture study (reference)

## Safety & Clean Room
This public repository contains **no game binaries, no copyrighted media, no third-party DRM/launcher code, and no personal data**. Only original APEX v3 JS/CSS/Lua source code, OFL `Exo 2` & `Onest` fonts, compact JSON asset indices, tooling, and documentation are committed.
