/* APEX v2 — Native Smartphone Settings App (inside .phone__screen) */
(function () {
  if (window.ApexPhoneApp) return;

  const store = window.ApexStore;
  if (!store) return;

  const RAW_ICON_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
      `<rect width="96" height="96" rx="22" fill="#0F141C"/>` +
      `<rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>` +
      `<path d="M48 18L76 72H60.5L48 46.5L35.5 72H20L48 18Z" fill="#F8FAFC"/>` +
      `<path d="M38.5 72L48 53.5L57.5 72H38.5Z" fill="#60A5FA"/>` +
    `</svg>`;

  const TABS = [
    { id: 'design', label: 'Дизайн' },
    { id: 'hud', label: 'Худ' },
    { id: 'speedo', label: 'Приборка' },
    { id: 'plugins', label: 'Плагины' },
  ];

  const CROSSHAIR_COLORS = ['#F8FAFC', '#60A5FA', '#22D3EE', '#34D399', '#F59E0B', '#FB7185'];
  const WALLPAPERS = ['stock', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'];

  let screenEl = null;
  let activeTab = 'design';
  let isOpen = false;

  function h(tag, cls, html) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html != null) node.innerHTML = html;
    return node;
  }

  function makeGroup(title, children) {
    const grp = h('div', 'ap-group');
    if (title) grp.appendChild(h('div', 'ap-group-title', title));
    const card = h('div', 'ap-card');
    children.filter(Boolean).forEach((c) => card.appendChild(c));
    grp.appendChild(card);
    return grp;
  }

  function makeToggleRow(label, sub, checked, onChange) {
    const row = h('label', 'ap-row ap-row-toggle');
    const left = h('div', 'ap-row-text');
    left.appendChild(h('span', 'ap-row-label', label));
    if (sub) left.appendChild(h('span', 'ap-row-sub', sub));
    const sw = h('span', 'ap-switch');
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = Boolean(checked);
    inp.addEventListener('change', () => onChange(inp.checked));
    sw.appendChild(inp);
    sw.appendChild(h('span', 'ap-switch-thumb'));
    row.appendChild(left);
    row.appendChild(sw);
    return row;
  }

  function makeSliderRow(label, value, min, max, step, unit, onChange) {
    const row = h('div', 'ap-row ap-row-slider');
    const head = h('div', 'ap-slider-head');
    head.appendChild(h('span', 'ap-row-label', label));
    const out = h('output', 'ap-slider-val', `${value}${unit}`);
    head.appendChild(out);
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.className = 'ap-range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(value);
    inp.addEventListener('input', () => {
      const v = Number(inp.value);
      out.textContent = `${v}${unit}`;
      onChange(v);
    });
    row.appendChild(head);
    row.appendChild(inp);
    return row;
  }

  function makeSegmentedRow(label, options, current, onChange) {
    const row = h('div', 'ap-row ap-row-seg');
    if (label) row.appendChild(h('span', 'ap-row-label', label));
    const seg = h('div', 'ap-seg');
    options.forEach((opt) => {
      const btn = h('button', 'ap-seg-btn' + (opt.value === current ? ' is-active' : ''), opt.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        seg.querySelectorAll('.ap-seg-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
        onChange(opt.value);
      });
      seg.appendChild(btn);
    });
    row.appendChild(seg);
    return row;
  }

  function makeAccentRow(cfg) {
    const row = h('div', 'ap-row ap-row-stack');
    const head = h('div', 'ap-slider-head');
    head.appendChild(h('span', 'ap-row-label', 'Акцент'));
    const nameOut = h('span', 'ap-accent-name', (store.ACCENTS[cfg.accent] && store.ACCENTS[cfg.accent].name) || '');
    head.appendChild(nameOut);
    row.appendChild(head);

    const swatchRow = h('div', 'ap-swatches');
    Object.entries(store.ACCENTS).forEach(([id, meta]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ap-swatch' + (cfg.accent === id ? ' is-active' : '');
      btn.title = meta.name;
      btn.setAttribute('aria-label', meta.name);
      btn.style.setProperty('--sw-color', meta.hex);
      btn.addEventListener('click', () => {
        store.update({ accent: id });
        nameOut.textContent = meta.name;
        swatchRow.querySelectorAll('.ap-swatch').forEach((b) => b.classList.toggle('is-active', b === btn));
      });
      swatchRow.appendChild(btn);
    });
    row.appendChild(swatchRow);
    return row;
  }

  function makeWallpaperRow(cfg) {
    const row = h('div', 'ap-row ap-row-stack');
    row.appendChild(h('span', 'ap-row-label', 'Обои телефона'));
    const grid = h('div', 'ap-wall-grid');
    WALLPAPERS.forEach((id) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ap-wall-item' + ((cfg.wallpaper || 'stock') === id ? ' is-active' : '');
      btn.setAttribute('aria-label', id === 'stock' ? 'Стоковые обои' : `Обои ${id}`);
      if (id === 'stock') {
        btn.textContent = 'Сток';
      } else {
        btn.style.backgroundImage = `url('./street/wall/${id}.jpg')`;
      }
      btn.addEventListener('click', () => {
        store.update({ wallpaper: id });
        grid.querySelectorAll('.ap-wall-item').forEach((b) => b.classList.toggle('is-active', b === btn));
      });
      grid.appendChild(btn);
    });
    row.appendChild(grid);
    return row;
  }

  function renderBody(bodyEl) {
    bodyEl.innerHTML = '';
    const cfg = store.get();

    if (activeTab === 'design') {
      bodyEl.appendChild(makeGroup('Тема', [
        makeToggleRow('Сборка APEX', 'Заменяет стандартный HUD и приборку', cfg.enabled, (v) => store.update({ enabled: v })),
        makeAccentRow(cfg),
      ]));
      bodyEl.appendChild(makeGroup('Экран', [
        makeWallpaperRow(cfg),
        makeSegmentedRow('Тень на светлом фоне', [
          { value: 'none', label: 'Нет' },
          { value: 'medium', label: 'Норма' },
          { value: 'strong', label: 'Сильная' },
        ], cfg.scrim, (v) => store.update({ scrim: v })),
      ]));
      bodyEl.appendChild(makeGroup('Команды', [
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">Настройки</span><span class="ap-mono">/apex</span>'),
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">Погода и время</span><span class="ap-mono">/world · F6</span>'),
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">Сравнить со стоком</span><span class="ap-mono">F9</span>'),
      ]));
    } else if (activeTab === 'hud') {
      bodyEl.appendChild(makeGroup('Верхний блок', [
        makeToggleRow('Новый HUD', 'Деньги, сервер, виталы', cfg.hudEnabled, (v) => store.update({ hudEnabled: v })),
        makeSliderRow('Масштаб', cfg.hudScale, 75, 130, 5, '%', (v) => store.update({ hudScale: v })),
        makeToggleRow('FPS и пинг', 'Показывать пилюлю сверху', cfg.showMeta, (v) => store.update({ showMeta: v })),
        makeToggleRow('Шкала голода', 'Третья полоса под бронёй', cfg.showHunger, (v) => store.update({ showHunger: v })),
        makeSegmentedRow('Часы', [
          { value: 'off', label: 'Выкл' },
          { value: 'hm', label: 'ЧЧ:ММ' },
          { value: 'hms', label: 'ЧЧ:ММ:СС' },
        ], cfg.clockMode, (v) => store.update({ clockMode: v })),
      ]));

      bodyEl.appendChild(makeGroup('Чат', [
        makeToggleRow('Стиль APEX', 'Шрифт Onest и тени', cfg.chatEnabled, (v) => store.update({ chatEnabled: v })),
        makeSliderRow('Размер шрифта', cfg.chatSize, 11, 20, 1, ' px', (v) => store.update({ chatSize: v })),
        makeSegmentedRow('Подложка', [
          { value: 'none', label: 'Нет' },
          { value: 'light', label: 'Лёгкая' },
          { value: 'dark', label: 'Тёмная' },
        ], cfg.chatBackdrop, (v) => store.update({ chatBackdrop: v })),
        makeToggleRow('Скрыть время', 'Прячет метки [ЧЧ:ММ:СС]', cfg.chatHideTime, (v) => store.update({ chatHideTime: v })),
      ]));

      const chColorRow = h('div', 'ap-row ap-row-stack');
      chColorRow.appendChild(h('span', 'ap-row-label', 'Цвет прицела'));
      const dots = h('div', 'ap-color-dots');
      CROSSHAIR_COLORS.forEach((hex) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ap-color-dot' + (cfg.crosshairColor === hex ? ' is-active' : '');
        b.style.background = hex;
        b.setAttribute('aria-label', hex);
        b.addEventListener('click', () => {
          store.update({ crosshairColor: hex });
          dots.querySelectorAll('.ap-color-dot').forEach((d) => d.classList.toggle('is-active', d === b));
        });
        dots.appendChild(b);
      });
      chColorRow.appendChild(dots);

      bodyEl.appendChild(makeGroup('Прицел', [
        makeToggleRow('Свой прицел', 'SVG по центру экрана', cfg.crosshairEnabled, (v) => store.update({ crosshairEnabled: v })),
        makeSegmentedRow('Форма', [
          { value: 'dot', label: 'Точка' },
          { value: 'cross', label: 'Крест' },
          { value: 'cross_dot', label: 'К+Т' },
          { value: 'ring', label: 'Круг' },
        ], cfg.crosshairShape, (v) => store.update({ crosshairShape: v })),
        makeSliderRow('Размер', cfg.crosshairSize, 2, 22, 1, ' px', (v) => store.update({ crosshairSize: v })),
        chColorRow,
      ]));
    } else if (activeTab === 'speedo') {
      bodyEl.appendChild(makeGroup('Приборная панель', [
        makeToggleRow('Fluid Blade', '60 FPS дуга тахометра', cfg.speedoEnabled, (v) => store.update({ speedoEnabled: v })),
        makeSliderRow('Масштаб', cfg.speedoScale, 75, 130, 5, '%', (v) => store.update({ speedoScale: v })),
        makeSegmentedRow('Единицы скорости', [
          { value: 'kmh', label: 'км/ч' },
          { value: 'mph', label: 'mph' },
        ], cfg.speedUnit, (v) => store.update({ speedUnit: v })),
      ]));
      bodyEl.appendChild(makeGroup('Индикация', [
        makeToggleRow('Педали газа / тормоза', 'Тонкие полосы под пробегом', cfg.showPedals, (v) => store.update({ showPedals: v })),
        makeToggleRow('Значки статуса', 'Повороты, фары, ремень, замок', cfg.showIndicators, (v) => store.update({ showIndicators: v })),
      ]));
    } else if (activeTab === 'plugins') {
      const api = window.ApexPlugins;
      const list = api ? api.list() : [];
      if (list.length) {
        bodyEl.appendChild(makeGroup('Модули сборки', list.map((p) =>
          makeToggleRow(
            p.name,
            p.description || p.command || '',
            api.isEnabled(p.id),
            (v) => api.setEnabled(p.id, v)
          )
        )));
      }

      const openWorldBtn = h('button', 'ap-primary-btn', 'Открыть погоду /world');
      openWorldBtn.type = 'button';
      openWorldBtn.addEventListener('click', () => {
        if (window.ApexWorldMenu) window.ApexWorldMenu.open();
      });
      bodyEl.appendChild(openWorldBtn);

      bodyEl.appendChild(makeGroup('UE4SS (в dist/ue4ss/)', [
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">StreetCab</span><span class="ap-mono">1-е лицо</span>'),
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">StreetRpm</span><span class="ap-mono">RPM / газ</span>'),
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">StreetSave</span><span class="ap-mono">сейвы</span>'),
        h('div', 'ap-row ap-row-info', '<span class="ap-row-label">ApexWorld</span><span class="ap-mono">погода</span>'),
      ]));

      const resetWrap = h('div', 'ap-reset-wrap');
      const resetBtn = h('button', 'ap-reset-btn', 'Сбросить всё');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => {
        store.reset();
        render();
      });
      resetWrap.appendChild(resetBtn);
      bodyEl.appendChild(resetWrap);
    }
  }

  function ensureScreenMounted() {
    const host = document.querySelector('.phone__screen');
    if (!host) return null;
    if (screenEl && host.contains(screenEl)) return screenEl;

    if (screenEl && screenEl.parentElement) {
      screenEl.parentElement.removeChild(screenEl);
    }

    screenEl = h('div', 'apex-phone-screen');
    screenEl.id = 'apex-phone-screen';
    screenEl.setAttribute('role', 'dialog');
    screenEl.setAttribute('aria-label', 'APEX Настройки');
    screenEl.hidden = !isOpen;
    host.appendChild(screenEl);
    return screenEl;
  }

  function render() {
    const el = ensureScreenMounted();
    if (!el) return;
    el.hidden = !isOpen;
    if (!isOpen) return;

    el.innerHTML = '';

    const header = h('header', 'ap-nav');
    const backBtn = h(
      'button',
      'ap-nav-back',
      '<svg class="ap-ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Назад</span>'
    );
    backBtn.type = 'button';
    backBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      close();
    });

    const title = h('div', 'ap-nav-title', 'APEX');

    const cmpBtn = h('button', 'ap-nav-cmp' + (store.isComparing() ? ' is-active' : ''), 'До/после');
    cmpBtn.type = 'button';
    cmpBtn.title = 'Сравнить со стоком (F9)';
    cmpBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      store.toggleCompare();
      cmpBtn.classList.toggle('is-active', store.isComparing());
    });

    header.appendChild(backBtn);
    header.appendChild(title);
    header.appendChild(cmpBtn);
    el.appendChild(header);

    const tabBar = h('nav', 'ap-tabs');
    tabBar.setAttribute('aria-label', 'Разделы настроек');
    TABS.forEach((t) => {
      const btn = h('button', 'ap-tab' + (activeTab === t.id ? ' is-active' : ''), t.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        activeTab = t.id;
        tabBar.querySelectorAll('.ap-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderBody(body);
        body.scrollTop = 0;
      });
      tabBar.appendChild(btn);
    });
    el.appendChild(tabBar);

    const body = h('div', 'ap-scroll');
    renderBody(body);
    el.appendChild(body);
  }

  function isPhoneOpen() {
    try {
      return Boolean(
        (typeof window.getInterfaceStatus === 'function' && window.getInterfaceStatus('Phone')) ||
        document.querySelector('.phone__screen')
      );
    } catch (_e) {
      return Boolean(document.querySelector('.phone__screen'));
    }
  }

  function open(tab) {
    if (window.ApexPlugins && typeof window.ApexPlugins.closePluginScreen === 'function') {
      window.ApexPlugins.closePluginScreen();
    }
    if (tab && TABS.some((t) => t.id === tab)) activeTab = tab;
    isOpen = true;

    if (!isPhoneOpen() && typeof window.openInterface === 'function') {
      try {
        Promise.resolve(window.openInterface('Phone')).then(() => {
          setTimeout(() => render(), 60);
          setTimeout(() => render(), 180);
        });
        return;
      } catch (_e) {}
    }

    render();
  }

  function close() {
    isOpen = false;
    if (screenEl) screenEl.hidden = true;
  }

  function toggle(tab) {
    if (isOpen && isPhoneOpen()) close();
    else open(tab);
  }

  function start() {
    if (window.ApexPlugins && typeof window.ApexPlugins.registerSettingsIcon === 'function') {
      window.ApexPlugins.registerSettingsIcon({
        key: 'settings',
        label: 'APEX',
        title: 'APEX Настройки',
        iconSvg: RAW_ICON_SVG,
        onClick: () => open(activeTab),
      });
    }

    const obs = new MutationObserver(() => {
      if (isOpen && document.querySelector('.phone__screen')) {
        if (!screenEl || !document.querySelector('.phone__screen').contains(screenEl)) {
          render();
        }
      }
    });
    obs.observe(document.body || document.documentElement, { childList: true, subtree: true });

    store.subscribe(() => {
      if (isOpen && screenEl && !screenEl.hidden) {
        const cmp = screenEl.querySelector('.ap-nav-cmp');
        if (cmp) cmp.classList.toggle('is-active', store.isComparing());
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'F9') {
        e.preventDefault();
        store.toggleCompare();
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }, true);
  }

  window.openApexSettings = open;
  window.ApexPhoneApp = { open, close, toggle, start };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
