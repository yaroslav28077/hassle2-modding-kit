/* APEX Plugin — Нижнее меню /world (погода, время суток, визуальный пресет) */
(function () {
  if (!window.ApexPlugins) return;

  const WORLD_KEY = 'apex_world_v1';
  const WEATHERS = [
    { id: 'clear', label: 'Ясно' },
    { id: 'cloudy', label: 'Облачно' },
    { id: 'rain', label: 'Дождь' },
    { id: 'storm', label: 'Гроза' },
    { id: 'fog', label: 'Туман' },
    { id: 'snow', label: 'Снег' },
  ];
  const FILTERS = [
    { id: 'stock', label: 'Сток', css: '' },
    { id: 'warm', label: 'Тёплый', css: 'sepia(0.14) saturate(1.12)' },
    { id: 'cinema', label: 'Кино', css: 'contrast(1.08) saturate(0.92)' },
    { id: 'crisp', label: 'Чёткий', css: 'contrast(1.1) brightness(1.03)' },
  ];

  let state = { hour: 21, weather: 'clear', filter: 'stock' };
  let barEl = null;
  let open = false;
  let filterStyleEl = null;

  try {
    const saved = JSON.parse(localStorage.getItem(WORLD_KEY) || '{}');
    if (Number.isFinite(Number(saved.hour))) state.hour = Math.max(0, Math.min(23, Number(saved.hour)));
    if (saved.weather) state.weather = saved.weather;
    if (saved.filter) state.filter = saved.filter;
  } catch (_e) {}

  function persistAndNotify() {
    try {
      localStorage.setItem(WORLD_KEY, JSON.stringify(state));
      // Bridge to UE4SS StreetSave/world handler when running inside Hassle 2.0
      console.log('[apex] world ' + JSON.stringify(state));
    } catch (_e) {}

    // Live preview inside Studio shell backdrop
    const bgMode = state.hour >= 6 && state.hour < 19 ? 'day' : 'night';
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'wb:world-preview', payload: { ...state, bgMode } }, '*');
      }
    } catch (_e) {}

    if (!filterStyleEl) {
      filterStyleEl = document.createElement('style');
      filterStyleEl.id = 'apex-world-filter';
      (document.head || document.documentElement).appendChild(filterStyleEl);
    }
    const fDef = FILTERS.find((f) => f.id === state.filter) || FILTERS[0];
    document.body.dataset.apexFilter = fDef.id;
    filterStyleEl.textContent = fDef.css
      ? `html { filter: ${fDef.css}; }`
      : '';
  }

  function fmtHour(h) {
    return `${String(Math.round(h)).padStart(2, '0')}:00`;
  }

  function mountBar() {
    if (barEl && document.body && document.body.contains(barEl)) return barEl;
    if (!document.body) return null;

    barEl = document.createElement('section');
    barEl.id = 'apex-world-bar';
    barEl.setAttribute('aria-label', 'Погода и время');
    barEl.hidden = !open;
    barEl.innerHTML = `
      <div class="ax-wb-group">
        <span class="ax-wb-lbl">Время</span>
        <input type="range" class="ax-wb-range" data-wb="hour" min="0" max="23" step="1" value="${state.hour}" aria-label="Время суток">
        <output class="ax-wb-val" data-wb="hourVal">${fmtHour(state.hour)}</output>
        <div class="ax-wb-chips">
          <button type="button" class="ax-wb-chip" data-preset-hour="2">Ночь</button>
          <button type="button" class="ax-wb-chip" data-preset-hour="19">Закат</button>
          <button type="button" class="ax-wb-chip" data-preset-hour="13">День</button>
        </div>
      </div>

      <span class="ax-wb-sep"></span>

      <div class="ax-wb-group">
        <span class="ax-wb-lbl">Погода</span>
        <div class="ax-wb-chips" data-wb="weatherRow">
          ${WEATHERS.map((w) => `<button type="button" class="ax-wb-chip${state.weather === w.id ? ' is-active' : ''}" data-weather="${w.id}">${w.label}</button>`).join('')}
        </div>
      </div>

      <span class="ax-wb-sep"></span>

      <div class="ax-wb-group">
        <span class="ax-wb-lbl">Фильтр</span>
        <div class="ax-wb-chips" data-wb="filterRow">
          ${FILTERS.map((f) => `<button type="button" class="ax-wb-chip${state.filter === f.id ? ' is-active' : ''}" data-filter="${f.id}">${f.label}</button>`).join('')}
        </div>
      </div>

      <button type="button" class="ax-wb-close" data-wb="close" title="Закрыть (F6 / Esc)" aria-label="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
    `;

    document.body.appendChild(barEl);

    const hourInp = barEl.querySelector('[data-wb="hour"]');
    const hourVal = barEl.querySelector('[data-wb="hourVal"]');

    const setHour = (val) => {
      state.hour = Math.max(0, Math.min(23, Number(val) || 0));
      hourInp.value = String(state.hour);
      hourVal.textContent = fmtHour(state.hour);
      persistAndNotify();
    };

    hourInp.addEventListener('input', () => setHour(hourInp.value));
    barEl.querySelectorAll('[data-preset-hour]').forEach((b) => {
      b.addEventListener('click', () => setHour(b.getAttribute('data-preset-hour')));
    });

    barEl.querySelectorAll('[data-weather]').forEach((b) => {
      b.addEventListener('click', () => {
        state.weather = b.getAttribute('data-weather');
        barEl.querySelectorAll('[data-weather]').forEach((x) => x.classList.toggle('is-active', x === b));
        persistAndNotify();
      });
    });

    barEl.querySelectorAll('[data-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        state.filter = b.getAttribute('data-filter');
        barEl.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('is-active', x === b));
        persistAndNotify();
      });
    });

    barEl.querySelector('[data-wb="close"]').addEventListener('click', () => setOpen(false));
    return barEl;
  }

  function setOpen(flag) {
    open = Boolean(flag);
    const el = mountBar();
    if (el) el.hidden = !open;
  }

  function toggle() {
    setOpen(!open);
  }

  window.ApexWorldMenu = { open: () => setOpen(true), close: () => setOpen(false), toggle };

  window.ApexPlugins.register({
    id: 'worldMenu',
    name: 'Погода и время',
    title: 'Меню /world',
    description: 'Нижняя панель погоды, времени и фильтров (F6)',
    commands: ['/world', '/weather', '/time'],
    enabledByDefault: true,

    onOpen() {
      setOpen(true);
    },
    onToggle(enabled) {
      if (!enabled) setOpen(false);
    },
    onInit() {
      window.addEventListener('keydown', (e) => {
        if (e.key === 'F6') {
          e.preventDefault();
          if (window.ApexPlugins.isEnabled('worldMenu')) toggle();
        } else if (e.key === 'Escape' && open) {
          setOpen(false);
        }
      });
    },
  });
})();
