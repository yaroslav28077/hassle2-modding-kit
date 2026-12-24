# APEX v3 Design Brief & Craft Floor

## Visual Direction
**2026 Obsidian Automotive Minimalism** — airy floating typography over the 3D world, zero heavy desktop cards, refined tactile micro-interactions inspired by modern automotive clusters and iOS settings sheets.

## Locked UX Requirements (User Decisions)
1. **All assembly settings live 100% inside the stock smartphone screen (`.phone__screen`).** Never create a bottom desktop settings bar.
2. **The bottom cockpit bar (`#apex-world-bar`) is reserved exclusively for `/world` (`F6`)** — time of day, weather, and visual filter presets.
3. **Login & Registration screens (`Authorization`) must be centered cleanly** both horizontally and vertically over the crossfading `street/login/` locations.
4. **All in-game UI text must be in Russian** (matching stock Hassle 2.0). Studio shell UI (`workbench/server/studio.*`) is in Ukrainian.

## Tokens & Typography
- **Display / Numerals:** `'Exo 2'` (`600..700`, self-hosted Cyrillic + Latin `.woff2` in `workbench/mod/src/assets/fonts/`).
- **UI / Chat / Phone:** `'Onest'` (`400..700`, self-hosted Cyrillic + Latin `.woff2`).
- **Always use `font-variant-numeric: tabular-nums`** for money, speed, RPM, fuel, odometer, HP/Armor/Hunger, FPS/ping, clock, timers, sliders, and calculators.
- **Surfaces:** `--surface-0: #090C12`, `--surface-1: #111622`, `--surface-2: #171E2E`.
- **Hairlines:** `--hairline: rgba(255,255,255,0.08)`, `--hairline-strong: rgba(255,255,255,0.16)`, `--rim-top: inset 0 1px 0 rgba(255,255,255,0.06)`.
- **Accents (`apex-store.js`):** `ice` `#60A5FA` (default), `cyan` `#22D3EE`, `mint` `#34D399`, `rose` `#FB7185`, `amber` `#F59E0B`.

## Motion & Craft Rules (`emil-design-eng` + `impeccable`)
- **Curves:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`, `--ease-press: cubic-bezier(0.2, 0, 0, 1)`.
- **Press feedback:** `:active { transform: scale(0.97); }` (`100–160ms`).
- **Forbidden:**
  - `transition: all` (specify exact properties).
  - Animating from `scale(0)` (use `scale(0.95..0.985)` + opacity).
  - Unicode emoji/glyphs as UI icons (`‹`, `✕`, `♫`, `⏭`) — always use uniform `1.6–2px`-stroke inline SVGs.
  - One-sided border rails (`border-left`/`border-right` stripes) on rounded boxes or chat pills.
  - `skewX` dated bars or gradient text.
  - Eyebrow kickers above headings.
- **Accessibility & Contrast:** `:focus-visible` outlines with `var(--apex-accent)`, contrast ≥ 4.5:1 on both **Day** and **Night** backdrops, `@media (prefers-reduced-motion: reduce)`.
