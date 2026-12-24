# Stock Hassle 2.0 PC Cohtml Contracts & Pitfalls

Verified directly from **Hassle 2.0 (`Hassle Online` — UE 5.8 Shipping + Coherent Gameface / Cohtml)**.

## Runtime Architecture
- **Engine:** Unreal Engine 5.8 Shipping (`Game__Shipping__Win64`, MSVC).
- **UI Mount Point:** `../../../HassleOnline/Content/UserInterface/Main/` (stock UI lives inside `pakchunk166..183-Windows.pak`, Oodle-compressed).
- **Patch Pak Precedence:** stock `Order=3`, `*_P` `Order=103`, `*_3_P` `Order=403`, `*_4_P` `Order=503`. Unencrypted, unsigned `pak v11/v12` + `utoc v8`.
- **Entry HTML:** `/index.html` loads `./assets/index.js` (1.26 MB Vue/Vite SPA) and `./assets/index.css`. Our mod injects `./assets/hassle_custom_mod.css` and `./assets/hassle_custom_mod.js` before `</body>`.

## PC Runtime Mode
- Initialized via `OnEngineInitialized('default', 'Windows', false)` (`engine === 'default'`, `isMobile === false`).
- `isHassleHud` is `engine !== 'legacy' && isMobile`, so PC uses `HudRadmir` (`.hud-info`, `.hud-radmir-speedometer`).
- `Speedometer` type enum `Uu`: `0=BICYCLE, 1=CAR_ECONOMY, 2=CAR_COMFORT, 3=CAR_PREMIUM, 4=TRUCK, 5=PLANE, 6=BOAT, 7=TRAIN`. Passing `null` hides it.
- `ChatMessageAdded(text, hexColor)` expects **6-digit hex string without `#`** (e.g., `'FFFFFF'`, `'FFE082'`), NOT an integer.

## Real PC Interface Contracts
| Interface Name | Open Call | Key DOM Selectors |
|---|---|---|
| `Hud` | Always mounted | `.hud-info`, `.hud-radmir-speedometer`, `#radmir-chat`, `.hud-radmir-radar`, `.map-mask`, `.hud-hassle-map__rotate-wrapper` |
| `Phone` | `openInterface('Phone')` | `.phone__body` (`31.11vh × 62.2vh`), `.phone__header`, `.phone__screen-wrapper`, `.phone__screen`, `.phone-main-screen__wallpaper`, `.phone-main-screen__apps-container` (`flex-direction: column-reverse`), `.phone-main-screen__apps-row` (**5 icons per row** on PC) |
| `Authorization` (Login) | `openInterface('Authorization', ['auth', 'Nick'])` | `.authorization`, `.authorization__gradient`, `.authorization__logo`, `.login-auth`, `.login-head`, `.login-form`, `.authorization-field__box`, `.login-form__button` |
| `Authorization` (Register) | `openInterface('Authorization', ['register', [[1..6],[7..12]], 16])` | `.authorization.authorization_register`, `.registration`, `.registration__container`, `.registration-form`, `.registration-pagination`, `.registration-modal` |
| `InventoryNew` | `openInterface('InventoryNew')` + `setParams([...])`, `setItems([...])` | `.inventory`, `.inventory-player`, `.inventory-main`, `.inventory__title`, `.inventory-container__slot`, `.inventory-extra__container`, `.inventory-action__content`, `.inventory-action__modal` |
| `PauseMenu` | `openInterface('PauseMenu')` | `.pause-menu`, `.pause-menu__bg` (`z-index: -1`), `.pause-menu-play`, `.pause-menu-button`, `.pause-menu-exit-modal__content` |
| `MainMenu` | `openInterface('MainMenu')` (requires `window.GameSettings` stub) | `.main-menu`, `.main-menu-header`, `.main-menu-header__tab`, `.main-menu-header__tab_active`, `.main-menu-selected-tab-line` |
| `FastMap` | `openInterface('FastMap')` | `.fast-map`, `.fast-map__map`, `.fast-map__map-content`, `.fast-map__map-hints-bar` |

## Critical Pitfalls Already Solved (DO NOT REINTRODUCE)
1. **Cohtml recursion crash:** `cohtml.js` overwrites `engine.on` to call `AddOrRemoveOnHandler`. Inside `AddOrRemoveOnHandler`/`RemoveOnHandler`, mutate the internal `handlers` `Map` directly — NEVER call `engine.on`/`engine.off`.
2. **Broken `PauseMenu` / `MainMenu` backgrounds:** Do NOT add opaque `background` or `backdrop-filter` onto `.pause-menu` or `.main-menu` root elements. That creates a new stacking context and hides their `z-index: -1` backgrounds and character skin!
3. **Broken `InventoryNew` flex layout:** `.inventory-main`, `.inventory-extra__container`, and `.inventory-action__content` are transparent layout wrappers in stock CSS. Do NOT give them card backgrounds, borders, or `border-radius`. Theme `.inventory-container__slot`, dividers, and `.inventory-action__modal` instead.
4. **Crushed `Authorization` / `Registration` forms:** Stock forms are `55.56vh` / `85vh` wide. Never apply `max-width: 480px` or catch-all `.authorization_register > div:not(...)` selectors (which break `.registration-modal` and `.registration-pagination`). Target `.login-auth` and `.registration__container` explicitly with `width: auto; max-width: 92vw;`.
5. **Invisible injected Phone app icons:** Stock Phone CSS is Vue-scoped (`[data-v-c09f355c]`). Dynamically injected `.apex-phone-app__img` elements MUST explicitly declare `width: 4.44vh; height: 4.44vh; flex: none;`. Keep labels as hover tooltips (`display: none` by default) so icons align pixel-for-pixel at `47.94×47.94 px` on 1920×1080.
6. **3D Map escaping minimap / `FastMap`:** Stock `.map-mask` and `.fast-map__map-content` lack `position: relative; overflow: hidden;`. Always enforce both before mounting `.sm3`.
7. **Dim unreadable chat:** Stock `.radmir-chat_inactive` fades `#radmir-chat` to `opacity: 0.2`. Override `.radmir-chat_inactive` to `opacity: 0.92` when `apex-chat-on` is active.
8. **Broken Vue reactive refs:** Never `display: none` or remove `.hud-info`, `.hud-radmir-speedometer`, or `.hud-hassle-speedometer`. Use `opacity: 0 !important; pointer-events: none !important;`.
9. **Wrong `Registration` `openParams`:** Passing a string instead of a 2D skins array (`[[1,2,...], [7,8,...]]`) crashes/breaks registration UI initialization.
10. **`Phone` must NOT be in `isAnyModalOpen()`:** Excluding `Phone` keeps `#apex-hud` and `#apex-speedo` live-visible while the user adjusts settings inside the smartphone.
