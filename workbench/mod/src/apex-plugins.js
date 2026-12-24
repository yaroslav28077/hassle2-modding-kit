/* APEX v2 — Modular Plugin Registry, Phone Icon Grid, & Command Router */
(function () {
  if (window.ApexPlugins) return;

  const store = window.ApexStore;
  if (!store) return;

  const registry = new Map();
  const order = [];
  let activePluginId = null;
  let pluginScreenEl = null;
  let activeCleanup = null;
  let wallStyleEl = null;

  function h(tag, cls, html) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html != null) node.innerHTML = html;
    return node;
  }

  function isEnabled(id) {
    const cfg = store.get();
    const map = cfg.plugins || {};
    if (id === 'apex') return true;
    const def = registry.get(id);
    if (Object.prototype.hasOwnProperty.call(map, id)) return Boolean(map[id]);
    return def ? def.enabledByDefault !== false : true;
  }

  function setEnabled(id, flag) {
    const boolFlag = Boolean(flag);
    store.update({ plugins: { [id]: boolFlag } });
    const def = registry.get(id);
    if (def && typeof def.onToggle === 'function') {
      try { def.onToggle(boolFlag); } catch (_e) {}
    }
    if (!boolFlag && activePluginId === id) {
      closePluginScreen();
    }
    syncPhoneIcons();
  }

  function applyWallpaper() {
    const cfg = store.get();
    const id = cfg.wallpaper || 'stock';
    if (!wallStyleEl) {
      wallStyleEl = document.createElement('style');
      wallStyleEl.id = 'apex-wallpaper-style';
      (document.head || document.documentElement).appendChild(wallStyleEl);
    }
    if (id === 'stock' || !/^w[1-8]$/.test(id)) {
      wallStyleEl.textContent = '';
      return;
    }
    const url = `./street/wall/${id}.jpg`;
    wallStyleEl.textContent = `.phone-main-screen__wallpaper { background-image: url('${url}') !important; background-size: cover !important; background-position: center !important; }`;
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

  function ensurePluginScreen() {
    const host = document.querySelector('.phone__screen');
    if (!host) return null;
    if (pluginScreenEl && host.contains(pluginScreenEl)) return pluginScreenEl;
    if (pluginScreenEl && pluginScreenEl.parentElement) {
      pluginScreenEl.parentElement.removeChild(pluginScreenEl);
    }
    pluginScreenEl = h('div', 'apex-phone-screen apex-plugin-screen');
    pluginScreenEl.id = 'apex-plugin-screen';
    pluginScreenEl.setAttribute('role', 'dialog');
    pluginScreenEl.hidden = true;
    host.appendChild(pluginScreenEl);
    return pluginScreenEl;
  }

  function closePluginScreen() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_e) {}
      activeCleanup = null;
    }
    activePluginId = null;
    if (pluginScreenEl) {
      pluginScreenEl.hidden = true;
      pluginScreenEl.innerHTML = '';
    }
  }

  const SVG_BACK = '<svg class="ap-ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function renderPluginScreen() {
    if (!activePluginId) return;
    const def = registry.get(activePluginId);
    if (!def || typeof def.renderPhoneScreen !== 'function') return;

    // Close main APEX settings overlay if it happens to be open
    if (window.ApexPhoneApp && typeof window.ApexPhoneApp.close === 'function') {
      window.ApexPhoneApp.close();
    }

    const el = ensurePluginScreen();
    if (!el) return;

    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_e) {}
      activeCleanup = null;
    }

    el.setAttribute('aria-label', def.name);
    el.innerHTML = '';
    el.hidden = false;

    const header = h('header', 'ap-nav');
    const backBtn = h('button', 'ap-nav-back', `${SVG_BACK}<span>Назад</span>`);
    backBtn.type = 'button';
    backBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closePluginScreen();
    });
    const title = h('div', 'ap-nav-title', def.name);
    const badge = h('div', 'ap-nav-spacer', '');
    header.appendChild(backBtn);
    header.appendChild(title);
    header.appendChild(badge);
    el.appendChild(header);

    const body = h('div', 'ap-scroll ap-plugin-body');
    el.appendChild(body);

    const cleanup = def.renderPhoneScreen(body, api);
    if (typeof cleanup === 'function') activeCleanup = cleanup;
  }

  function openPlugin(id) {
    const def = registry.get(id);
    if (!def) return;
    if (def.onOpen && typeof def.onOpen === 'function') {
      def.onOpen(api);
      return;
    }
    if (!def.renderPhoneScreen) return;
    if (!isEnabled(id)) setEnabled(id, true);

    activePluginId = id;
    if (!isPhoneOpen() && typeof window.openInterface === 'function') {
      try {
        Promise.resolve(window.openInterface('Phone')).then(() => {
          setTimeout(renderPluginScreen, 60);
          setTimeout(renderPluginScreen, 180);
        });
        return;
      } catch (_e) {}
    }
    renderPluginScreen();
  }

  function syncPhoneIcons() {
    const rows = document.querySelectorAll('.phone-main-screen__apps-row');
    if (!rows.length) return;
    const container = rows[0].parentElement;
    if (!container) return;

    // Remove icons for disabled plugins
    container.querySelectorAll('[data-apex-app]').forEach((node) => {
      const id = node.getAttribute('data-apex-app');
      if (id !== 'settings' && !isEnabled(id)) {
        node.remove();
      }
    });

    // Clean up empty injected rows
    container.querySelectorAll('.apex-phone-row').forEach((r) => {
      if (r.children.length === 0) r.remove();
    });

    const wanted = [];
    if (window.__apexSettingsIconDef) wanted.push(window.__apexSettingsIconDef);
    for (const id of order) {
      const def = registry.get(id);
      if (def && def.iconSvg && isEnabled(id)) {
        wanted.push({
          key: id,
          label: def.name,
          title: def.title || def.name,
          iconSvg: def.iconSvg,
          onClick: () => openPlugin(id),
        });
      }
    }

    for (const item of wanted) {
      if (container.querySelector(`[data-apex-app="${item.key}"]`)) continue;

      const allRows = Array.from(container.querySelectorAll('.phone-main-screen__apps-row'));
      let targetRow = null;
      for (const r of allRows) {
        if (r.children.length < 5) {
          targetRow = r;
          break;
        }
      }
      if (!targetRow) {
        targetRow = document.createElement('div');
        targetRow.className = 'phone-main-screen__apps-row apex-phone-row';
        // Stock apps-container uses flex-direction: column-reverse, so appendChild adds a row visually at the top
        container.appendChild(targetRow);
      }

      const app = document.createElement('div');
      app.className = 'phone-main-screen__app apex-phone-app';
      app.setAttribute('data-apex-app', item.key);
      app.setAttribute('role', 'button');
      app.setAttribute('tabindex', '0');
      app.setAttribute('aria-label', item.title);
      app.setAttribute('title', item.title);
      app.innerHTML = `
        <div class="phone-main-screen__app-img apex-phone-app__img" style="background-image:url('data:image/svg+xml,${encodeURIComponent(item.iconSvg)}')"></div>
        <span class="apex-phone-app__label">${item.label}</span>
      `;
      const handler = (e) => {
        e.preventDefault();
        e.stopPropagation();
        item.onClick();
      };
      app.addEventListener('click', handler);
      app.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') handler(e);
      });
      targetRow.appendChild(app);
    }
  }

  function register(def) {
    if (!def || !def.id || registry.has(def.id)) return;
    registry.set(def.id, def);
    order.push(def.id);
    if (typeof def.onInit === 'function') {
      try { def.onInit(api); } catch (err) { console.error('[apex-plugin] init error:', def.id, err); }
    }
    syncPhoneIcons();
  }

  function list() {
    return order.map((id) => registry.get(id)).filter(Boolean);
  }

  function handleCommand(raw) {
    const cmd = (raw || '').trim().toLowerCase();
    if (!cmd.startsWith('/')) return false;
    if (cmd === '/apex' || cmd === '/sborka') {
      closePluginScreen();
      if (window.ApexPhoneApp && typeof window.ApexPhoneApp.open === 'function') {
        window.ApexPhoneApp.open('design');
      }
      return true;
    }
    for (const id of order) {
      const def = registry.get(id);
      const cmds = Array.isArray(def.commands) ? def.commands : (def.command ? [def.command] : []);
      if (cmds.some((c) => c.toLowerCase() === cmd)) {
        openPlugin(id);
        return true;
      }
    }
    return false;
  }

  const api = {
    store,
    h,
    register,
    list,
    isEnabled,
    setEnabled,
    openPlugin,
    closePluginScreen,
    syncPhoneIcons,
    applyWallpaper,
    handleCommand,
    registerSettingsIcon(def) {
      window.__apexSettingsIconDef = def;
      syncPhoneIcons();
    },
  };

  let scheduled = false;
  function scheduleCheck() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      syncPhoneIcons();
      if (activePluginId && document.querySelector('.phone__screen')) {
        if (!pluginScreenEl || !document.querySelector('.phone__screen').contains(pluginScreenEl)) {
          renderPluginScreen();
        }
      }
    });
  }

  function start() {
    applyWallpaper();
    syncPhoneIcons();
    store.subscribe(() => {
      applyWallpaper();
      syncPhoneIcons();
    });

    const obs = new MutationObserver(scheduleCheck);
    obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
    setInterval(syncPhoneIcons, 700);

    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && activePluginId) {
          e.preventDefault();
          e.stopPropagation();
          closePluginScreen();
          return;
        }
        if (e.key !== 'Enter') return;
        const target = e.target;
        if (!target || target.tagName !== 'INPUT') return;
        if (!target.closest('#radmir-chat, .hassle-chat')) return;
        if (handleCommand(target.value)) {
          e.preventDefault();
          e.stopPropagation();
          target.value = '';
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
      },
      true
    );
  }

  window.ApexPlugins = api;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
