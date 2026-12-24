(function () {
  const shell = document.getElementById('studio-shell');
  const stage = document.getElementById('studio-stage');
  const viewport = document.getElementById('stage-viewport');
  const explorer = document.getElementById('studio-explorer');
  const expNavList = document.getElementById('exp-nav-list');
  const expMain = document.getElementById('exp-main');
  const caption = document.getElementById('stage-caption');
  const frame = document.getElementById('game-frame');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const btnRestore = document.getElementById('btn-restore');
  const lightbox = document.getElementById('exp-lightbox');
  const lightboxImg = document.getElementById('exp-lightbox-img');
  const lightboxName = document.getElementById('exp-lightbox-name');

  const TEXT_EXTS = new Set(['.lua', '.js', '.mjs', '.css', '.json', '.txt', '.ini', '.html', '.md']);
  const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.svg']);
  const AUDIO_EXTS = new Set(['.mp3', '.ogg', '.wav']);

  const state = {
    mode: 'live',
    scene: 'driving',
    bg: 'night',
    speed: 94,
    rpm: 2800,
    maxRpm: 7200,
    fuel: 58,
    maxFuel: 80,
    health: 88,
    armour: 65,
    reverse: false,
    autoDrive: false,
    modEnabled: true,
    events: [],
    logs: [],
    ready: false,
    catalog: null,
    selectedKey: null,
  };

  function postToGame(type, payload) {
    if (!frame.contentWindow) return;
    frame.contentWindow.postMessage({ type, payload }, '*');
  }

  function updateScale() {
    const pad = 32;
    const availW = Math.max(200, stage.clientWidth - pad);
    const availH = Math.max(150, stage.clientHeight - pad);
    const scale = Math.min(availW / 1920, availH / 1080);
    viewport.style.transform = `scale(${scale.toFixed(4)})`;
    caption.textContent = `1920×1080 · масштаб ${Math.round(scale * 100)}%`;
  }

  new ResizeObserver(updateScale).observe(stage);
  window.addEventListener('resize', updateScale);
  updateScale();

  function setCollapsed(flag) {
    shell.classList.toggle('collapsed', flag);
    btnRestore.hidden = !flag;
    setTimeout(updateScale, 0);
  }

  function setMode(mode) {
    state.mode = mode === 'files' ? 'files' : 'live';
    const isFiles = state.mode === 'files';
    document.querySelectorAll('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-mode') === state.mode);
    });
    viewport.hidden = isFiles;
    caption.hidden = isFiles;
    explorer.hidden = !isFiles;
    if (isFiles) {
      if (!state.catalog) loadCatalog();
    } else {
      setTimeout(updateScale, 0);
    }
  }

  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.getAttribute('data-mode')));
  });

  document.getElementById('btn-collapse').addEventListener('click', () => setCollapsed(true));
  document.getElementById('btn-fullscreen').addEventListener('click', () => setCollapsed(true));
  btnRestore.addEventListener('click', () => setCollapsed(false));

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxImg.removeAttribute('src');
  }
  function openLightbox(src, title) {
    lightboxImg.src = src;
    lightboxName.textContent = title || src;
    lightbox.hidden = false;
  }
  document.getElementById('exp-lightbox-close').addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F1') {
      e.preventDefault();
      setCollapsed(!shell.classList.contains('collapsed'));
    } else if (e.key === 'Escape' && !lightbox.hidden) {
      closeLightbox();
    }
  });

  // Scene switcher
  function switchScene(sc) {
    state.scene = sc;
    setMode('live');
    document.querySelectorAll('[data-scene]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-scene') === sc);
    });
    postToGame('wb:scene', { scene: sc });
  }

  document.querySelectorAll('[data-scene]').forEach((btn) => {
    btn.addEventListener('click', () => switchScene(btn.getAttribute('data-scene')));
  });

  // Background switcher
  document.querySelectorAll('[data-bg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bg = btn.getAttribute('data-bg');
      state.bg = bg;
      viewport.setAttribute('data-bg', bg);
      document.querySelectorAll('[data-bg]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  // Sliders
  function emitTelemetry() {
    postToGame('wb:telemetry', {
      speed: state.speed,
      rpm: state.rpm,
      maxRpm: state.maxRpm,
      fuel: state.fuel,
      maxFuel: state.maxFuel,
      health: state.health,
      armour: state.armour,
      reverse: state.reverse,
    });
  }

  function bindSlider(inputId, outId, key, format) {
    const inp = document.getElementById(inputId);
    const out = document.getElementById(outId);
    inp.addEventListener('input', () => {
      state[key] = Number(inp.value);
      out.textContent = format(state[key]);
      emitTelemetry();
    });
  }

  bindSlider('inp-speed', 'val-speed', 'speed', (v) => String(Math.round(v)));
  bindSlider('inp-rpm', 'val-rpm', 'rpm', (v) => String(Math.round(v)));
  bindSlider('inp-fuel', 'val-fuel', 'fuel', (v) => `${Math.round(v)} л`);
  bindSlider('inp-health', 'val-health', 'health', (v) => String(Math.round(v)));
  bindSlider('inp-armour', 'val-armour', 'armour', (v) => String(Math.round(v)));

  // Auto drive
  const autoBtn = document.getElementById('btn-autodrive');
  let autoTimer = null;
  let phase = 0;
  autoBtn.addEventListener('click', () => {
    state.autoDrive = !state.autoDrive;
    autoBtn.classList.toggle('active', state.autoDrive);
    if (state.autoDrive && !autoTimer) {
      autoTimer = setInterval(() => {
        phase += 0.14;
        const wave = (Math.sin(phase) + 1) * 0.5;
        state.speed = Math.round(18 + wave * 205);
        state.rpm = Math.round(1200 + wave * 5800);
        document.getElementById('inp-speed').value = String(state.speed);
        document.getElementById('val-speed').textContent = String(state.speed);
        document.getElementById('inp-rpm').value = String(state.rpm);
        document.getElementById('val-rpm').textContent = String(state.rpm);
        emitTelemetry();
      }, 120);
    } else if (!state.autoDrive && autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
  });

  // Reverse toggle
  const revBtn = document.getElementById('btn-reverse');
  revBtn.addEventListener('click', () => {
    state.reverse = !state.reverse;
    revBtn.classList.toggle('active', state.reverse);
    emitTelemetry();
  });

  // Add chat message
  const sampleMsgs = [
    'Олександр [14]: зустрічаємось біля авторинку',
    '[VIP] Макс [88]: продам M5 F90 фулл тюнінг',
    'Адміністрація: акція x2 активна до кінця дня',
    'Іван [41]: хто на дріфт-майданчик?',
  ];
  let chatIdx = 0;
  document.getElementById('btn-chat').addEventListener('click', () => {
    const text = sampleMsgs[chatIdx % sampleMsgs.length];
    chatIdx += 1;
    postToGame('wb:chat', { text, color: 'FFFFFF' });
  });

  // Live plugin quick launchers
  document.getElementById('btn-apex-settings').addEventListener('click', () => {
    setMode('live');
    postToGame('wb:apex-settings', {});
  });
  document.getElementById('btn-world-menu').addEventListener('click', () => {
    setMode('live');
    postToGame('wb:world-menu', {});
  });
  document.getElementById('btn-auth-music').addEventListener('click', () => {
    switchScene('auth');
  });
  document.querySelectorAll('[data-plugin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setMode('live');
      postToGame('wb:open-plugin', { id: btn.getAttribute('data-plugin') });
    });
  });

  // Mod toggle, compare & reload
  const modBtn = document.getElementById('btn-mod-toggle');
  modBtn.addEventListener('click', () => {
    state.modEnabled = !state.modEnabled;
    modBtn.classList.toggle('active', state.modEnabled);
    modBtn.textContent = state.modEnabled ? 'APEX: УВІМК' : 'APEX: ВИМК';
    postToGame('wb:mod', { enabled: state.modEnabled });
  });

  const apexCompareBtn = document.getElementById('btn-apex-compare');
  apexCompareBtn.addEventListener('click', () => {
    apexCompareBtn.classList.toggle('active');
    postToGame('wb:apex-compare', {});
  });

  document.getElementById('btn-reload').addEventListener('click', () => {
    state.ready = false;
    statusDot.classList.remove('live');
    statusText.textContent = '1920×1080 · Перезавантаження…';
    frame.src = '/game/?t=' + Date.now();
  });

  // Developer drawer
  const devCount = document.getElementById('dev-event-count');
  const devFilter = document.getElementById('dev-filter');
  const devEvents = document.getElementById('dev-events');
  const devName = document.getElementById('dev-event-name');
  const devPayload = document.getElementById('dev-event-payload');
  const devLog = document.getElementById('dev-log');

  function renderDevEvents() {
    const q = devFilter.value.trim().toLowerCase();
    const list = q ? state.events.filter((n) => n.toLowerCase().includes(q)) : state.events;
    devCount.textContent = `${state.events.length} подій`;
    devEvents.innerHTML = '';
    for (const name of list.slice(0, 100)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dev-ev-item';
      b.textContent = name;
      b.addEventListener('click', () => { devName.value = name; });
      devEvents.appendChild(b);
    }
  }

  devFilter.addEventListener('input', renderDevEvents);
  document.getElementById('btn-send-event').addEventListener('click', () => {
    postToGame('wb:trigger', { name: devName.value, payload: devPayload.value });
  });

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'wb:ready') {
      const ok = Boolean(msg.payload && msg.payload.ok);
      state.ready = ok;
      statusDot.classList.toggle('live', ok);
      statusText.textContent = ok ? '1920×1080 · Працює' : '1920×1080 · Помилка запуску';
      if (ok) {
        postToGame('wb:scene', { scene: state.scene });
        emitTelemetry();
        postToGame('wb:mod', { enabled: state.modEnabled });
      }
    } else if (msg.type === 'wb:discovery') {
      state.events = (msg.payload && msg.payload.events) || [];
      renderDevEvents();
    } else if (msg.type === 'wb:world-preview') {
      const mode = msg.payload && msg.payload.bgMode;
      if (mode === 'day' || mode === 'night') {
        state.bg = mode;
        viewport.setAttribute('data-bg', mode);
        document.querySelectorAll('[data-bg]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-bg') === mode);
        });
      }
    } else if (msg.type === 'wb:log') {
      const line = msg.payload && msg.payload.line;
      if (line) {
        state.logs.push(line);
        if (state.logs.length > 30) state.logs.shift();
        devLog.textContent = state.logs.slice(-8).join('\n');
        devLog.scrollTop = devLog.scrollHeight;
      }
    }
  });

  // ============================================================
  // FILES & PLUGINS EXPLORER
  // ============================================================
  function fmtBytes(b) {
    const n = Number(b) || 0;
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  async function loadCatalog() {
    expNavList.innerHTML = '';
    expNavList.appendChild(el('p', 'exp-muted', 'Завантаження каталогу…'));
    try {
      const resp = await fetch('/__workbench/api/catalog', { cache: 'no-store' });
      state.catalog = await resp.json();
      renderExpNav();
      if (!state.selectedKey && state.catalog.plugins.length) {
        selectItem('plugin:gta-vi-assets');
      }
    } catch (err) {
      expNavList.innerHTML = '';
      expNavList.appendChild(el('p', 'exp-muted', `Помилка: ${err.message}`));
    }
  }

  document.getElementById('btn-exp-refresh').addEventListener('click', loadCatalog);

  function addNavBtn(key, name, meta) {
    const b = el('button', 'exp-item' + (state.selectedKey === key ? ' active' : ''));
    b.type = 'button';
    b.dataset.expKey = key;
    b.appendChild(el('span', 'exp-item-name', name));
    b.appendChild(el('span', 'exp-item-meta', meta));
    b.addEventListener('click', () => selectItem(key));
    expNavList.appendChild(b);
  }

  function renderExpNav() {
    const cat = state.catalog;
    if (!cat) return;
    expNavList.innerHTML = '';

    expNavList.appendChild(el('div', 'exp-group-lbl', `Витягнуті пакети (${cat.plugins.length})`));
    for (const p of cat.plugins) {
      addNavBtn(`plugin:${p.id}`, p.id, fmtBytes(p.totalBytes));
    }

    expNavList.appendChild(el('div', 'exp-group-lbl', `Код APEX v2 (${cat.modFiles.length})`));
    addNavBtn('group:mod', 'mod/src/*', `${cat.modFiles.length} файлів`);

    expNavList.appendChild(el('div', 'exp-group-lbl', `Зібрані пакети (${cat.distFiles.length})`));
    addNavBtn('group:dist', 'dist/*', `${cat.distFiles.length} файлів`);
  }

  function selectItem(key) {
    state.selectedKey = key;
    expNavList.querySelectorAll('.exp-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.expKey === key);
    });
    if (key === 'group:mod') return renderModFiles();
    if (key === 'group:dist') return renderDistFiles();
    if (key.startsWith('plugin:')) {
      const id = key.slice('plugin:'.length);
      const p = state.catalog.plugins.find((x) => x.id === id);
      if (p) renderPlugin(p);
    }
  }

  function makeHead(title, pill, info) {
    const h = el('div', 'exp-head');
    h.appendChild(el('h2', 'exp-title', title));
    const sub = el('div', 'exp-sub');
    if (pill) sub.appendChild(el('span', 'exp-pill', pill));
    if (info) sub.appendChild(el('span', '', info));
    h.appendChild(sub);
    return h;
  }

  async function renderCodeBox(container, root, relPath, titleOverride) {
    const wrap = el('div', 'exp-code-wrap');
    const hdr = el('div', 'exp-code-hdr');
    hdr.appendChild(el('span', '', titleOverride || relPath));
    const pre = el('pre', 'exp-code', 'Завантаження файлу…');
    wrap.appendChild(hdr);
    wrap.appendChild(pre);
    container.appendChild(wrap);
    try {
      const resp = await fetch(`/__workbench/api/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(relPath)}`);
      const data = await resp.json();
      if (!resp.ok) {
        pre.textContent = `Помилка: ${data.error || resp.status}`;
        return;
      }
      hdr.appendChild(el('span', '', `${fmtBytes(data.size)}${data.truncated ? ' (перші 180 KB)' : ''}`));
      pre.textContent = data.text;
    } catch (err) {
      pre.textContent = `Помилка: ${err.message}`;
    }
  }

  async function renderPakGallery(container, pakId, prefix, initialQuery) {
    let offset = 0;
    let query = initialQuery || '';
    const limit = 48;

    const toolbar = el('div', 'exp-toolbar');
    const search = document.createElement('input');
    search.type = 'text';
    search.className = 'exp-search';
    search.placeholder = 'Фільтр за назвою…';
    search.value = query;
    const countLbl = el('span', 'exp-muted', '');
    toolbar.appendChild(search);
    toolbar.appendChild(countLbl);

    const grid = el('div', 'exp-gallery');
    const pager = el('div', 'exp-pager');

    container.appendChild(toolbar);
    container.appendChild(grid);
    container.appendChild(pager);

    async function load() {
      grid.innerHTML = '';
      pager.innerHTML = '';
      const url = `/__workbench/api/pak-list?id=${encodeURIComponent(pakId)}&prefix=${encodeURIComponent(prefix)}&q=${encodeURIComponent(query)}&offset=${offset}&limit=${limit}`;
      const resp = await fetch(url);
      const data = await resp.json();
      countLbl.textContent = `Знайдено: ${data.total}`;

      for (const it of data.items) {
        const src = `/__pakfile/${encodeURIComponent(pakId)}/${it.path.split('/').map(encodeURIComponent).join('/')}`;
        const fname = it.path.split('/').pop();
        if (IMG_EXTS.has(it.ext)) {
          const btn = el('button', 'exp-thumb');
          btn.type = 'button';
          const img = document.createElement('img');
          img.loading = 'lazy';
          img.src = src;
          img.alt = fname;
          btn.appendChild(img);
          btn.appendChild(el('span', 'exp-thumb-cap', `${fname} · ${fmtBytes(it.size)}`));
          btn.addEventListener('click', () => openLightbox(src, it.path));
          grid.appendChild(btn);
        } else {
          const card = el('div', 'exp-thumb');
          card.appendChild(el('span', 'exp-thumb-cap', fname));
          card.appendChild(el('span', 'exp-item-meta', fmtBytes(it.size)));
          grid.appendChild(card);
        }
      }

      if (data.total > limit) {
        const prev = el('button', 'chip-btn', '← Назад');
        prev.type = 'button';
        prev.disabled = offset <= 0;
        prev.addEventListener('click', () => { offset = Math.max(0, offset - limit); load(); });

        const next = el('button', 'chip-btn', 'Далі →');
        next.type = 'button';
        next.disabled = offset + limit >= data.total;
        next.addEventListener('click', () => { offset += limit; load(); });

        const pageNo = Math.floor(offset / limit) + 1;
        const pageMax = Math.ceil(data.total / limit);
        pager.appendChild(prev);
        pager.appendChild(el('span', '', `Сторінка ${pageNo} / ${pageMax}`));
        pager.appendChild(next);
      }
    }

    let deb = null;
    search.addEventListener('input', () => {
      clearTimeout(deb);
      deb = setTimeout(() => { query = search.value; offset = 0; load(); }, 180);
    });
    load();
  }

  function renderPlugin(p) {
    expMain.innerHTML = '';
    expMain.appendChild(makeHead(p.name, p.type, `${p.fileCount} файлів · ${fmtBytes(p.totalBytes)}`));

    if (p.id === 'gta-vi-assets') {
      const tabs = el('div', 'exp-tabs');
      const body = el('div', '');
      body.style.display = 'flex';
      body.style.flexDirection = 'column';
      body.style.gap = '12px';

      const views = [
        { id: 'login', label: 'Фони входу (155)', fn: () => renderPakGallery(body, 'gta-vi-assets', 'street/login/') },
        { id: 'prop', label: 'Предмети (1 499)', fn: () => renderPakGallery(body, 'gta-vi-assets', 'street/prop/') },
        { id: 'icons', label: 'Іконки й GPS', fn: () => renderPakGallery(body, 'gta-vi-assets', 'street/phone/') },
        { id: 'gps', label: 'GPS маркери', fn: () => renderPakGallery(body, 'gta-vi-assets', 'images/gps/') },
        { id: 'fonts', label: 'Шрифти (46)', fn: () => renderPakGallery(body, 'gta-vi-assets', 'assets/') },
        { id: 'brands', label: 'brandNames.js', fn: () => renderCodeBox(body, 'plugins', 'gta-vi-assets/unpacked/assets/brandNames.js') },
      ];
      views.forEach((v, i) => {
        const b = el('button', 'exp-tab' + (i === 0 ? ' active' : ''), v.label);
        b.type = 'button';
        b.addEventListener('click', () => {
          tabs.querySelectorAll('.exp-tab').forEach((x) => x.classList.toggle('active', x === b));
          body.innerHTML = '';
          v.fn();
        });
        tabs.appendChild(b);
      });
      expMain.appendChild(tabs);
      expMain.appendChild(body);
      views[0].fn();
      return;
    }

    if (p.id === 'map-3d') {
      const tabs = el('div', 'exp-tabs');
      const body = el('div', '');
      body.style.display = 'flex';
      body.style.flexDirection = 'column';
      body.style.gap = '12px';
      const zooms = ['0', '1', '2', '3', 'gps', 'd', 'g'];
      const mkTab = (label, fn, active) => {
        const b = el('button', 'exp-tab' + (active ? ' active' : ''), label);
        b.type = 'button';
        b.addEventListener('click', () => {
          tabs.querySelectorAll('.exp-tab').forEach((x) => x.classList.toggle('active', x === b));
          body.innerHTML = '';
          fn();
        });
        tabs.appendChild(b);
      };
      mkTab('Усі тайли', () => renderPakGallery(body, 'map-3d', 'street/map/'), true);
      zooms.forEach((z) => mkTab(`Шар ${z}`, () => renderPakGallery(body, 'map-3d', `street/map/${z}/`), false));
      mkTab('map-3d.css', () => renderCodeBox(body, 'plugins', 'map-3d/unpacked/street/map-3d.css'), false);
      expMain.appendChild(tabs);
      expMain.appendChild(body);
      renderPakGallery(body, 'map-3d', 'street/map/');
      return;
    }

    if (p.id === 'phone-wallpapers') {
      const grid = el('div', 'exp-gallery');
      for (const f of p.files) {
        if (!IMG_EXTS.has(f.ext)) continue;
        const src = `/__plugins/phone-wallpapers/${f.path}`;
        const btn = el('button', 'exp-thumb');
        btn.type = 'button';
        const img = document.createElement('img');
        img.src = src;
        img.alt = f.path;
        img.style.height = '180px';
        btn.appendChild(img);
        btn.appendChild(el('span', 'exp-thumb-cap', `${f.path.split('/').pop()} · ${fmtBytes(f.size)}`));
        btn.addEventListener('click', () => openLightbox(src, f.path));
        grid.appendChild(btn);
      }
      expMain.appendChild(grid);
      return;
    }

    if (p.id === 'auth-music') {
      const list = el('div', 'exp-audio-list');
      for (const f of p.files) {
        if (!AUDIO_EXTS.has(f.ext)) continue;
        const card = el('div', 'exp-audio-card');
        card.appendChild(el('div', 'exp-audio-title', `${f.path.split('/').pop()} · ${fmtBytes(f.size)}`));
        const a = document.createElement('audio');
        a.controls = true;
        a.preload = 'none';
        a.src = `/__plugins/auth-music/${f.path}`;
        card.appendChild(a);
        list.appendChild(card);
      }
      expMain.appendChild(list);
    }

    // Images inside plugin folder
    const imgs = p.files.filter((f) => IMG_EXTS.has(f.ext));
    if (imgs.length) {
      const grid = el('div', 'exp-gallery');
      for (const f of imgs) {
        const src = `/__plugins/${p.id}/${f.path}`;
        const btn = el('button', 'exp-thumb');
        btn.type = 'button';
        const img = document.createElement('img');
        img.src = src;
        img.alt = f.path;
        btn.appendChild(img);
        btn.appendChild(el('span', 'exp-thumb-cap', f.path));
        btn.addEventListener('click', () => openLightbox(src, f.path));
        grid.appendChild(btn);
      }
      expMain.appendChild(grid);
    }

    // File table + clickable code preview
    const viewerHost = el('div', '');
    const tbl = el('table', 'exp-table');
    tbl.innerHTML = '<thead><tr><th>Файл</th><th>Розмір</th><th>Тип</th></tr></thead>';
    const tb = document.createElement('tbody');
    let firstText = null;
    for (const f of p.files) {
      const isText = TEXT_EXTS.has(f.ext);
      if (isText && !firstText && f.path !== 'plugin.json') firstText = f.path;
      const tr = el('tr', isText ? 'is-click' : '');
      tr.innerHTML = `<td>${f.path}</td><td>${fmtBytes(f.size)}</td><td>${f.ext || 'bin'}</td>`;
      if (isText) {
        tr.addEventListener('click', () => {
          viewerHost.innerHTML = '';
          renderCodeBox(viewerHost, 'plugins', `${p.id}/${f.path}`);
        });
      }
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    expMain.appendChild(tbl);
    expMain.appendChild(viewerHost);
    if (firstText) renderCodeBox(viewerHost, 'plugins', `${p.id}/${firstText}`);
  }

  function renderModFiles() {
    expMain.innerHTML = '';
    const files = state.catalog.modFiles;
    expMain.appendChild(makeHead('Код APEX v2 (mod/src/)', 'source', `${files.length} файлів`));
    const tabs = el('div', 'exp-tabs');
    const viewerHost = el('div', '');
    let first = null;
    for (const f of files) {
      if (!TEXT_EXTS.has(f.ext)) continue;
      if (!first) first = f.path;
      const b = el('button', 'exp-tab' + (f.path === first ? ' active' : ''), f.path);
      b.type = 'button';
      b.addEventListener('click', () => {
        tabs.querySelectorAll('.exp-tab').forEach((x) => x.classList.toggle('active', x === b));
        viewerHost.innerHTML = '';
        renderCodeBox(viewerHost, 'mod', f.path);
      });
      tabs.appendChild(b);
    }
    expMain.appendChild(tabs);
    expMain.appendChild(viewerHost);
    if (first) renderCodeBox(viewerHost, 'mod', first);
  }

  function renderDistFiles() {
    expMain.innerHTML = '';
    const files = state.catalog.distFiles;
    const total = files.reduce((s, f) => s + f.size, 0);
    expMain.appendChild(makeHead('Зібрані пакети (dist/)', 'ready', `${files.length} файлів · ${fmtBytes(total)}`));
    const tbl = el('table', 'exp-table');
    tbl.innerHTML = '<thead><tr><th>Шлях у dist/</th><th>Розмір</th></tr></thead>';
    const tb = document.createElement('tbody');
    for (const f of files) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${f.path}</td><td>${fmtBytes(f.size)}</td>`;
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    expMain.appendChild(tbl);
  }
})();
