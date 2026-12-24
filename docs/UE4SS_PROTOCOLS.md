# UE4SS & Cohtml IPC Protocols

How APEX v3 communicates between Cohtml JS (`pakchunk950-Windows_P.pak`) and UE4SS Lua mods running inside Hassle 2.0 (`UE 5.8 Shipping`, `RE-UE4SS v4.0.0`).

## One-Way JS → Lua (via `HassleOnline.log`)
Cohtml `console.log(...)` outputs `LogGameface: <Level>: <message>` lines into `Saved/Logs/HassleOnline.log`, which UE4SS Lua mods tail every 250–1000 ms:

| Prefix | Emitted By | Example Payload | Consumer |
|---|---|---|---|
| `[apex] save ` | `apex-store.js` | `[apex] save {"enabled":true,"accent":"ice",...}` | `StreetSave` → writes `Content/UserInterface/Main/apex-save.txt` |
| `[apex] world ` | `plugins/world-menu.js` | `[apex] world {"hour":21,"weather":"clear","filter":"stock"}` | `StreetSave` → writes `apex-world.txt` → read by `ApexWorld` Lua |
| `[street] cab ` | `plugins/cab-settings.js` | `[street] cab see=1 fov=85 lock=270 grip=1 up=0 fwd=0 tilt=-12 mouse=100 back=1 hide=0 glass=0` | `StreetCab` (`cab.lua`) live camera preview & settings |
| `[street] save ` | `plugins/cab-settings.js` | `[street] save {"cf":85,"cl":270,"cg":1,"cu":0,"cw":0,"ct":-12,"cm":100,"cb":1,"ch":0,"ctg":0}` | `StreetSave` → writes `street-save.txt` |

## One-Way Lua → JS (via `Content/UserInterface/Main/*.txt`)
JS polls relative URLs inside the Cohtml SPA root:
- `./street-rpm.txt` (preferred in-game) / `./custom-telemetry.txt` (Studio dev server mock):
  ```text
  rpm <seq> <rpm> <maxRpm> <gas_0_to_1> <brake_0_to_1> <R|-> <extra>
  ```
  In Studio (`window.__workbench`), `apex-speedometer.js` prioritizes synchronous `window.Speedometer.rpm` so stale telemetry files never override live sliders.
- `./street-cab.txt`:
  ```text
  cab <unix_ts> <ready> <in_cab> <has_wheel> <grip> <byKey> <fov> <lock> <up> <fwd> <tilt> <mouse> <back> <hide> <glass>
  ```
- `./apex-world.txt` (written by `StreetSave`, polled every 250 ms by `workbench/ue4ss-mods/ApexWorld/ue4ss/Mods/ApexWorld/Scripts/main.lua`):
  ```text
  world 1 <unix_ts>
  {"hour":21,"weather":"clear","filter":"stock"}
  ```

## Deployment on Windows (Local User Side)
1. Build patch triplet:
   ```bash
   python workbench/tools/build_pak.py
   ```
   Outputs `workbench/dist/pakchunk950-Windows_P.{pak,utoc,ucas}`.
2. Install / check / uninstall cleanly using manifest tracking:
   ```bash
   python workbench/tools/deploy.py install
   python workbench/tools/deploy.py status
   python workbench/tools/deploy.py uninstall
   ```
3. Optional UE4SS mods: place `RE-UE4SS v4.0.0` (`dwmapi.dll` + `ue4ss/`) into `HassleOnline/Binaries/Win64/` and copy `workbench/ue4ss-mods/ApexWorld/` into `ue4ss/Mods/`.
