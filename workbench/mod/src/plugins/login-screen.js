/* APEX Plugin — Login & Registration Screen (crossfading street/login/ locations + obsidian glass) */
(function () {
  if (!window.ApexPlugins) return;

  const PREF_KEY = 'apex_login_bg_v1';
  const FALLBACK_SETS = {
    bg0: ['bg0_0.jpg', 'bg0_1.jpg', 'bg0_2.jpg', 'bg0_3.jpg', 'bg0_4.jpg', 'bg0_5.jpg', 'bg0_6.jpg'],
    bg10: ['bg10_0.jpg', 'bg10_1.jpg', 'bg10_2.jpg', 'bg10_3.jpg', 'bg10_4.jpg', 'bg10_5.jpg', 'bg10_6.jpg'],
  };

  const SVG_PREV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor"/><rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor"/></svg>';
  const SVG_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5L8 5.5z" fill="currentColor"/></svg>';

  let loginSets = { ...FALLBACK_SETS };
  let setKeys = Object.keys(loginSets);
  let setIdx = 0;
  let frameIdx = 0;
  let playing = true;
  let active = false;
  let bgEl = null;
  let layerA = null;
  let layerB = null;
  let showA = true;
  let ctrlEl = null;
  let slideTimer = null;

  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    if (Number.isFinite(Number(saved.setIdx))) setIdx = Math.max(0, Number(saved.setIdx));
    if (typeof saved.playing === 'boolean') playing = saved.playing;
  } catch (_e) {}

  function persist() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ setIdx, playing }));
    } catch (_e) {}
  }

  function loadIndex() {
    fetch('./assets/prop-index.json', { cache: 'force-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.logins && Object.keys(data.logins).length) {
          loginSets = data.logins;
          setKeys = Object.keys(loginSets);
          if (setIdx >= setKeys.length) setIdx = 0;
          if (active) {
            renderFrame();
            updateCtrl();
          }
        }
      })
      .catch(() => {});
  }

  function isAuthOpen() {
    try {
      if (typeof window.getInterfaceStatus === 'function' && window.getInterfaceStatus('Authorization')) return true;
    } catch (_e) {}
    return Boolean(document.querySelector('.authorization'));
  }

  function mount() {
    if (!document.body) return;
    if (!bgEl || !document.body.contains(bgEl)) {
      bgEl = document.createElement('div');
      bgEl.id = 'apex-login-bg';
      bgEl.setAttribute('aria-hidden', 'true');
      layerA = document.createElement('div');
      layerA.className = 'ax-login-layer is-on';
      layerB = document.createElement('div');
      layerB.className = 'ax-login-layer';
      const veil = document.createElement('div');
      veil.className = 'ax-login-veil';
      bgEl.appendChild(layerA);
      bgEl.appendChild(layerB);
      bgEl.appendChild(veil);
      document.body.insertBefore(bgEl, document.body.firstChild);
    }
    if (!ctrlEl || !document.body.contains(ctrlEl)) {
      ctrlEl = document.createElement('div');
      ctrlEl.id = 'apex-login-ctrl';
      ctrlEl.setAttribute('aria-label', 'Фон экрана входа');
      ctrlEl.innerHTML = `
        <button type="button" class="ax-lc-btn" data-lc="prev" title="Предыдущая локация" aria-label="Предыдущая локация">${SVG_PREV}</button>
        <span class="ax-lc-label" data-lc="label">Локация 1 / 1</span>
        <button type="button" class="ax-lc-btn" data-lc="next" title="Следующая локация" aria-label="Следующая локация">${SVG_NEXT}</button>
        <button type="button" class="ax-lc-btn" data-lc="toggle" title="Пауза / Слайдшоу" aria-label="Пауза / Слайдшоу">${playing ? SVG_PAUSE : SVG_PLAY}</button>
      `;
      document.body.appendChild(ctrlEl);

      ctrlEl.querySelector('[data-lc="prev"]').addEventListener('click', () => {
        setIdx = (setIdx - 1 + setKeys.length) % setKeys.length;
        frameIdx = 0;
        persist();
        renderFrame();
        updateCtrl();
      });
      ctrlEl.querySelector('[data-lc="next"]').addEventListener('click', () => {
        setIdx = (setIdx + 1) % setKeys.length;
        frameIdx = 0;
        persist();
        renderFrame();
        updateCtrl();
      });
      ctrlEl.querySelector('[data-lc="toggle"]').addEventListener('click', () => {
        playing = !playing;
        persist();
        updateCtrl();
      });
    }
  }

  function renderFrame() {
    if (!bgEl || !setKeys.length) return;
    const key = setKeys[setIdx % setKeys.length];
    const frames = loginSets[key] || [];
    if (!frames.length) return;
    const fname = frames[frameIdx % frames.length];
    const url = `./street/login/${fname}`;

    const incoming = showA ? layerB : layerA;
    const outgoing = showA ? layerA : layerB;
    const img = new Image();
    img.onload = () => {
      incoming.style.backgroundImage = `url('${url}')`;
      incoming.classList.add('is-on');
      outgoing.classList.remove('is-on');
      showA = !showA;
    };
    img.src = url;
  }

  function updateCtrl() {
    if (!ctrlEl) return;
    const lbl = ctrlEl.querySelector('[data-lc="label"]');
    const tgl = ctrlEl.querySelector('[data-lc="toggle"]');
    if (lbl) lbl.textContent = `Локация ${(setIdx % setKeys.length) + 1} / ${setKeys.length}`;
    if (tgl) tgl.innerHTML = playing ? SVG_PAUSE : SVG_PLAY;
  }

  function show() {
    if (active) return;
    active = true;
    document.body.classList.add('apex-auth-active');
    mount();
    if (bgEl) bgEl.hidden = false;
    if (ctrlEl) ctrlEl.hidden = false;
    renderFrame();
    updateCtrl();
    if (!slideTimer) {
      slideTimer = setInterval(() => {
        if (!active || !playing) return;
        const key = setKeys[setIdx % setKeys.length];
        const frames = loginSets[key] || [];
        if (frames.length > 1) {
          frameIdx = (frameIdx + 1) % frames.length;
          renderFrame();
        }
      }, 7000);
    }
  }

  function hide() {
    if (!active) return;
    active = false;
    document.body.classList.remove('apex-auth-active');
    if (bgEl) bgEl.hidden = true;
    if (ctrlEl) ctrlEl.hidden = true;
    if (slideTimer) {
      clearInterval(slideTimer);
      slideTimer = null;
    }
  }

  function tick(api) {
    const enabled = api.isEnabled('loginScreen') && api.store.get().enabled;
    if (enabled && isAuthOpen()) show();
    else hide();
  }

  window.ApexPlugins.register({
    id: 'loginScreen',
    name: 'Экран входа',
    title: 'Экран входа и регистрации',
    description: 'Живые фоны street/login/ и стиль авторизации',
    enabledByDefault: true,

    onInit(api) {
      loadIndex();
      setInterval(() => tick(api), 300);
    },
    onToggle(enabled) {
      if (!enabled) hide();
    },
  });
})();
