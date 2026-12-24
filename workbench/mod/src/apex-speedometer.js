/* APEX v2 — 60fps Fluid Blade Speedometer (SVG damped lerp + dynamic beacon dot) */
(function () {
  if (window.ApexSpeedometer) return;

  const store = window.ApexStore;
  if (!store) return;

  // Sweeping horizontal-upward blade curve (viewBox 352 x 152)
  const BLADE_PATH = 'M 20,104 C 86,56 196,28 332,34';
  const REDLINE_FRAC = 0.82; // Last 18% of blade tinted crimson

  let el = null;
  let refs = {};
  let bladeTotalLen = 0;
  let rafId = null;
  let telTimer = null;
  let lastFrameTs = 0;

  let displayRpm = 0;
  let displaySpeed = 0;
  let displayGas = 0;
  let displayBrake = 0;
  let lastDomState = { speed: -1, rpm: -1, gear: '', unit: '', fuel: -1, odo: '' };

  let livePedals = { gas: 0, brake: 0, active: false, rpm: null, maxRpm: null, reverse: null };

  function buildTicks() {
    const labels = [0, 2, 4, 6, 8];
    const tmpPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    tmpPath.setAttribute('d', BLADE_PATH);
    const len = tmpPath.getTotalLength();
    const parts = [];
    for (let i = 0; i < labels.length; i++) {
      const t = i / (labels.length - 1);
      const pt = tmpPath.getPointAtLength(len * t);
      const ptNext = tmpPath.getPointAtLength(Math.min(len, len * t + 2));
      const dx = ptNext.x - pt.x;
      const dy = ptNext.y - pt.y;
      const mag = Math.hypot(dx, dy) || 1;
      // Normal pointing upward (negative y)
      const nx = dy / mag;
      const ny = -dx / mag;
      const tx = pt.x + nx * 16;
      const ty = pt.y + ny * 16 + 3.5;
      const tickX1 = pt.x + nx * 6;
      const tickY1 = pt.y + ny * 6;
      const tickX2 = pt.x + nx * 10;
      const tickY2 = pt.y + ny * 10;
      const isRed = i === labels.length - 1;
      parts.push(`<line x1="${tickX1.toFixed(1)}" y1="${tickY1.toFixed(1)}" x2="${tickX2.toFixed(1)}" y2="${tickY2.toFixed(1)}" class="ax-b-tick${isRed ? ' is-red' : ''}"/>`);
      parts.push(`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" class="ax-b-tick-lbl${isRed ? ' is-red' : ''}" text-anchor="middle">${labels[i]}</text>`);
    }
    return parts.join('');
  }

  function mount() {
    if (el && document.body && document.body.contains(el)) return;
    if (!document.body) return;

    el = document.createElement('section');
    el.id = 'apex-speedo';
    el.setAttribute('aria-label', 'APEX Спидометр');
    el.innerHTML = `
      <div class="ax-blade-wrap">
        <svg class="ax-blade-svg" viewBox="0 0 352 152" aria-hidden="true">
          <defs>
            <linearGradient id="ax-blade-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="rgba(255,255,255,0.65)"/>
              <stop offset="48%" stop-color="var(--apex-accent)"/>
              <stop offset="82%" stop-color="var(--apex-accent)"/>
              <stop offset="100%" stop-color="#FB7185"/>
            </linearGradient>
            <filter id="ax-tip-glow" x="-120%" y="-120%" width="340%" height="340%">
              <feGaussianBlur stdDeviation="3.2" result="blur"/>
              <feMerge>
                <feMergeNode in="blur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>

          <path d="${BLADE_PATH}" class="ax-b-track"/>
          <path d="${BLADE_PATH}" class="ax-b-redline-zone" data-r="redZone"/>
          <path d="${BLADE_PATH}" class="ax-b-fill" data-r="bladeFill"/>
          <g class="ax-b-ticks">${buildTicks()}</g>
          <circle cx="20" cy="104" r="5" class="ax-b-tip" data-r="tipDot" filter="url(#ax-tip-glow)"/>
        </svg>

        <div class="ax-blade-readout">
          <div class="ax-blade-speed-line">
            <span class="ax-b-speed" data-r="speed">0</span>
            <div class="ax-b-side">
              <span class="ax-b-gear" data-r="gear">N</span>
              <span class="ax-b-unit" data-r="unit">км/ч</span>
            </div>
          </div>
          <div class="ax-b-rpm-line"><b data-r="rpm">0</b> об/мин</div>
        </div>
      </div>

      <div class="ax-b-meta">
        <div class="ax-b-fuel">
          <svg class="ax-b-ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V20M3.5 20h12M7.5 7.5h4v3.5h-4zM14 9.5h2a2 2 0 0 1 2 2v4.5a1.5 1.5 0 0 0 3 0V9.5L18 6.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <div class="ax-b-fuel-track"><div class="ax-b-fuel-fill" data-r="fuelBar"></div></div>
          <span class="ax-b-fuel-num" data-r="fuelNum">0 л</span>
        </div>
        <span class="ax-b-odo" data-r="odo">42 815 км</span>
      </div>

      <div class="ax-b-pedals" data-r="pedalsWrap">
        <div class="ax-b-pedal is-brk">
          <div class="ax-b-pedal-fill" data-r="brkBar"></div>
        </div>
        <div class="ax-b-pedal is-gas">
          <div class="ax-b-pedal-fill" data-r="gasBar"></div>
        </div>
      </div>

      <div class="ax-b-icons" data-r="indWrap">
        <span class="ax-b-ind" data-r="indLeft" title="Левый поворот">
          <svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="ax-b-ind" data-r="indLights" title="Фары">
          <svg viewBox="0 0 24 24"><path d="M10.5 6.5a5.5 5.5 0 0 0 0 11H13v-11h-2.5zM16 8.5h4M16 12h4.5M16 15.5h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </span>
        <span class="ax-b-ind" data-r="indBelt" title="Ремень безопасности">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M7.5 19.5l1.8-8.5h5.4l1.8 8.5M7 9.5l10 9.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </span>
        <span class="ax-b-ind" data-r="indLock" title="Центральный замок">
          <svg viewBox="0 0 24 24"><rect x="6.5" y="11" width="11" height="8.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 11V8a3 3 0 0 1 6 0v3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </span>
        <span class="ax-b-ind" data-r="indEngine" title="Двигатель">
          <svg viewBox="0 0 24 24"><path d="M4.5 10.5H6v3H4.5zM8 8.5h7.5l2 2H20v4.5h-2l-2 2H8l-2-2v-4.5l2-2zM10.5 6.5h3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>
        </span>
        <span class="ax-b-ind" data-r="indRight" title="Правый поворот">
          <svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
      </div>
    `;

    document.body.appendChild(el);
    refs = {};
    el.querySelectorAll('[data-r]').forEach((node) => {
      refs[node.getAttribute('data-r')] = node;
    });

    bladeTotalLen = refs.bladeFill.getTotalLength();
    refs.bladeFill.style.strokeDasharray = `${bladeTotalLen.toFixed(2)} ${bladeTotalLen.toFixed(2)}`;
    refs.bladeFill.style.strokeDashoffset = `${bladeTotalLen.toFixed(2)}`;

    // Position the static redline tail (last 18% of blade)
    const redLen = bladeTotalLen * (1 - REDLINE_FRAC);
    const redStart = bladeTotalLen * REDLINE_FRAC;
    refs.redZone.style.strokeDasharray = `${redLen.toFixed(2)} ${bladeTotalLen.toFixed(2)}`;
    refs.redZone.style.strokeDashoffset = `-${redStart.toFixed(2)}`;
  }

  async function pollTelemetryFile() {
    const candidates = window.__workbench
      ? ['./custom-telemetry.txt']
      : ['./street-rpm.txt', './custom-telemetry.txt'];
    for (const url of candidates) {
      try {
        const resp = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' });
        if (!resp.ok) continue;
        const txt = (await resp.text()).trim();
        const parts = txt.split(/\s+/);
        if ((parts[0] === 'rpm' || parts[0] === 'tel') && parts.length >= 7) {
          livePedals.active = true;
          livePedals.rpm = Number(parts[2]);
          livePedals.maxRpm = Number(parts[3]);
          livePedals.gas = Math.max(0, Math.min(1, Number(parts[4]) || 0));
          livePedals.brake = Math.max(0, Math.min(1, Number(parts[5]) || 0));
          livePedals.reverse = parts[6] === 'R';
          return;
        }
      } catch (_e) {}
    }
    livePedals.active = false;
  }

  function formatSpaced(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function frame(ts) {
    rafId = requestAnimationFrame(frame);
    mount();
    if (!el || !bladeTotalLen) return;

    const dt = lastFrameTs ? Math.min(0.06, (ts - lastFrameTs) / 1000) : 0.016;
    lastFrameTs = ts;

    const cfg = store.get();
    const hud = typeof window.getInterface === 'function' ? window.getInterface('Hud') : null;
    const sp = hud && hud.speedometer;
    const shouldShow =
      cfg.enabled &&
      cfg.speedoEnabled &&
      !store.isComparing() &&
      sp &&
      sp.show &&
      !hud.hudIsHidden &&
      !store.isAnyModalOpen();

    if (!shouldShow) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    if (el.hidden) el.hidden = false;

    const rawSpeed = Math.max(0, Number((window.Speedometer && window.Speedometer.speed) || 0));
    const targetSpeed = cfg.speedUnit === 'mph' ? rawSpeed * 0.621371 : rawSpeed;
    const tach = sp.tachometer || {};
    // In Studio workbench mode, prefer live window.Speedometer.rpm so stale telemetry file never overrides slider state.
    // In real Hassle 2.0 (UE4SS Lua bridge), prefer livePedals.rpm when active.
    const isWorkbench = Boolean(window.__workbench);
    const targetRpm = Math.max(
      0,
      Number(
        (!isWorkbench && livePedals.active && Number.isFinite(livePedals.rpm) ? livePedals.rpm : null) ??
        (window.Speedometer && Number.isFinite(Number(window.Speedometer.rpm)) ? window.Speedometer.rpm : null) ??
        tach.rpm ??
        0
      )
    );
    const maxRpm = Math.max(1000, Number((livePedals.active && livePedals.maxRpm) || tach.maxRpm || 8000));
    const targetGas = livePedals.active ? livePedals.gas : (rawSpeed > 2 ? Math.min(1, targetRpm / maxRpm) : 0);
    const targetBrake = livePedals.active ? livePedals.brake : 0;

    // Frame-rate independent smooth damped lerp
    const kRpm = 1 - Math.exp(-13 * dt);
    const kSpd = 1 - Math.exp(-15 * dt);
    const kPed = 1 - Math.exp(-14 * dt);

    displayRpm += (targetRpm - displayRpm) * kRpm;
    displaySpeed += (targetSpeed - displaySpeed) * kSpd;
    displayGas += (targetGas - displayGas) * kPed;
    displayBrake += (targetBrake - displayBrake) * kPed;

    if (Math.abs(targetRpm - displayRpm) < 2) displayRpm = targetRpm;
    if (Math.abs(targetSpeed - displaySpeed) < 0.08) displaySpeed = targetSpeed;

    const ratio = Math.max(0, Math.min(1, displayRpm / maxRpm));
    const isRedline = ratio >= 0.9;

    // Fluid blade sweep + beacon dot tracking
    const drawLen = bladeTotalLen * ratio;
    refs.bladeFill.style.strokeDashoffset = `${(bladeTotalLen - drawLen).toFixed(2)}`;
    const pt = refs.bladeFill.getPointAtLength(drawLen);
    refs.tipDot.setAttribute('cx', pt.x.toFixed(2));
    refs.tipDot.setAttribute('cy', pt.y.toFixed(2));
    refs.tipDot.classList.toggle('is-redline', isRedline);
    el.classList.toggle('is-redline', isRedline);

    // Update text nodes only when value changes
    const spdInt = Math.round(displaySpeed);
    const rpmRounded = Math.round(displayRpm / 10) * 10;
    const unitTxt = cfg.speedUnit === 'mph' ? 'mph' : 'км/ч';
    let gearTxt = String(tach.gear || (rawSpeed < 1 ? 'N' : 'D1'));
    if (livePedals.active && livePedals.reverse) gearTxt = 'R';

    if (spdInt !== lastDomState.speed) {
      refs.speed.textContent = String(spdInt);
      lastDomState.speed = spdInt;
    }
    if (rpmRounded !== lastDomState.rpm) {
      refs.rpm.textContent = formatSpaced(rpmRounded);
      lastDomState.rpm = rpmRounded;
    }
    if (unitTxt !== lastDomState.unit) {
      refs.unit.textContent = unitTxt;
      lastDomState.unit = unitTxt;
    }
    if (gearTxt !== lastDomState.gear) {
      refs.gear.textContent = gearTxt;
      lastDomState.gear = gearTxt;
    }
    refs.gear.classList.toggle('is-redline', isRedline);
    refs.gear.classList.toggle('is-reverse', gearTxt.toUpperCase().startsWith('R'));

    // Fuel & odometer
    const fuel = Math.max(0, Math.floor(Number(sp.fuel) || 0));
    const maxFuel = Math.max(1, Number(sp.maxFuel) || 100);
    const fuelPct = Math.max(0, Math.min(100, (fuel / maxFuel) * 100));
    if (fuel !== lastDomState.fuel) {
      refs.fuelBar.style.width = `${fuelPct.toFixed(1)}%`;
      refs.fuelBar.classList.toggle('is-low', fuelPct <= 18);
      refs.fuelNum.textContent = `${fuel} ${sp.fuelUnit || 'л'}`;
      lastDomState.fuel = fuel;
    }

    const odoNum = Math.max(0, Math.floor(Number(String(sp.mileage ?? '0').replace(/\D/g, '')) || 0));
    const odoFmt = `${formatSpaced(odoNum)} км`;
    if (odoFmt !== lastDomState.odo) {
      refs.odo.textContent = odoFmt;
      lastDomState.odo = odoFmt;
    }

    // Subtle 2px gas / brake traces
    refs.pedalsWrap.hidden = !cfg.showPedals;
    if (cfg.showPedals) {
      refs.gasBar.style.width = `${(displayGas * 100).toFixed(1)}%`;
      refs.brkBar.style.width = `${(displayBrake * 100).toFixed(1)}%`;
    }

    // Status icons
    refs.indWrap.hidden = !cfg.showIndicators;
    if (cfg.showIndicators) {
      const p = sp.params || {};
      refs.indLeft.classList.toggle('is-blink', Boolean(p.turns && p.turns.left));
      refs.indRight.classList.toggle('is-blink', Boolean(p.turns && p.turns.right));
      refs.indLights.classList.toggle('is-on', Boolean(p.lights));
      refs.indBelt.classList.toggle('is-warn', !p.seatBelt);
      refs.indBelt.classList.toggle('is-on', Boolean(p.seatBelt));
      refs.indLock.classList.toggle('is-on', Boolean(p.doors));
      refs.indEngine.classList.toggle('is-on', Boolean(p.engine));
      refs.indEngine.classList.toggle('is-err', Boolean(p.checkEngine));
    }
  }

  function start() {
    mount();
    pollTelemetryFile();
    if (!rafId) rafId = requestAnimationFrame(frame);
    if (!telTimer) telTimer = setInterval(pollTelemetryFile, 150);
  }

  window.ApexSpeedometer = { sync: () => {}, start };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
