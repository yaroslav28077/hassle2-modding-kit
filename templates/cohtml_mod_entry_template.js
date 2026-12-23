// Clean original starter template for Hassle 2.0 Cohtml / Gameface UI mods.
// Loaded via a custom <script src="./assets/custom-mod.js"></script> appended
// to /index.html inside a high-priority UE5 *_P.pak.

(function () {
  if (window.__customModLoaded) return;
  window.__customModLoaded = true;

  const TELEMETRY_URL = './custom-telemetry.txt';
  const POLL_MS = 100;
  const ROOT_ID = 'custom-mod-hud-root';

  let lastSeq = -1;
  let hudEl = null;

  function ensureRoot() {
    if (hudEl && document.body.contains(hudEl)) return hudEl;
    if (!document.body) return null;
    hudEl = document.getElementById(ROOT_ID);
    if (!hudEl) {
      hudEl = document.createElement('div');
      hudEl.id = ROOT_ID;
      hudEl.style.cssText = [
        'position:fixed',
        'right:24px',
        'bottom:24px',
        'z-index:9000',
        'pointer-events:none',
        'font-family:system-ui,sans-serif',
        'font-variant-numeric:tabular-nums',
        'color:#fff',
        'background:rgba(15,18,24,0.72)',
        'border:1px solid rgba(255,255,255,0.14)',
        'border-radius:10px',
        'padding:8px 12px',
        'font-size:13px',
        'display:none',
      ].join(';');
      document.body.appendChild(hudEl);
    }
    return hudEl;
  }

  function isInterfaceVisible(name) {
    try {
      return Boolean(window.getInterfaceStatus && window.getInterfaceStatus(name));
    } catch (_err) {
      return false;
    }
  }

  // Persist lightweight JSON settings via UE5 LogGameface: -> Lua tailing
  function emitSettingsSave(payload) {
    try {
      console.log('[custom-mod] save ' + JSON.stringify(payload));
    } catch (_err) {
      // ignore serialization issues
    }
  }

  async function pollTelemetry() {
    const el = ensureRoot();
    if (!el) return;

    try {
      const resp = await fetch(TELEMETRY_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!resp.ok) {
        el.style.display = 'none';
        return;
      }
      const line = (await resp.text()).trim();
      const parts = line.split(/\s+/);
      if (parts[0] !== 'tel' || parts.length < 7) {
        el.style.display = 'none';
        return;
      }
      const seq = Number(parts[1]);
      if (Number.isNaN(seq) || seq === lastSeq) return;
      lastSeq = seq;

      const rpm = Number(parts[2]) || 0;
      const maxRpm = Number(parts[3]) || 1;
      const gas = Math.round((Number(parts[4]) || 0) * 100);
      const brk = Math.round((Number(parts[5]) || 0) * 100);
      const dir = parts[6];

      el.style.display = 'block';
      el.textContent =
        'RPM ' + Math.round(rpm) + '/' + Math.round(maxRpm) +
        ' | Gas ' + gas + '% | Brk ' + brk + '%' +
        (dir === 'R' ? ' | R' : '');
    } catch (_err) {
      el.style.display = 'none';
    }
  }

  function start() {
    ensureRoot();
    setInterval(pollTelemetry, POLL_MS);
    window.__customMod = { isInterfaceVisible, emitSettingsSave };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
