# AI Handoff Specification — Hassle 2.0 Modding Architecture

This document gives an AI assistant or engineer everything needed to design and implement a clean-room mod/UI build for **Hassle 2.0 (`Hassle Online`)** without needing raw game binaries.

---

## 1. Target Runtime Summary

| Property | Value |
|---|---|
| Engine | **Unreal Engine 5.8** (`Game__Shipping__Win64`, MSVC) |
| Main binary | `HassleOnline/Binaries/Win64/HassleOnline-Win64-Shipping.exe` (~182.6 MB) |
| Launcher stub | `HassleOnline.exe` (~455 KB) |
| Default install root | `C:\Program Files (x86)\HASSLE GAMES\Hassle Online` |
| User Saved / Logs | `%LOCALAPPDATA%\HassleOnline\Saved\` |
| Launcher config | `%APPDATA%\hassle-launcher\` |
| UI Runtime | **Coherent Gameface (Cohtml)** via `CohtmlPlugin` + `CoherentRenderingPlugin` |
| Stock packaging | UE5 IoStore (`.utoc` v8 / `.ucas`) + legacy `.pak` v11/v12 (`Order=3`) |
| Observed encryption / signing | Stock UI & observed patch containers: `encrypted=False`, `signed=False` |

See [`stock-reference/game_directory_tree.txt`](stock-reference/game_directory_tree.txt) for the full 782-file stock layout.

---

## 2. Stock Pakchunk Layout

Exact metadata for all 242 stock containers is in [`stock-reference/pakchunk_mount_map.json`](stock-reference/pakchunk_mount_map.json), and text-asset paths are in [`stock-reference/ui_structure_index.txt`](stock-reference/ui_structure_index.txt).

Key stock containers for modders:

- **`pakchunk0-Windows.pak`** (`mount=../../../`): Engine basics and `HassleOnline/Content/UserInterface/LoadingScreen/` (`index.html`, CSS, fonts).
- **`pakchunk165-Windows.pak`** (`mount=../../../HassleOnline/Content/RawData/`): 153 raw JSON data tables (e.g., `Animations.json`, `Definitions.json`, `Handlings.json`, `ObjectData.json`, `Placements.json`).
- **`pakchunk166..183-Windows.pak`** (`mount=../../../HassleOnline/Content/UserInterface/Main/`): Cohtml main UI bundle (Vite SPA, assets, audio, video).
  - **`pakchunk181-Windows.pak`** contains the stock **`/index.html`** entry point:
    - `<meta name="transparent" content="true">`
    - `<script type="module" crossorigin src="./assets/index.js"></script>`
    - `<link rel="stylesheet" href="./assets/index.css">`
    - `<div id="app"></div>`

---

## 3. UE5 Patch Pak Override Mechanics

Hassle 2.0 mounts extra `.pak` + `.utoc`/`.ucas` triplets dropped into `HassleOnline/Content/Paks/` without modifying any stock files. Verified mount orders from `HassleOnline.log`:

| Suffix Pattern | UE Mount Order | Purpose |
|---|---:|---|
| `pakchunkN-Windows.{pak,utoc,ucas}` | `3` | Stock game content |
| `pakchunkN-Windows_P.{pak,utoc,ucas}` | `103` | Base mod/build overrides |
| `pakchunkN-Windows_3_P.{pak,utoc,ucas}` | `403` | Addon overrides above base build |
| `pakchunkN-Windows_4_P.{pak,utoc,ucas}` | `503` | Final `/index.html` composition override |

### Practical rules
- **UI/HTML/JS/CSS overrides:** Use `pak v12` (uncompressed, unencrypted) with mount point `../../../HassleOnline/Content/UserInterface/Main/`. Always pair with a matching minimal `.utoc` v8 (1 empty indexed entry, 240 B) + `.ucas` (64 B) if mirroring observed UE 5.8 behavior.
- **Replacing individual JS modules or assets:** Mount point `../../../HassleOnline/Content/UserInterface/` with `Main/assets/...` or `../../../HassleOnline/Content/UserInterface/Main/` with `assets/...`.
- **IoStore asset overrides (`.uasset`/`.ubulk`):** Use `utoc v8` with mount point `../../../` and cooked UE 5.8 assets.
- **Clean uninstall:** Simply delete the custom `pakchunk9xx-Windows_*_P.*` files — stock containers remain untouched.

---

## 4. Cohtml / Gameface JS Injection Pattern

Why build inside Cohtml instead of an external window overlay?
- Renders natively inside the game frame (zero flicker, no alt-tab capture issues, crisp DPI scaling).
- Has direct access to Hassle's live frontend state and DOM.

### Entry point pattern
1. Ship a patch `.pak` overriding `/index.html` under `../../../HassleOnline/Content/UserInterface/Main/`.
2. Keep stock tags intact (`./assets/index.js`, `./assets/index.css`, `<div id="app"></div>`).
3. Append your custom `<script src="./assets/your-mod.js"></script>` before `</body>`.

### Observed Cohtml globals & log channel
- `window.getInterface(name)` — returns game UI interface component handle.
- `window.getInterfaceStatus(name)` — checks visibility/status of an interface.
- `console.log(...)` outputs to `HassleOnline.log` under `LogGameface:` (useful for one-way JS → Lua persistence messages without any local HTTP server).
- Phone home screen icons use `.phone-main-screen__apps-row` DOM rows.

---

## 5. Native Scripting Stack (RE-UE4SS v4.0.0)

Verified working against **UE 5.8 Shipping**:

- **Loader proxy:** `HassleOnline/Binaries/Win64/dwmapi.dll` (UE4SS Injection Proxy, 143 exports).
- **Runtime:** `HassleOnline/Binaries/Win64/ue4ss/UE4SS.dll` (RE-UE4SS v4.0.0, `Git SHA #30afe5ff`).
- **Critical `UE4SS-settings.ini` settings:**
  - `DefaultExecuteInGameThreadMethod = EngineTick`
  - `DefaultFNameToStringMethod = Scan`
  - `HookEngineTick = 1`
  - `HookUStructLink = 1`
  - `ConsoleEnabled = 0`, `GuiConsoleEnabled = 0`
  - `bUseUObjectArrayCache = false`, `bForceGUObjectArrayForIteration = false`, `DoEarlyScan = 0`
  - All other expensive hooks (`HookUObjectProcessEvent`, `HookProcessInternal`, `HookAActorTick`, etc.) disabled (`0`).

See [`templates/UE4SS-settings.reference.ini`](templates/UE4SS-settings.reference.ini) for the complete reference config.

---

## 6. Verified UE5 Vehicle Reflection & Lua ↔ Cohtml IPC Bridge

### Vehicle lookup & telemetry properties (verified from runtime behavior)
1. Get `PlayerController` via `UEHelpers.GetPlayerController()`.
2. Check `pc.Pawn` (walk `GetClass():GetSuperStruct()` up to 14 levels looking for class name `"Vehicle"`). If pawn isn't a vehicle, inspect `pawn:GetAttachParentActor()`.
3. Available methods/fields on `Vehicle`:
   - `vehicle:GetEngineRPM()` → numeric RPM
   - `vehicle:MaxEngineRPM` → numeric max RPM
   - `vehicle:GetGasPedal()` → numeric throttle input
   - `vehicle:GetBrakePedal()` → numeric brake input
   - `vehicle:GetVelocity()` + `vehicle:GetActorForwardVector()` → dot product for reverse detection (`along < -25` and `along^2 > speedSq * 0.36`)
   - `vehicle.NetworkID` → vehicle network ID

### Lightweight IPC without sockets/servers
- **Lua → Cohtml JS:** Lua writes fixed-width single-line status files into `HassleOnline/Content/UserInterface/Main/` (e.g. `custom-telemetry.txt`) using `seek("set", 0)` + `flush()`. Cohtml polls via relative `fetch('./custom-telemetry.txt?t=' + ...)` or XHR.
- **Cohtml JS → Lua:** JS emits structured lines via `console.log('[mod] save {...}')`, which Unreal writes into `%LOCALAPPDATA%\HassleOnline\Saved\Logs\HassleOnline.log` with prefix `LogGameface:`. Lua tails the log file incrementally and persists the JSON payload.
- **Launch arguments:** `-s <server_id>` appears on the `Command Line:` line in `HassleOnline.log`.

See clean original starter templates:
- [`templates/lua_telemetry_bridge_template.lua`](templates/lua_telemetry_bridge_template.lua)
- [`templates/cohtml_mod_entry_template.js`](templates/cohtml_mod_entry_template.js)

---

## 7. Optional Native C++ Extension Pattern (Advanced)

Only needed when Blueprint/UFunction reflection cannot reach an engine feature (e.g., client-side weather/time overrides, post-processing/FOV tweaks, forced reconnect):

1. Place a compiled x64 DLL inside `ue4ss/Mods/<YourMod>/Scripts/`.
2. Load it from Lua via `package.loadlib(dir .. "YourMod.dll", "YourModTick")`.
3. Schedule the tick in the UE game thread via `LoopInGameThreadWithDelay(100, tick)`.
4. Optionally pass commands via an env-var mailbox path (`MYMOD_MAILBOX`).
5. Use **MinHook** carefully for targeted native function detours.

---

## 8. Recommended Clean-Room Build Plan

1. **Pak builder script** — packs `index.html` + `assets/*` into an uncompressed UE5 `pak v12` (+ minimal paired `.utoc`/`.ucas`) with single-command install/uninstall.
2. **UI shell & settings panel** — single modular JS/CSS bundle with versioned `localStorage` / file persistence, live scale/color controls, and clean SPA DOM guards (`MutationObserver` + resilient selectors).
3. **Minimal UE4SS + Lua bridge** — only add `dwmapi.dll` + `ue4ss/` when live vehicle telemetry or native camera/world features are needed.
4. **Keep everything decoupled from third-party services** — no license lease timers, no bundled 90 MB Node server unless building a full multi-user launcher later.

---

## 9. Known Risks & Pitfalls

- **Game updates** may change hashed/renamed symbols inside stock `index.js` or upgrade the UE minor version (requiring matching UE4SS signatures).
- **Anti-cheat / signing changes:** Currently `.pak` signatures are not enforced and proxy `dwmapi.dll` loads freely; design mod features cleanly so UI overrides and native hooks are separately toggleable.
- **`Engine.ini`:** Observed being reset/deleted on game launch — don't rely on `DevToolsPort` staying persisted in `Saved/Config/Windows/Engine.ini` without verifying launch behavior.
- **No external copyright/PII:** Never commit stock `.pak`/`.ucas`/`.exe`/`.dll` or user `account-auth.json` files to version control.
