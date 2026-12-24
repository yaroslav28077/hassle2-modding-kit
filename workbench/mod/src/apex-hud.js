/* APEX v2 — Airy Floating Top-Right Minimal HUD */
(function () {
  if (window.ApexHud) return;

  const store = window.ApexStore;
  if (!store) return;

  let el = null;
  let refs = {};
  let timer = null;

  function formatMoney(num) {
    const n = Math.floor(Math.max(0, Number(num) || 0));
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function formatClock(mode, stockTimeStr) {
    if (mode === 'off') return '';
    const d = new Date();
    const pad = (v) => String(v).padStart(2, '0');
    if (mode === 'hms') {
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
    if (stockTimeStr && /^\d{1,2}:\d{2}$/.test(String(stockTimeStr).trim())) {
      return String(stockTimeStr).trim();
    }
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function mount() {
    if (el && document.body && document.body.contains(el)) return;
    if (!document.body) return;

    el = document.createElement('section');
    el.id = 'apex-hud';
    el.setAttribute('aria-label', 'APEX HUD');
    el.innerHTML = `
      <div class="ax-hud-meta">
        <span class="ax-meta-pill" data-r="fpsWrap"><b data-r="fps">144</b> FPS <span class="ax-meta-sep">·</span> <b data-r="ping">28</b> мс</span>
        <span class="ax-meta-item">Онлайн <b data-r="online">0</b></span>
        <span class="ax-meta-item">ID <b data-r="id">0</b></span>
        <span class="ax-meta-clock" data-r="clock">18:35</span>
      </div>

      <div class="ax-hud-brand">
        <span class="ax-pill ax-pill-bonus" data-r="bonus" hidden>x2</span>
        <span class="ax-pill ax-pill-srv" data-r="server">16</span>
        <span class="ax-wordmark">
          <svg class="ax-mark-svg" viewBox="0 0 24 20" aria-hidden="true">
            <path d="M12 1.5L22.5 18.5H17.6L12 9.4L6.4 18.5H1.5L12 1.5Z" fill="currentColor"/>
            <path d="M8.4 18.5L12 12.6L15.6 18.5H8.4Z" fill="var(--apex-accent)"/>
          </svg>
          APEX
        </span>
      </div>

      <div class="ax-hud-money">
        <span class="ax-money-val" data-r="money">0</span>
        <span class="ax-money-cur">₽</span>
      </div>

      <div class="ax-hud-vitals">
        <div class="ax-vital ax-vital-hp" data-r="hpRow">
          <svg class="ax-vital-ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 20.4s-7.2-4.6-9.1-9C1.5 8 3.6 4.8 7 4.8c1.9 0 3.5 1 5 2.7 1.5-1.7 3.1-2.7 5-2.7 3.4 0 5.5 3.2 4.1 6.6-1.9 4.4-9.1 9-9.1 9z" fill="currentColor"/>
          </svg>
          <div class="ax-vital-track"><div class="ax-vital-fill" data-r="hpBar"></div></div>
          <span class="ax-vital-num" data-r="hpNum">100</span>
        </div>

        <div class="ax-vital ax-vital-ar" data-r="arRow">
          <svg class="ax-vital-ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2.8l7.5 3.2v5.8c0 4.6-3.2 8.2-7.5 9.6-4.3-1.4-7.5-5-7.5-9.6V6L12 2.8z" fill="currentColor"/>
          </svg>
          <div class="ax-vital-track"><div class="ax-vital-fill" data-r="arBar"></div></div>
          <span class="ax-vital-num" data-r="arNum">0</span>
        </div>

        <div class="ax-vital ax-vital-fd" data-r="fdRow">
          <svg class="ax-vital-ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7.5 3v7.2a2.5 2.5 0 0 1-1.7 2.4V21h-1.6v-8.4A2.5 2.5 0 0 1 2.5 10.2V3h1.4v6h1V3h1.2v6h1V3h.4zM16.5 3c2.5 0 4.2 2.6 4.2 6.2 0 2.5-.9 4.3-2.5 4.8V21h-1.8v-7c-1.5-.5-2.4-2.3-2.4-4.8C14 5.6 14.9 3 16.5 3z" fill="currentColor"/>
          </svg>
          <div class="ax-vital-track"><div class="ax-vital-fill" data-r="fdBar"></div></div>
          <span class="ax-vital-num" data-r="fdNum">100</span>
        </div>
      </div>
    `;

    document.body.appendChild(el);
    refs = {};
    el.querySelectorAll('[data-r]').forEach((node) => {
      refs[node.getAttribute('data-r')] = node;
    });
  }

  function sync() {
    mount();
    if (!el) return;

    const cfg = store.get();
    const shouldShow = cfg.enabled && cfg.hudEnabled && !store.isComparing();
    const hud = typeof window.getInterface === 'function' ? window.getInterface('Hud') : null;
    const hiddenByGame = !hud || !hud.info || !hud.info.show || Boolean(hud.hudIsHidden) || store.isAnyModalOpen();

    if (!shouldShow || hiddenByGame) {
      el.hidden = true;
      return;
    }

    el.hidden = false;
    const info = hud.info;
    const hp = Math.max(0, Math.min(100, Math.round(Number(info.health) || 0)));
    const ar = Math.max(0, Math.min(100, Math.round(Number(info.armour) || 0)));
    const fd = Math.max(0, Math.min(100, Math.round(Number(info.hunger) || 0)));

    refs.online.textContent = String(info.online ?? 0);
    refs.id.textContent = String(info.id ?? 0);

    const clockText = formatClock(cfg.clockMode, hud.time && hud.time.string);
    refs.clock.textContent = clockText;
    refs.clock.hidden = cfg.clockMode === 'off';

    const showMeta = Boolean(cfg.showMeta);
    refs.fpsWrap.hidden = !showMeta;
    if (showMeta && hud.meta) {
      refs.fps.textContent = String(Math.round(Number(hud.meta.fps) || 0));
      refs.ping.textContent = String(Math.round(Number(hud.meta.ping) || 0));
    }

    const srv = Number(hud.server);
    refs.server.textContent = srv > 0 ? String(srv) : '--';

    const bonus = Number(hud.bonus) || 1;
    refs.bonus.hidden = bonus <= 1;
    if (bonus > 1) refs.bonus.textContent = `x${bonus}`;

    refs.money.textContent = formatMoney(info.money);

    refs.hpBar.style.width = `${hp}%`;
    refs.hpNum.textContent = String(hp);
    refs.hpRow.classList.toggle('is-crit', hp <= 25);

    refs.arBar.style.width = `${ar}%`;
    refs.arNum.textContent = String(ar);
    refs.arRow.classList.toggle('is-empty', ar <= 0);

    refs.fdRow.hidden = !cfg.showHunger;
    refs.fdBar.style.width = `${fd}%`;
    refs.fdNum.textContent = String(fd);
    refs.fdRow.classList.toggle('is-crit', fd <= 20);
  }

  function start() {
    mount();
    sync();
    store.subscribe(sync);
    if (!timer) timer = setInterval(sync, 120);
  }

  window.ApexHud = { sync, start };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
