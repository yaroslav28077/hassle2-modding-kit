# Devin Handoff — Hassle 2.0 APEX v3 Mod Build

You are continuing work on **APEX v3**, a custom Cohtml/Gameface UI build + plugin suite for **Hassle 2.0 (`Hassle Online`, UE 5.8 Shipping)**.

You do **not** have access to the user's Windows game files — and you don't need them! This repository includes a full **`--cloud-mock`** Studio runtime (`1920×1080` Cohtml mock with exact stock PC DOM contracts, SVG placeholder assets, and live telemetry controls) plus a pure-Python **UE5 `pak v12` builder**.

## Quickstart (3 commands)
```bash
# 1. Run full syntax + pak v12 round-trip + cloud-mock HTTP smoke test
python workbench/tools/verify_build.py

# 2. Launch Studio live preview (auto-detects cloud-mock mode without game files)
python workbench/server/workbench_server.py --cloud-mock --host 127.0.0.1 --port 4173

# 3. Build deployable UE5 patch triplet (workbench/dist/pakchunk950-Windows_P.{pak,utoc,ucas})
python workbench/tools/build_pak.py
```

Open `http://127.0.0.1:4173/` in a headless/preview browser to inspect every scene visually (`driving`, `onfoot`, `auth`, `register`, `inventory`, `pause`, `mainmenu`, `phone`, `map`, plus 1-click launchers for every APEX plugin).

## Repository Map
- `workbench/mod/src/` — **100% original APEX v3 UI & plugins** (self-hosted Cyrillic `Exo 2` + `Onest` `.woff2` fonts, `mod.css`, `mod.js`, `apex-store.js`, `apex-plugins.js`, `apex-hud.js`, `apex-speedometer.js`, `apex-crosshair-chat.js`, `apex-phone-app.js`).
- `workbench/mod/src/plugins/` — **All 9 modular plugins:**
  1. `login-screen.js` — Crossfading `street/login/` backgrounds + obsidian glass controls (`auth` & `register`)
  2. `cab-settings.js` — 1st-person wheel (`StreetCab`) settings app inside Phone (`/cab`)
  3. `phone-market.js` — 1,499-photo property catalog inside Phone (`/market`, backed by `assets/prop-index.json`)
  4. `dragy.js` — Live `0–60`, `0–100`, `100–200`, `402 m` timer inside Phone (`/dragy`)
  5. `resale-calc.js` — Profit/ROI calculator inside Phone (`/calc`)
  6. `radio.js` — Online radio player inside Phone (`/radio`)
  7. `auth-music.js` — Floating music pill on `Authorization` screen
  8. `world-menu.js` — Minimal bottom `/world` (`F6`) weather/time/filter capsule
  9. `map-3d.js` — Stacked-layer 3D tile map renderer for minimap + `FastMap` (`map-3d-index.json`)
- `workbench/ue4ss-mods/ApexWorld/` — Clean open-source UE4SS Lua mod consuming `apex-world.txt`.
- `workbench/server/` — Studio shell (`studio.html`, `studio.css`, `studio.js`), `workbench_server.py` (with `--cloud-mock`), `cloud_mock_game.html`, `dev_shim.js`, `pak_vfs.py`.
- `workbench/tools/` — `build_pak.py` (UE5 `pak v12` + `utoc v8`/`ucas`), `deploy.py`, `verify_build.py`.
- `workbench/native/ooz_bridge/` — Rust `cdylib` source (`oozextract`) for reading Oodle-compressed stock paks on Windows.
- `docs/STOCK_COHTML_CONTRACTS.md` — **Read before editing CSS/DOM!** Exact Hassle 2.0 PC contracts & solved pitfalls.
- `docs/UE4SS_PROTOCOLS.md` — Exact JS ↔ Lua IPC protocols.
- `docs/DESIGN_BRIEF.md` — Locked visual/UX/motion rules.
- `forensics/`, `stock-reference/`, `templates/` — Reference architecture docs from initial stock analysis.

## What Was Deliberately Excluded (Public Repo Safety)
No game binaries (`.exe`, `.dll`, `.pak`, `.ucas`, `.utoc`), no extracted copyrighted media (`.mp3`, `.jpg`, `.png`), no third-party launcher/DRM code, and no personal paths.

When the user pulls your changes on Windows, their local `build_pak.py` automatically merges any local assets (`sounds/hassle_mod/*.mp3`, `street/wall/*.jpg`) and deploys `pakchunk950-Windows_P.{pak,utoc,ucas}`.

## Recommended Next Tasks for Devin
1. **Visual Audit & Refinement Across Every Scene** using Playwright/headless browser against `http://127.0.0.1:4173/`:
   - `driving` on both **Ніч** and **День** backdrops (HUD, Fluid Blade Speedometer, chat readability, 3D minimap).
   - `auth` & `register` (ensure obsidian card stays cleanly centered, logo above card, placeholders aligned, zero clipping).
   - `inventory`, `pause`, `mainmenu` (verify non-destructive obsidian theme — remember NOT to break `z-index: -1` backgrounds!).
   - `phone` Home screen (verify all 6 icons fit cleanly aligned without vertical overflow) + open every app (`APEX`, `Салон`, `Маркет`, `Dragy`, `Перекуп`, `Магнитола`).
   - `map` (`FastMap`) — test `2D | 3D | Ночь` mode switching.
   - `/world` (`F6`) bottom bar — ensure zero overlap with minimap or speedometer.
2. **Real-Game Hardening & Polish:**
   - Improve `map-3d.js` camera syncing with `hud-hassle-map__world` `translate(...)` coordinates so real player movement maps accurately onto `tx_ty` tiles.
   - Add responsive safe scaling checks for `1280×720`, `1920×1080`, and `2560×1440`.
   - Polish `cab-settings.js`, `phone-market.js`, `dragy.js`, and `resale-calc.js` UX & empty/error states.
   - Always keep `python workbench/tools/verify_build.py` passing before opening a PR or pushing!
