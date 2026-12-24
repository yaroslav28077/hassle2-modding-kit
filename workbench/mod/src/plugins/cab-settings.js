/* APEX Plugin — Салон / Вид от 1-го лица (StreetCab UE4SS bridge) */
(function () {
  if (!window.ApexPlugins) return;

  const CAB_KEY = 'apex_cab_v1';
  const DEFAULTS = {
    fov: 85,
    lock: 270,
    grip: 1,
    up: 0,
    fwd: 0,
    tilt: -12,
    mouse: 100,
    back: 1,
    hide: 0,
    glass: 0,
  };
  const GRIPS = [
    { id: 1, label: '9 и 3' },
    { id: 2, label: '10 и 2' },
    { id: 3, label: '8 и 4' },
    { id: 4, label: 'Лев. верх' },
    { id: 5, label: 'Прав. верх' },
    { id: 6, label: 'Лев. низ' },
  ];

  const ICON_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
      `<rect width="96" height="96" rx="22" fill="#0F141D"/>` +
      `<rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="rgba(96,165,250,0.42)" stroke-width="2.5"/>` +
      `<circle cx="48" cy="48" r="26" fill="none" stroke="#F8FAFC" stroke-width="5.5"/>` +
      `<circle cx="48" cy="48" r="6.5" fill="#60A5FA"/>` +
      `<path d="M23 44H42 M54 44H73 M48 54.5V73" stroke="#F8FAFC" stroke-width="5" stroke-linecap="round"/>` +
    `</svg>`;

  let state = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(CAB_KEY) || '{}');
    if (saved && typeof saved === 'object') state = { ...DEFAULTS, ...saved };
  } catch (_e) {}

  function emitCab(extraPairs) {
    const pairs = [
      extraPairs || '',
      `fov=${Math.round(state.fov)}`,
      `lock=${Math.round(state.lock)}`,
      `grip=${Math.round(state.grip)}`,
      `up=${Math.round(state.up)}`,
      `fwd=${Math.round(state.fwd)}`,
      `tilt=${Math.round(state.tilt)}`,
      `mouse=${Math.round(state.mouse)}`,
      `back=${state.back ? 1 : 0}`,
      `hide=${state.hide ? 1 : 0}`,
      `glass=${Math.round(state.glass)}`,
    ].filter(Boolean).join(' ');
    try {
      localStorage.setItem(CAB_KEY, JSON.stringify(state));
      // Exact protocol parsed by StreetCab/Scripts/cab.lua line 831
      console.log('[street] cab ' + pairs);
      console.log('[street] save ' + JSON.stringify({
        cf: Math.round(state.fov),
        cl: Math.round(state.lock),
        cg: Math.round(state.grip),
        cu: Math.round(state.up),
        cw: Math.round(state.fwd),
        ct: Math.round(state.tilt),
        cm: Math.round(state.mouse),
        cb: state.back ? 1 : 0,
        ch: state.hide ? 1 : 0,
        ctg: Math.round(state.glass),
      }));
    } catch (_e) {}
  }

  window.ApexPlugins.register({
    id: 'cab',
    name: 'Салон',
    title: 'Вид от 1-го лица (StreetCab)',
    description: 'Камера, хват руля и тонировка для StreetCab',
    command: '/cab',
    iconSvg: ICON_SVG,
    enabledByDefault: true,

    renderPhoneScreen(container, api) {
      const h = api.h;
      emitCab('see=1');

      const mkGroup = (title) => {
        const g = h('div', 'ap-group');
        g.appendChild(h('div', 'ap-group-title', title));
        const c = h('div', 'ap-card');
        g.appendChild(c);
        container.appendChild(g);
        return c;
      };

      const mkSlider = (card, label, key, min, max, step, unit) => {
        const row = h('div', 'ap-row ap-row-slider');
        const head = h('div', 'ap-slider-head');
        head.appendChild(h('span', 'ap-row-label', label));
        const out = h('output', 'ap-slider-val', `${state[key]}${unit}`);
        head.appendChild(out);
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.className = 'ap-range';
        inp.min = String(min);
        inp.max = String(max);
        inp.step = String(step);
        inp.value = String(state[key]);
        inp.addEventListener('input', () => {
          state[key] = Number(inp.value);
          out.textContent = `${state[key]}${unit}`;
          emitCab();
        });
        row.appendChild(head);
        row.appendChild(inp);
        card.appendChild(row);
        return { inp, out };
      };

      const mkToggle = (card, label, sub, key) => {
        const row = h('label', 'ap-row ap-row-toggle');
        const left = h('div', 'ap-row-text');
        left.appendChild(h('span', 'ap-row-label', label));
        if (sub) left.appendChild(h('span', 'ap-row-sub', sub));
        const sw = h('span', 'ap-switch');
        const inp = document.createElement('input');
        inp.type = 'checkbox';
        inp.checked = Boolean(state[key]);
        inp.addEventListener('change', () => {
          state[key] = inp.checked ? 1 : 0;
          emitCab();
        });
        sw.appendChild(inp);
        sw.appendChild(h('span', 'ap-switch-thumb'));
        row.appendChild(left);
        row.appendChild(sw);
        card.appendChild(row);
        return inp;
      };

      // Status banner
      const status = h('div', 'ap-cab-banner', 'Живой предпросмотр активен · управление в StreetCab');
      container.appendChild(status);

      // Grip selector
      const gripCard = mkGroup('Хват руля');
      const gripRow = h('div', 'ap-row ap-row-stack');
      const gripGrid = h('div', 'ap-grip-grid');
      const renderGrips = () => {
        gripGrid.innerHTML = '';
        GRIPS.forEach((g) => {
          const b = h('button', 'ap-chip-btn' + (state.grip === g.id ? ' is-active' : ''), g.label);
          b.type = 'button';
          b.addEventListener('click', () => {
            state.grip = g.id;
            renderGrips();
            emitCab();
          });
          gripGrid.appendChild(b);
        });
      };
      renderGrips();
      gripRow.appendChild(gripGrid);
      gripCard.appendChild(gripRow);

      // Camera sliders
      const camCard = mkGroup('Камера');
      const controls = {
        fov: mkSlider(camCard, 'Обзор (FOV)', 'fov', 60, 120, 1, '°'),
        lock: mkSlider(camCard, 'Выворот руля', 'lock', 90, 540, 15, '°'),
        up: mkSlider(camCard, 'Высота посадки', 'up', -12, 14, 1, ''),
        fwd: mkSlider(camCard, 'Вылет вперёд', 'fwd', -14, 16, 1, ''),
        tilt: mkSlider(camCard, 'Наклон взгляда', 'tilt', -30, 10, 1, '°'),
      };

      // Comfort & cabin
      const optCard = mkGroup('Салон и управление');
      controls.mouse = mkSlider(optCard, 'Чувствительность мыши', 'mouse', 20, 300, 10, '%');
      controls.glass = mkSlider(optCard, 'Тонировка стёкол', 'glass', 0, 100, 5, '%');
      const tBack = mkToggle(optCard, 'Взгляд назад', 'Поворот камеры при заднем ходе', 'back');
      const tHide = mkToggle(optCard, 'Скрыть руки', 'Показывать только руль', 'hide');

      const resetBtn = h('button', 'ap-reset-btn', 'Сбросить камеру');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => {
        state = { ...DEFAULTS };
        renderGrips();
        controls.fov.inp.value = String(state.fov); controls.fov.out.textContent = `${state.fov}°`;
        controls.lock.inp.value = String(state.lock); controls.lock.out.textContent = `${state.lock}°`;
        controls.up.inp.value = String(state.up); controls.up.out.textContent = `${state.up}`;
        controls.fwd.inp.value = String(state.fwd); controls.fwd.out.textContent = `${state.fwd}`;
        controls.tilt.inp.value = String(state.tilt); controls.tilt.out.textContent = `${state.tilt}°`;
        controls.mouse.inp.value = String(state.mouse); controls.mouse.out.textContent = `${state.mouse}%`;
        controls.glass.inp.value = String(state.glass); controls.glass.out.textContent = `${state.glass}%`;
        tBack.checked = Boolean(state.back);
        tHide.checked = Boolean(state.hide);
        emitCab();
      });
      container.appendChild(resetBtn);

      return () => {
        emitCab('see=0');
      };
    },
  });
})();
