/* Clean Coherent Gameface (Cohtml) Runtime Emulator for the 1920x1080 /game/ viewport.
 * Renders ZERO floating studio UI inside the game frame — controlled exclusively
 * by the parent Studio shell via postMessage.
 */
(function () {
  if (window.__workbench) return;

  const handlers = new Map();
  const models = new Map();
  const state = {
    scene: 'driving',
    speed: 94,
    rpm: 2800,
    maxRpm: 7200,
    fuel: 58,
    maxFuel: 80,
    health: 88,
    armour: 65,
    reverse: false,
    modEnabled: true,
    seq: 1,
    booted: false,
  };

  function postParent(type, payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type, payload }, '*');
      }
    } catch (_e) {}
  }

  function logCall(kind, name, args) {
    const t = new Date().toISOString().slice(11, 19);
    const shortArgs = (args || []).map((a) => {
      try { return typeof a === 'string' ? a.slice(0, 40) : JSON.stringify(a).slice(0, 40); }
      catch (_e) { return String(a).slice(0, 40); }
    }).join(', ');
    postParent('wb:log', { line: `${t} ${kind} ${name}(${shortArgs})` });
  }

  function ensureSet(name) {
    let s = handlers.get(name);
    if (!s) {
      s = new Set();
      handlers.set(name, s);
    }
    return s;
  }

  let syncTimer = null;
  function scheduleEventSync() {
    if (syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      const events = Array.from(handlers.keys()).sort();
      postParent('wb:discovery', { events });
      fetch('/__workbench/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
      }).catch(() => {});
    }, 180);
  }

  function addHandlerDirect(name, fn, ctx) {
    if (typeof fn !== 'function') return;
    const key = String(name);
    const wrapped = ctx && ctx !== engine ? fn.bind(ctx) : fn;
    wrapped.__orig = fn;
    wrapped.__ctx = ctx;
    ensureSet(key).add(wrapped);
    scheduleEventSync();
  }

  function removeHandlerDirect(name, fn, ctx) {
    const key = String(name);
    const s = handlers.get(key);
    if (!s) return;
    if (!fn) { s.clear(); scheduleEventSync(); return; }
    for (const h of Array.from(s)) {
      if (h === fn || h.__orig === fn || (ctx && h.__ctx === ctx && h.__orig === fn)) {
        s.delete(h);
      }
    }
    scheduleEventSync();
  }

  function fireHandlers(name, args) {
    const key = String(name);
    const s = handlers.get(key);
    const cohtmlList = engine.events && engine.events[key];
    logCall('trigger', key, args);
    if (s) {
      for (const fn of Array.from(s)) {
        try { fn(...args); }
        catch (err) { console.error('[workbench] handler error:', key, err); }
      }
    }
    if (Array.isArray(cohtmlList)) {
      for (const entry of cohtmlList.slice()) {
        try {
          if (entry && typeof entry.code === 'function') entry.code.apply(entry.context, args);
        } catch (err) {
          console.error('[workbench] cohtml.events error:', key, err);
        }
      }
    }
  }

  // Native Cohtml C++ host contract — NEVER call engine.on/off inside AddOrRemoveOnHandler/RemoveOnHandler!
  const engine = {
    isAttached: true,
    AddOrRemoveOnHandler(name, fn, ctx) { addHandlerDirect(name, fn, ctx); },
    RemoveOnHandler(name, fn, ctx) { removeHandlerDirect(name, fn, ctx); },
    TriggerEvent(name, ...args) {
      logCall('cpp', String(name), args);
      return true;
    },
    SendMessage(name, reqId, ...args) {
      logCall('call', String(name), args);
      if (engine._ActiveRequests && engine._ActiveRequests[reqId]) {
        const req = engine._ActiveRequests[reqId];
        delete engine._ActiveRequests[reqId];
        setTimeout(() => req.resolve(null), 0);
      }
    },
    createJSModel(name, obj) {
      models.set(String(name), obj);
      window[name] = obj;
      return obj;
    },
    synchronizeModels() {},
    updateWholeModel() {},
    enableImmediateLayout() {},
    isImmediateLayoutEnabled() { return true; },
    executeImmediateLayoutSync() {},
    BindingsReady() {},
    on(name, fn, ctx) {
      addHandlerDirect(name, fn, ctx);
      return { clear: () => removeHandlerDirect(name, fn, ctx) };
    },
    off(name, fn, ctx) { removeHandlerDirect(name, fn, ctx); },
    trigger(name, ...args) { fireHandlers(name, args); },
    call(name, ...args) {
      logCall('call', String(name), args);
      return Promise.resolve(null);
    },
    mock(name, fn) {
      addHandlerDirect(name, fn, null);
      return { clear: () => removeHandlerDirect(name, fn, null) };
    },
  };

  window.engine = engine;
  window.cohtml = { isAttached: true, registerModel: (n, o) => engine.createJSModel(n, o) };
  window.Speedometer = { speed: state.speed, rpm: state.rpm };
  if (!window.GameSettings) {
    window.GameSettings = {
      VideoModePreviewId: 0,
      VideoModePreviewSeconds: 0,
      General: {},
      Video: {},
    };
  }

  // Mirror Cohtml's C++ data-bind-value="{{Speedometer.*}}" inside standard Chromium
  function syncCohtmlBindings() {
    const nodes = document.querySelectorAll('[data-bind-value]');
    for (const el of nodes) {
      const expr = el.getAttribute('data-bind-value') || '';
      if (expr.includes('Speedometer.speed')) {
        el.textContent = String(Math.round(state.speed));
      } else if (expr.toLowerCase().includes('speedometer.rpm')) {
        el.textContent = String(Math.round(state.rpm));
      }
    }
  }

  let telemetryPushTimer = null;
  function pushTelemetryToServer() {
    if (telemetryPushTimer) return;
    telemetryPushTimer = setTimeout(() => {
      telemetryPushTimer = null;
      state.seq += 1;
      const gearNum = state.reverse ? 0 : Math.max(1, Math.min(6, Math.ceil((state.speed || 1) / 42)));
      const gas = state.speed > 5 ? Math.min(1, state.rpm / state.maxRpm) : 0;
      const brake = state.speed === 0 ? 0.5 : 0;
      fetch('/__workbench/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rpm: Math.round(state.rpm),
          maxRpm: Math.round(state.maxRpm),
          speed: Math.round(state.speed),
          gear: gearNum,
          gas: Number(gas.toFixed(3)),
          brake: Number(brake.toFixed(3)),
          reverse: Boolean(state.reverse),
          modEnabled: Boolean(state.modEnabled),
          seq: state.seq,
        }),
      }).catch(() => {});
    }, 80);
  }

  function seedBaseHud() {
    const app = window.App;
    const hud = typeof window.getInterface === 'function' ? window.getInterface('Hud') : null;
    if (app && app.$store) {
      const commit = (m, v) => { try { app.$store.commit(m, v); } catch (_e) {} };
      commit('player/setNickName', 'Demo_Player');
      commit('player/setServer', 16);
      commit('player/setLevel', 20);
      commit('player/setMoney', 195104088);
      commit('player/setBankMoney', 12450000);
      commit('player/setDonate', 1250);
      commit('menu/setServers', JSON.parse(MOCK_SERVERS));
      commit('menu/setNickName', 'Demo_Player');
      commit('menu/setSelectedServer', 0);
    }
    if (hud) {
      try { hud.openInfo && hud.openInfo(); } catch (_e) {}
      hud.server = 16;
      hud.bonus = 2;
      hud.isShowLogo = true;
      hud.isShowRadar = true;
      hud.meta.show = true;
      hud.meta.fps = 144;
      hud.meta.ping = 28;
      hud.info.show = true;
      hud.info.showBars = true;
      hud.info.isShowValues = true;
      hud.info.money = 195104088;
      hud.info.health = state.health;
      hud.info.armour = state.armour;
      hud.info.hunger = 78;
      hud.info.stamine = 100;
      hud.info.online = 984;
      hud.info.id = 523;
      hud.radar.show = true;
      try { hud.showTime && hud.showTime(); hud.updateTime && hud.updateTime('18:35'); } catch (_e) {}
      hud.useChat = true;
      hud.chatStatus = true;
    }
  }

  function seedChatLines() {
    const lines = [
      ['Віталій [523]: тестуємо живий рендер Hassle 2.0', 'FFFFFF'],
      ['[VIP] Макс [88]: чистий HUD без перекриття працює', 'FFE082'],
      ['Олександр [14]: усі показники оновлюються на льоту', 'FFFFFF'],
    ];
    for (const [text, color] of lines) {
      fireHandlers('ChatMessageAdded', [text, color]);
    }
  }

  function showSpeedo(show) {
    const hud = typeof window.getInterface === 'function' ? window.getInterface('Hud') : null;
    if (!hud) return;
    try {
      if (show) {
        const gearLabel = state.reverse ? 'R' : 'D' + Math.max(1, Math.min(6, Math.ceil((state.speed || 1) / 42)));
        // Stock enum: 0=BICYCLE, 1=CAR_ECONOMY, 2=CAR_COMFORT, 3=CAR_PREMIUM, 4=TRUCK, 5=PLANE, 6=BOAT, 7=TRAIN
        hud.showSpeedometer(
          [true, false, true, false, 42815, state.fuel, state.maxFuel, true, false, 10, 'л', true, false, false],
          280,
          false,
          3,
          false
        );
        hud.showTachometer && hud.showTachometer();
        hud.setTachometerData && hud.setTachometerData(state.rpm, state.maxRpm, gearLabel, 6);
        setTimeout(syncCohtmlBindings, 60);
      } else {
        hud.hideSpeedometer && hud.hideSpeedometer();
      }
    } catch (err) {
      console.error('[workbench] showSpeedo error:', err);
    }
  }

  function closeModals() {
    const modals = [
      'PauseMenu',
      'MainMenu',
      'Authorization',
      'InventoryNew',
      'Phone',
      'FastMap',
      'CustomMap',
      'Map',
      'Menu',
    ];
    for (const name of modals) {
      try {
        if (window.getInterfaceStatus && window.getInterfaceStatus(name)) {
          window.closeInterface && window.closeInterface(name);
        }
      } catch (_e) {}
    }
    try {
      const menuComp = window.component && window.component('Menu');
      if (menuComp) {
        menuComp.open.status = false;
        menuComp.show = false;
      }
      window.hideInterface && window.hideInterface('Menu');
    } catch (_e) {}
    try {
      window.hideInterface && window.hideInterface('Map');
    } catch (_e) {}
  }

  function waitForInterface(name, cb, maxAttempts = 20) {
    let tries = 0;
    const poll = () => {
      const inst = typeof window.getInterface === 'function' ? window.getInterface(name) : null;
      if (inst) {
        try { cb(inst); } catch (err) { console.error(`[workbench] init ${name} error:`, err); }
        return;
      }
      if (++tries < maxAttempts) setTimeout(poll, 50);
    };
    poll();
  }

  const MOCK_SERVERS = JSON.stringify([
    { id: 16, name: 'SERVER 16', online: 984, maxOnline: 1000, status: 1 },
    { id: 1, name: 'SERVER 01', online: 942, maxOnline: 1000, status: 1 },
  ]);

  async function applyScene(scene) {
    state.scene = scene;
    const hud = typeof window.getInterface === 'function' ? window.getInterface('Hud') : null;

    closeModals();
    seedBaseHud();

    try {
      if (scene === 'driving') {
        showSpeedo(true);
      } else if (scene === 'onfoot') {
        showSpeedo(false);
      } else if (scene === 'pause') {
        showSpeedo(false);
        await (window.openInterface && window.openInterface('PauseMenu'));
      } else if (scene === 'mainmenu') {
        showSpeedo(false);
        await (window.openInterface && window.openInterface('MainMenu'));
      } else if (scene === 'auth') {
        showSpeedo(false);
        await (window.openInterface && window.openInterface('Authorization', ['auth', 'Demo_Player']));
      } else if (scene === 'register') {
        showSpeedo(false);
        await (window.openInterface && window.openInterface('Authorization', ['register', [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12]], 16]));
      } else if (scene === 'inventory') {
        showSpeedo(false);
        await (window.openInterface && window.openInterface('InventoryNew'));
        waitForInterface('InventoryNew', (inv) => {
          if (typeof inv.setParams === 'function') {
            inv.setParams(['Demo_Player', 523, 195104088, 1, 2500, 2, 12.5, 45.0, 24, 0]);
          }
          if (typeof inv.setItems === 'function') {
            inv.setItems([]);
          }
        });
      } else if (scene === 'phone') {
        // Keep speedometer visible in Studio when previewing Phone so live APEX changes show side-by-side
        showSpeedo(true);
        await (window.openInterface && window.openInterface('Phone'));
      } else if (scene === 'map') {
        showSpeedo(false);
        await (window.openInterface && window.openInterface('FastMap'));
      }
    } catch (err) {
      console.error(`[workbench] scene ${scene} error:`, err);
    }

    if (hud) {
      try { hud.info.health = state.health; hud.info.armour = state.armour; } catch (_e) {}
    }
    setTimeout(syncCohtmlBindings, 100);
    logCall('scene', scene, []);
  }

  function applyTelemetry(patch) {
    Object.assign(state, patch || {});
    window.Speedometer = { speed: state.speed, rpm: state.rpm };
    const hud = typeof window.getInterface === 'function' ? window.getInterface('Hud') : null;
    if (hud) {
      try {
        hud.info.health = state.health;
        hud.info.armour = state.armour;
        hud.speedometer.fuel = Math.floor(state.fuel);
        hud.speedometer.maxFuel = state.maxFuel;
        const gearLabel = state.reverse ? 'R' : 'D' + Math.max(1, Math.min(6, Math.ceil((state.speed || 1) / 42)));
        hud.speedometer.tachometer.rpm = state.rpm;
        hud.setTachometerData && hud.setTachometerData(state.rpm, state.maxRpm, gearLabel, 6);
      } catch (_e) {}
    }
    syncCohtmlBindings();
    pushTelemetryToServer();
  }

  function setModEnabled(enabled) {
    state.modEnabled = Boolean(enabled);
    document.querySelectorAll('link[data-wb-mod]').forEach((el) => {
      el.disabled = !state.modEnabled;
    });
    if (window.__hassleMod && typeof window.__hassleMod.setEnabled === 'function') {
      window.__hassleMod.setEnabled(state.modEnabled);
    }
  }

  function waitForBootAndStart(attempts) {
    const ready = window.App && typeof window.getInterface === 'function' && window.getInterface('Hud');
    if (ready) {
      state.booted = true;
      fireHandlers('OnEngineInitialized', ['default', 'Windows', false]);
      fireHandlers('UpdateScreenInfo', [JSON.stringify({ width: 1920, height: 1080, dpi: 1 })]);
      seedBaseHud();
      seedChatLines();
      applyScene(state.scene);
      scheduleEventSync();
      postParent('wb:ready', { ok: true });
      return;
    }
    if (attempts > 60) {
      postParent('wb:log', { line: 'Timeout waiting for window.getInterface("Hud")' });
      postParent('wb:ready', { ok: false });
      return;
    }
    setTimeout(() => waitForBootAndStart(attempts + 1), 150);
  }

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    const p = msg.payload || {};
    if (msg.type === 'wb:scene') applyScene(p.scene || 'driving');
    else if (msg.type === 'wb:telemetry') applyTelemetry(p);
    else if (msg.type === 'wb:chat') fireHandlers('ChatMessageAdded', [p.text || '', p.color || 'FFFFFF']);
    else if (msg.type === 'wb:mod') setModEnabled(p.enabled);
    else if (msg.type === 'wb:apex-settings') {
      showSpeedo(true);
      if (window.ApexPhoneApp && typeof window.ApexPhoneApp.open === 'function') {
        window.ApexPhoneApp.open('design');
      } else if (typeof window.openApexSettings === 'function') {
        window.openApexSettings('design');
      }
    } else if (msg.type === 'wb:world-menu') {
      if (window.ApexWorldMenu && typeof window.ApexWorldMenu.toggle === 'function') {
        window.ApexWorldMenu.toggle();
      }
    } else if (msg.type === 'wb:open-plugin') {
      showSpeedo(true);
      if (window.ApexPlugins && typeof window.ApexPlugins.openPlugin === 'function' && p.id) {
        window.ApexPlugins.openPlugin(p.id);
      }
    } else if (msg.type === 'wb:apex-compare') {
      if (window.ApexStore && typeof window.ApexStore.toggleCompare === 'function') {
        window.ApexStore.toggleCompare();
      }
    }
    else if (msg.type === 'wb:trigger') {
      let args = [];
      const raw = (p.payload || '').trim();
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          args = Array.isArray(parsed) ? parsed : [parsed];
        } catch (_e) { args = [raw]; }
      }
      if (p.name) fireHandlers(p.name, args);
    }
  });

  window.__workbench = {
    engine,
    state,
    applyScene,
    applyTelemetry,
    setModEnabled,
    getEvents: () => Array.from(handlers.keys()).sort(),
    trigger: (name, ...args) => fireHandlers(name, args),
  };

  setInterval(syncCohtmlBindings, 200);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => waitForBootAndStart(0), { once: true });
  } else {
    waitForBootAndStart(0);
  }
})();
