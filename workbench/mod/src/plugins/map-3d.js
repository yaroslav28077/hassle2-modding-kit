/* APEX Plugin — REAL 3D Stacked-Layer Tile Map Engine (minimap + FastMap)
 * Uses pakchunk952-Windows_P street/map/{g/5,<layer>,d/<layer>,gps}/ tiles + map-3d-index.json (zero 404s).
 */
(function () {
  if (!window.ApexPlugins) return;

  const MODES = [
    { id: '2d', label: '2D' },
    { id: '3d', label: '3D' },
    { id: 'night', label: 'Ночь' },
  ];

  // Dense downtown sector verified 9/9 across g5, layer 0, and layer 5
  const CENTER_TX = 12;
  const CENTER_TY = 10;
  const TILE_SIZE = 256;
  const BLD_W = 272;
  const BLD_H = 184;
  const MAX_LAYERS = 14; // GPU-smooth extrusion depth

  let mapIndex = null;
  let indexSets = { g5: new Set(), l: {}, d: {} };
  let loadStarted = false;

  let ctrlEl = null;
  let miniRoot = null;
  let miniStage = null;
  let fullRoot = null;
  let fullStage = null;
  let builtModeMini = null;
  let builtModeFull = null;
  let rafId = null;
  let simYaw = 18;
  let simPanX = 0;
  let simPanY = 0;
  let lastTs = 0;

  function loadIndex() {
    if (loadStarted) return;
    loadStarted = true;
    fetch('./assets/map-3d-index.json', { cache: 'force-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        mapIndex = data;
        indexSets.g5 = new Set(data.g5 || []);
        for (const k of Object.keys(data.l || {})) indexSets.l[k] = new Set(data.l[k]);
        for (const k of Object.keys(data.d || {})) indexSets.d[k] = new Set(data.d[k]);
        builtModeMini = null;
        builtModeFull = null;
        syncAll();
      })
      .catch(() => {});
  }

  function buildStageContent(stage, mode, radius) {
    stage.innerHTML = '';
    if (!mapIndex) return;

    const isNight = mode === 'night';
    const layerMap = isNight ? indexSets.d : indexSets.l;
    const layerPrefix = isNight ? './street/map/d' : './street/map';

    // Ground layer (z = 0)
    const groundLayer = document.createElement('div');
    groundLayer.className = 'sm3-layer sm3-ground';
    groundLayer.style.transform = 'translateZ(0px)';

    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const key = `${CENTER_TX + dx}_${CENTER_TY + dy}`;
        if (!indexSets.g5.has(key)) continue;
        const tile = document.createElement('div');
        tile.className = 'sm3-tile sm3-tile-g';
        tile.style.width = `${TILE_SIZE}px`;
        tile.style.height = `${TILE_SIZE}px`;
        tile.style.left = `${dx * TILE_SIZE - TILE_SIZE / 2}px`;
        tile.style.top = `${dy * TILE_SIZE - TILE_SIZE / 2}px`;
        tile.style.backgroundImage = `url('./street/map/g/5/${key}.png')`;
        groundLayer.appendChild(tile);
      }
    }
    stage.appendChild(groundLayer);

    // Stacked 3D building extrusion slices (0..MAX_LAYERS-1)
    for (let layer = 0; layer < MAX_LAYERS; layer++) {
      const set = layerMap[String(layer)];
      if (!set) continue;
      const frag = document.createDocumentFragment();
      let count = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          const key = `${CENTER_TX + dx}_${CENTER_TY + dy}`;
          if (!set.has(key)) continue;
          const b = document.createElement('div');
          b.className = 'sm3-tile sm3-tile-b';
          b.style.width = `${BLD_W}px`;
          b.style.height = `${BLD_H}px`;
          b.style.left = `${dx * TILE_SIZE - BLD_W / 2}px`;
          b.style.top = `${dy * TILE_SIZE - BLD_H / 2}px`;
          b.style.backgroundImage = `url('${layerPrefix}/${layer}/${key}.png')`;
          frag.appendChild(b);
          count++;
        }
      }
      if (count > 0) {
        const slice = document.createElement('div');
        slice.className = 'sm3-layer sm3-bld';
        slice.style.transform = `translateZ(${((layer + 1) * 3.4).toFixed(1)}px)`;
        slice.appendChild(frag);
        stage.appendChild(slice);
      }
    }
  }

  function applyBodyClasses(api) {
    const enabled = api.isEnabled('map3d') && api.store.get().enabled && !api.store.isComparing();
    const mode = api.store.get().mapMode || '3d';
    const body = document.body;
    if (!body) return;
    body.classList.toggle('st-m3', Boolean(enabled && (mode === '3d' || mode === 'night')));
    body.classList.toggle('st-m3d', Boolean(enabled && mode === 'night'));
    body.classList.toggle('st-m2d', Boolean(enabled && mode === '2d'));
  }

  function ensureMinimap(api) {
    const mask = document.querySelector('.map-mask');
    const enabled = api.isEnabled('map3d') && api.store.get().enabled && !api.store.isComparing();
    const mode = api.store.get().mapMode || '3d';

    if (!mask || !enabled) {
      if (miniRoot) miniRoot.hidden = true;
      return;
    }

    if (!miniRoot || !mask.contains(miniRoot)) {
      if (miniRoot && miniRoot.parentElement) miniRoot.parentElement.removeChild(miniRoot);
      miniRoot = document.createElement('div');
      miniRoot.className = 'sm3 sm3-mini';
      miniStage = document.createElement('div');
      miniStage.className = 'sm3-stage';
      const arrow = document.createElement('div');
      arrow.className = 'sm3-player';
      arrow.style.backgroundImage = "url('./street/map/gps/player_arrow.png')";
      miniRoot.appendChild(miniStage);
      miniRoot.appendChild(arrow);
      mask.insertBefore(miniRoot, mask.firstChild);
      builtModeMini = null;
    }

    miniRoot.hidden = mode === '2d';
    if (mode !== '2d' && mapIndex && builtModeMini !== mode) {
      buildStageContent(miniStage, mode, 1);
      builtModeMini = mode;
    }
  }

  function ensureFullMap(api) {
    const fastMap = document.querySelector('.fast-map');
    const content = document.querySelector('.fast-map__map-content') || fastMap;
    const enabled = api.isEnabled('map3d') && api.store.get().enabled;

    if (!fastMap || !enabled) {
      if (ctrlEl) { ctrlEl.remove(); ctrlEl = null; }
      if (fullRoot) { fullRoot.remove(); fullRoot = null; fullStage = null; builtModeFull = null; }
      return;
    }

    const mode = api.store.get().mapMode || '3d';
    if (!fullRoot || !content.contains(fullRoot)) {
      if (fullRoot && fullRoot.parentElement) fullRoot.parentElement.removeChild(fullRoot);
      fullRoot = document.createElement('div');
      fullRoot.className = 'sm3 sm3-full';
      fullStage = document.createElement('div');
      fullStage.className = 'sm3-stage';
      const arrow = document.createElement('div');
      arrow.className = 'sm3-player is-lg';
      arrow.style.backgroundImage = "url('./street/map/gps/player_arrow.png')";
      fullRoot.appendChild(fullStage);
      fullRoot.appendChild(arrow);
      content.insertBefore(fullRoot, content.firstChild);
      builtModeFull = null;
    }

    fullRoot.hidden = mode === '2d';
    if (mode !== '2d' && mapIndex && builtModeFull !== mode) {
      buildStageContent(fullStage, mode, 1);
      builtModeFull = mode;
    }

    if (!ctrlEl || !fastMap.contains(ctrlEl)) {
      if (ctrlEl && ctrlEl.parentElement) ctrlEl.parentElement.removeChild(ctrlEl);
      ctrlEl = document.createElement('div');
      ctrlEl.id = 'apex-map-mode';
      ctrlEl.setAttribute('aria-label', 'Режим карты');
      fastMap.appendChild(ctrlEl);
    }
    ctrlEl.hidden = false;
    ctrlEl.innerHTML = '';
    MODES.forEach((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ax-mm-btn' + (mode === m.id ? ' is-active' : '');
      b.textContent = m.label;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        api.store.update({ mapMode: m.id });
        syncAll();
      });
      ctrlEl.appendChild(b);
    });
  }

  function syncAll() {
    const api = window.ApexPlugins;
    if (!api) return;
    applyBodyClasses(api);
    ensureMinimap(api);
    ensureFullMap(api);
  }

  function animate(ts) {
    rafId = requestAnimationFrame(animate);
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;

    const api = window.ApexPlugins;
    if (!api || !api.isEnabled('map3d')) return;
    const mode = api.store.get().mapMode || '3d';
    if (mode === '2d') return;

    const speed = Math.max(0, Number((window.Speedometer && window.Speedometer.speed) || 0));
    const isWorkbench = Boolean(window.__workbench);
    let yaw = simYaw;
    let tx = simPanX;
    let ty = simPanY;

    if (isWorkbench) {
      // Smooth subtle glide & orbit proportional to speed in Studio preview
      const factor = Math.max(0.18, Math.min(1.6, speed / 90));
      simYaw += dt * 4.5 * factor;
      simPanX = Math.sin(ts * 0.00025) * 42;
      simPanY = Math.cos(ts * 0.0002) * 32;
      yaw = simYaw;
      tx = simPanX;
      ty = simPanY;
    } else {
      // Mirror real Cohtml radar rotation when running inside Hassle 2.0
      const rotEl = document.querySelector('.hud-hassle-map__rotate-wrapper');
      if (rotEl && rotEl.style.transform) {
        const m = rotEl.style.transform.match(/rotate\((-?[\d.]+)deg\)/);
        if (m) yaw = Number(m[1]) || 0;
      }
      tx = 0;
      ty = 0;
    }

    const tilt = mode === '3d' || mode === 'night' ? 48 : 0;
    if (miniStage && miniRoot && !miniRoot.hidden) {
      miniStage.style.transform = `translate3d(0, 14px, 0) scale(0.56) rotateX(${tilt}deg) rotateZ(${yaw.toFixed(2)}deg) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
    }
    if (fullStage && fullRoot && !fullRoot.hidden) {
      fullStage.style.transform = `translate3d(0, 20px, 0) scale(1.18) rotateX(${Math.max(0, tilt - 6)}deg) rotateZ(${(yaw * 0.6).toFixed(2)}deg) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
    }
  }

  window.ApexPlugins.register({
    id: 'map3d',
    name: '3D-карта',
    title: 'Режим 3D-карты',
    description: 'Настоящая 3D-карта из 18 слоёв зданий + ночь',
    enabledByDefault: true,

    onInit(api) {
      loadIndex();
      syncAll();
      api.store.subscribe(syncAll);
      setInterval(syncAll, 450);
      if (!rafId) rafId = requestAnimationFrame(animate);
    },
    onToggle() {
      syncAll();
    },
  });
})();
