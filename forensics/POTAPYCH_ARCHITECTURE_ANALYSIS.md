# Повний форензік-аналіз Potapych Studio (`v0.3.34`) на Hassle 2.0

- **Базовий знімок (сток):** `baseline` (`960` файлів, `12 534.87 MB`, SHA-256)
- **Після установки/запуску:** `after_potapych` (`1 045` файлів, `12 801.95 MB`, SHA-256)
- **Загальний diff:** **+87 додано**, **~1 змінено**, **-2 видалено**
- **Подій у `live_events.jsonl`:** `474`
- **Жоден файл у `Hassle Online` або `Potapych Studio` не змінювався й не видалявся.**

---

## 1. Архітектура лаунчера Potapych Studio

Встановлено в `%USERPROFILE%\AppData\Local\Potapych Studio` (+ ярлики на Desktop, Start Menu, ключ `HKCU\...\Uninstall\HassleWorkshop-Uninstall-<HASH>`).

- **Оболонка:** .NET WinForms + Microsoft **WebView2** (`Potapych Studio.exe`, 2.17 MB, `Microsoft.Web.WebView2.*.dll`, `WebView2Loader.dll`).
- **Локальний бекенд:** вбудований **`node.exe`** (93.9 MB) + **`runtime/server.cjs`** (653 KB), що крутить локальний HTTP-сервер (`127.0.0.1`) та спілкується з `https://api.potapych.studio`.
- **Ключ пристрою:** `runtime/Potapych-DeviceKey.exe` (7 KB, .NET CUI).
- **Підпис каталогу:** `runtime/content-catalog-trust.json` (RSA public key `potapych-studio-release-2026`).
- **Локальний UI лаунчера:** `runtime/public/` (`index.html`, `launcher.html`, `app.js`, `style.css`, `desktop.css`, шрифти, медіа).
- **Локальні JS-модулі для гри (`runtime/local-mods/`):**
  - `auth-music-game.js` (2 990 B) — музика екрану входу (`soundId = 990001`, `hassle_mod/auth_music.mp3`)
  - `auth-volume-game.js` (9 787 B) — гучність музики входу (`potapych-auth-volume-unmuted`)
  - `game-session.js` (6 235 B) — сесійний міст `window.workshopGameHelpers`
  - `gta-hud-game.js` (6 904 B) — lease-завантажувач HUD (`window.workshopGtaHud`, `maxLeaseMs = 10 хв`)
  - `phone-grid.js` (3 971 B) — сітка додатків у телефоні (`window.psPhoneGrid`)
  - `session-interfaces-game.js` (4 120 B) — перевірка ліцензій/статусів модів (`window.workshopInterfaceActive`, `window.workshopModInterface`)
  - `helpers-native/ue4ss-main.lua` (985 B) — завантажувач `PotapychHelpers.dll`
  - Шаблонні порожні IoStore-заглушки: `pakchunk977/978-Windows_3_P.{ucas,utoc}`, `pakchunk990-Windows_4_P.{ucas,utoc}`.

### Вбудований каталог (`runtime/catalog.json`)
- **Збірка:** `gta-vi` (GTA VI UI)
- **Модифікації:** `wheel` (вид з салону з рулём), `dragy`, `resale-calculator`, `original-badges`, `auth-music`, `phone-market`, `map-3d`, `radio`, `helpers`.

---

## 2. Повний список змін у `Hassle Online` (85 доданих файлів)

Жоден стоковий `.exe`, `.dll` або стоковий `pakchunk0..102` **не пропатчено** — усі зміни зроблені через **окремі файли-надбудови**.

### A. Proxy DLL + RE-UE4SS (нативний хук-фреймворк)
- `HassleOnline/Binaries/Win64/dwmapi.dll` (273 KB) — **UE4SS Injection Proxy** (143 експорти, завантажує `ue4ss\UE4SS.dll`).
- `HassleOnline/Binaries/Win64/ue4ss/UE4SS.dll` (19.8 MB) — **RE-UE4SS v4.0.0** (`Git SHA #30afe5ff`). Виявлена версія рушія гри: **UE 5.8 Shipping** (`DefaultExecuteInGameThreadMethod = EngineTick`, `HookEngineTick = 1`, `HookUStructLink = 1`, `ConsoleEnabled = 0`, `GuiConsoleEnabled = 0`).
- `HassleOnline/Binaries/Win64/ue4ss/UE4SS-settings.ini` (9.1 KB)
- `HassleOnline/Binaries/Win64/ue4ss/LICENSE` (1.1 KB)
- `HassleOnline/Binaries/Win64/ue4ss/UE4SS.log` (50.1 KB, створився при запуску гри)

### B. Моди UE4SS (`HassleOnline/Binaries/Win64/ue4ss/Mods/`)
- `mods.txt` (31 B):
  ```text
  StreetSave : 1
  StreetRpm : 1
  ```
- **`PotapychHelpers`** (`enabled.txt` + `Scripts/main.lua` + **`Scripts/PotapychHelpers.dll`**, 35.2 KB):
  - Експорти DLL: **`EmDispatchCommand`**, **`PotapychHelpersTick`**.
  - Використовує **MinHook** (`MH_ERROR_*`, `VirtualAlloc`, `VirtualProtect`).
  - Внутрішні команди/модулі (за рядками DLL): `picture-world`, `visual-world`, `time-world`, `time-actor`, `time-subsystem-and-actor`, `weather-world`, `weather-preset`, `reconnect-disconnect-timeout`.
  - IPC через змінну середовища **`POTAPYCH_STUDIO_HELPERS_MAILBOX`** (або fallback `EM_STUDIO_HELPERS_MAILBOX`). Lua-обгортка викликає `PotapychHelpersTick()` кожні **100 мс** у game thread (`LoopInGameThreadWithDelay(100, ...)`).
- **`StreetCab`** (`enabled.txt` + `Scripts/main.lua`, `cab.lua` 37.7 KB, `wheels.lua` 83.0 KB) — вид від першої особи з рулем; циклічно запускається через `LoopInGameThreadAfterFrames(1, run)` (fallback кожні 5 мс).
- **`StreetRpm`** (`Scripts/main.lua` 3.7 KB) — читає через UE-рефлексію `GetEngineRPM`, `GetGasPedal`, `GetBrakePedal`, `MaxEngineRPM`, напрямок `R`, `StreetHp`/`NetworkID` кожні 50 мс і пише у `Content/UserInterface/Main/street-rpm.txt`.
- **`StreetSave`** (`Scripts/main.lua` 2.8 KB) — tail-ить `AppData\Local\HassleOnline\Saved\Logs\HassleOnline.log`, виловлює рядки `LogGameface: ... [street] save {...}` та `-s <server>` з `Command Line:` і зберігає в `street-save.txt` / `street-srv.txt`.
- `shared/UEHelpers/UEHelpers.lua` (10.0 KB) — стандартна бібліотека UE4SS.

### C. UE5 `.pak` / `.utoc` / `.ucas` патч-контейнери (`HassleOnline/Content/Paks/`, 24 файли)

Усі контейнери **незашифровані** (`encrypted: False`), без стиснення (`comp: []`), `pak v11/v12`, `utoc v8`.

| Контейнер | Порядок UE (з логу) | Розмір `.pak` / `.ucas` / `.utoc` | Mount point | Вміст |
|---|---|---|---|---|
| `pakchunk993-Windows_P` | `103` | 347 B / 901.9 KB / 1.0 KB | `../../../` | `utoc`: 7 записів (`RU/BY/KZ/UA/Custom/Empty.uasset`, прапори номерних знаків/регіонів) |
| `pakchunk992-Windows_P` | `103` | 823 B / 30.9 MB / 35.0 KB | `../../../` | `pak`: 2 `.stinfo` (ShaderTypeInfo); `utoc`: 322 записи (`badge_*.uasset/.ubulk` — шильдики авто) |
| `pakchunk990-Windows_P` | `103` | 43.8 MB / 64 B / 240 B | `.../UserInterface/Main/` | `pak`: **1 720 файлів** (шрифти, UI-ресурси збірки GTA VI, `/index.html`) |
| `pakchunk975-Windows_3_P` | `403` | 5.2 KB / 30.9 MB / 35.0 KB | `.../UserInterface/` | `pak`: `CaseItem.js`, `brandNames.js`, `potapych-badges-revision.txt`; `utoc`: той самий набір 322 шильдиків (`SHA-256` ідентичний `992-Windows_P`) |
| `pakchunk977-Windows_3_P` | `403` | 16.4 MB / 64 B / 240 B | `.../UserInterface/Main/` | `pak`: **5 350 файлів** (`Workshop-Music.json`, `/index.html`, `assets/hassle_mod_auth_music.js`, `sounds/hassle_mod/playlist-0..2.mp3`, `street/map-3d.css`, тайли 3D-карти `street/map/...`) |
| `pakchunk979-Windows_3_P` | `403` | 1.7 KB / 64 B / 240 B | `.../UserInterface/Main/` | `pak`: `/index.html` (+`<script src="./assets/workshop-radio.js">`), `assets/workshop-radio.js` (**0 B заглушка**) |
| `pakchunk980-Windows_3_P` | `403` | 1.8 KB / 64 B / 240 B | `.../UserInterface/Main/` | `pak`: `/index.html` (+`<script src="./assets/workshop-helpers.js">`), `assets/workshop-helpers.js` (**0 B заглушка**) |
| `pakchunk990-Windows_4_P` | `503` | 1.5 KB / 64 B / 240 B | `.../UserInterface/Main/` | `pak`: `/index.html` (додає `<script src="./assets/hassle_mod_auth_music.js">`) |

### D. Текстовий міст Gameface / Cohtml ↔ UE4SS (`HassleOnline/Content/UserInterface/Main/`)
- `street-cab.txt` (50 B) — `cab 1798030619 0 0 0 1 0 85 270 0 0 -12 100 1 0 0`
- `street-save.txt` (23 B) — `street 1 1798030617\n{}`
- `street-srv.txt` (14 B) — `16 1798030619`

### E. Кеш пакетів та службові папки в корені гри
- **`.potapych-studio-packages/`** (37 файлів) — content-addressed сховище (більшість імен файлів = їхній SHA-256):
  - `gta-vi/` (25 файлів: `dwmapi.dll`, `UE4SS.dll`, `UE4SS-settings.ini`, `UEHelpers.lua`, `mods.txt`, `StreetRpm`, `StreetSave`, `pakchunk990/992/993`, `active-helpers/*`, `session-index.{pak,ucas,utoc}`, `installed-revision.txt`, `owns-defaults`)
  - `map-3d/` (2 файли: незашифрований `.pak` 13.1 MB із `map-3d.css` + `installed-revision.txt`)
  - `phone-market/` (4 файли: незашифрований `.pak` 1.3 MB із `index.html`/маркетом + 2 порожні заглушки `.ucas/.utoc` + `installed-revision.txt`)
  - `wheel/` (`assets.bin` — **GZIP-архів JSON із base64-кодованими** `dwmapi.dll`, `UE4SS.dll`, `UE4SS-settings.ini`, `UEHelpers.lua`, `StreetCab/*`, `skin`; + маркер `enabled`)
  - `wheel-runtime/` (`6`, `7`, `8`, `9` — копії `enabled.txt`, `StreetCab/main.lua`, `cab.lua`, `wheels.lua`)
- **`HassleOnline/Content/.workshop-soundcloud/`** (4 файли):
  - `journal.json` (відстеження `used` vs `original` SHA-256 для `pakchunk977-Windows_3_P.*`)
  - резервна `pakchunk977-Windows_3_P.{pak,ucas,utoc}` (3.3 MB, 6 файлів музики без тайлів 3D-карти).
- **`.prototype-patcher/restore-session.json`** (`1`).

---

## 3. Зміни в `AppData\Local\HassleOnline` та системі

- **Додано:** `Saved/Config/CrashReportClient/UECC-Windows-53CCC3614075147B7A8B629F055C4773/CrashReportClient.ini` (408 B), `Saved/Logs/HassleOnline-backup-2026.12.23-11.19.33.log` (11.5 MB).
- **Змінено:** `Saved/Logs/HassleOnline.log` (ротація логу при запуску гри).
- **Видалено:**
  - `Saved/Config/Windows/Engine.ini` (53 B, містив `DevToolsPort=0`) — видалено о `12:56:55.409836Z` одразу під час запуску гри.
  - `Saved/Logs/HassleOnline-backup-2026.12.18-19.43.35.log` (ротація старого логу UE5).
- **AppData / Ярлики / Реєстр:** створено `AppData\Local\Potapych Studio`, ярлики `Potapych Studio.lnk` на Desktop і в Start Menu, запис `Uninstall` у `HKCU`.

---

## 4. Через які механізми Potapych Studio працює (підсумок)

1. **Без модифікації стокових файлів гри.** Усі заміни асетів та UI йдуть через пріоритетні патч-паки UE5 (`*_P` / `Order=103`, `*_3_P` / `Order=403`, `*_4_P` / `Order=503`).
2. **Cohtml / Gameface JS-ін'єкція через підміну `/index.html` у `.pak`.** `index.html` підключає `./assets/hassle_mod_auth_music.js`, `./assets/workshop-radio.js`, `./assets/workshop-helpers.js`. Динамічні ліцензії та стилі HUD/модів (`window.workshopGtaHud`, `window.workshopModInterface`, `window.workshopGameHelpers`) працюють із lease-сесіями через `runtime/server.cjs` (`node.exe` на `127.0.0.1`).
3. **Нативний хукінг через `dwmapi.dll` → `RE-UE4SS v4.0.0` (UE 5.8).**
   - `dwmapi.dll` підхоплюється грою при старті (DLL hijacking/proxy) і вантажить `ue4ss\UE4SS.dll`.
   - `UE4SS.dll` хукає `EngineTick` та `UStruct::Link` і запускає Lua-моди (`StreetSave`, `StreetRpm`, `StreetCab`, `PotapychHelpers`).
4. **C++ DLL + MinHook всередині UE4SS (`PotapychHelpers.dll`).** Завантажується з Lua через `package.loadlib` і викликається кожні 100 мс (`PotapychHelpersTick`). Команди передаються через mailbox-директорію (`POTAPYCH_STUDIO_HELPERS_MAILBOX`). Використовує **MinHook** для перехоплення функцій рушія (погода, час, візуальні налаштування, реконект).
5. **Обмін станом між Cohtml (JS) і UE4SS (Lua) через текстові файли** у `Content/UserInterface/Main/`: `street-rpm.txt`, `street-save.txt`, `street-cab.txt`, `street-srv.txt`, а також через парсинг `HassleOnline.log` (`LogGameface: ... [street] save {...}`).
6. **Сесійне складання/відкат патч-паків** перед стартом гри (`live_events.jsonl` зафіксував о `12:56:53Z` розгортання `active-helpers`, `session-index.*` та 18 файлів у `Content/Paks/`, плюс ротацію 6 попередніх).

