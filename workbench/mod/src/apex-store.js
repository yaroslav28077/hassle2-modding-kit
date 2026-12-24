/* APEX v2 — Central settings store & CSS token manager */
(function () {
  if (window.ApexStore) return;

  const STORAGE_KEY = 'apex_settings_v2';

  const ACCENTS = {
    ice: { name: 'Холодный лёд', hex: '#60A5FA', rgb: '96, 165, 250' },
    cyan: { name: 'Неон циан', hex: '#22D3EE', rgb: '34, 211, 238' },
    mint: { name: 'Мята', hex: '#34D399', rgb: '52, 211, 153' },
    rose: { name: 'Розовый', hex: '#FB7185', rgb: '251, 113, 133' },
    amber: { name: 'Янтарь', hex: '#F59E0B', rgb: '245, 158, 11' },
  };

  const DEFAULT_PLUGINS = {
    loginScreen: true,
    cab: true,
    market: true,
    dragy: true,
    resale: true,
    radio: true,
    authMusic: true,
    worldMenu: true,
    map3d: true,
  };

  const DEFAULTS = {
    enabled: true,
    accent: 'ice',
    scrim: 'medium', // none | medium | strong
    wallpaper: 'stock', // stock | w1..w8
    mapMode: '3d', // 2d | 3d | night
    hudEnabled: true,
    hudScale: 100,
    clockMode: 'hm', // off | hm | hms
    showMeta: true,
    showHunger: true,
    speedoEnabled: true,
    speedoScale: 100,
    showPedals: true,
    showIndicators: true,
    speedUnit: 'kmh', // kmh | mph
    crosshairEnabled: false,
    crosshairShape: 'cross_dot', // dot | cross | cross_dot | ring
    crosshairSize: 7,
    crosshairThickness: 2,
    crosshairGap: 4,
    crosshairOutline: true,
    crosshairColor: '#F8FAFC',
    chatEnabled: true,
    chatSize: 14,
    chatBackdrop: 'light', // none | light | dark
    chatHideTime: false,
    plugins: { ...DEFAULT_PLUGINS },
  };

  let state = { ...DEFAULTS, plugins: { ...DEFAULT_PLUGINS } };
  let compareStock = false;
  const listeners = new Set();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          state = {
            ...DEFAULTS,
            ...parsed,
            plugins: { ...DEFAULT_PLUGINS, ...(parsed.plugins || {}) },
          };
          if (!ACCENTS[state.accent]) state.accent = DEFAULTS.accent;
        }
      }
    } catch (_e) {}
  }

  function persist() {
    try {
      const json = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, json);
      // One-way bridge to UE4SS StreetSave log tailer when running inside Hassle 2.0
      console.log('[apex] save ' + json);
    } catch (_e) {}
  }

  function applyBodyClassesAndVars() {
    const body = document.body;
    const root = document.documentElement;
    if (!body || !root) return;

    const accent = ACCENTS[state.accent] || ACCENTS.ice;
    root.style.setProperty('--apex-accent', accent.hex);
    root.style.setProperty('--apex-accent-rgb', accent.rgb);
    root.style.setProperty('--apex-hud-scale', (Number(state.hudScale || 100) / 100).toFixed(3));
    root.style.setProperty('--apex-speedo-scale', (Number(state.speedoScale || 100) / 100).toFixed(3));
    root.style.setProperty('--apex-chat-size', `${Math.max(11, Math.min(22, Number(state.chatSize || 14)))}px`);

    body.classList.toggle('apex-active', Boolean(state.enabled));
    body.classList.toggle('apex-compare', Boolean(compareStock));
    body.classList.toggle('apex-hud-on', Boolean(state.enabled && state.hudEnabled && !compareStock));
    body.classList.toggle('apex-speedo-on', Boolean(state.enabled && state.speedoEnabled && !compareStock));
    body.classList.toggle('apex-chat-on', Boolean(state.enabled && state.chatEnabled && !compareStock));
    body.classList.toggle('apex-chat-notime', Boolean(state.chatHideTime));

    for (const bg of ['none', 'light', 'dark']) {
      body.classList.toggle(`apex-chat-bg-${bg}`, state.chatBackdrop === bg);
    }
    for (const sc of ['none', 'medium', 'strong']) {
      body.classList.toggle(`apex-scrim-${sc}`, state.scrim === sc);
    }
  }

  function notify() {
    applyBodyClassesAndVars();
    for (const fn of Array.from(listeners)) {
      try { fn(state, compareStock); } catch (_e) {}
    }
  }

  // Phone is intentionally excluded so live HUD + Speedometer remain visible while editing settings!
  function isAnyModalOpen() {
    const modals = ['PauseMenu', 'MainMenu', 'Authorization', 'InventoryNew', 'FastMap', 'CustomMap', 'Map', 'Menu'];
    for (const name of modals) {
      try {
        if (typeof window.getInterfaceStatus === 'function' && window.getInterfaceStatus(name)) {
          return true;
        }
      } catch (_e) {}
    }
    try {
      const mc = typeof window.component === 'function' && window.component('Menu');
      if (mc && mc.show && mc.open && mc.open.status) return true;
    } catch (_e) {}
    return false;
  }

  load();
  applyBodyClassesAndVars();

  window.ApexStore = {
    ACCENTS,
    DEFAULTS,
    get() { return state; },
    isComparing() { return compareStock; },
    isAnyModalOpen,
    update(patch) {
      if (!patch || typeof patch !== 'object') return;
      const nextPlugins = patch.plugins
        ? { ...DEFAULT_PLUGINS, ...(state.plugins || {}), ...patch.plugins }
        : { ...DEFAULT_PLUGINS, ...(state.plugins || {}) };
      state = { ...state, ...patch, plugins: nextPlugins };
      if (!ACCENTS[state.accent]) state.accent = DEFAULTS.accent;
      persist();
      notify();
    },
    reset() {
      state = { ...DEFAULTS, plugins: { ...DEFAULT_PLUGINS } };
      compareStock = false;
      persist();
      notify();
    },
    setCompare(flag) {
      compareStock = Boolean(flag);
      notify();
    },
    toggleCompare() {
      compareStock = !compareStock;
      notify();
      return compareStock;
    },
    apply: applyBodyClassesAndVars,
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
})();
