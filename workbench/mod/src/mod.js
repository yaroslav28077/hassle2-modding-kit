/* APEX v3 — Mod Entry Point (Core + Full A-to-Z Plugin Suite)
 * Works both in Studio dev mode (loads sibling modules from /__mod/)
 * and in bundled UE5 _P.pak mode (where build_pak.py concatenates all modules).
 */
(function () {
  if (window.__hassleMod && window.__hassleMod.apexReady) return;

  const MODULES = [
    'apex-store.js',
    'apex-plugins.js',
    'apex-hud.js',
    'apex-speedometer.js',
    'apex-crosshair-chat.js',
    'apex-phone-app.js',
    'plugins/login-screen.js',
    'plugins/cab-settings.js',
    'plugins/phone-market.js',
    'plugins/dragy.js',
    'plugins/resale-calc.js',
    'plugins/radio.js',
    'plugins/auth-music.js',
    'plugins/world-menu.js',
    'plugins/map-3d.js',
  ];

  function loadScript(src) {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = src + '?t=' + Date.now();
      s.async = false;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });
  }

  async function boot() {
    if (!window.ApexStore) {
      const base = (document.currentScript && document.currentScript.src)
        ? document.currentScript.src.replace(/[^/]*(\?.*)?$/, '')
        : '/__mod/';
      for (const file of MODULES) {
        await loadScript(base + file);
      }
    }

    if (window.ApexStore) {
      window.ApexStore.apply();
    }

    window.__hassleMod = {
      apexReady: true,
      version: '3.0.0-apex-full',
      setEnabled(flag) {
        if (window.ApexStore) window.ApexStore.update({ enabled: Boolean(flag) });
      },
      openSettings(tab) {
        if (window.ApexPhoneApp) window.ApexPhoneApp.open(tab);
      },
      openPlugin(id) {
        if (window.ApexPlugins) window.ApexPlugins.openPlugin(id);
      },
      toggleWorldMenu() {
        if (window.ApexWorldMenu) window.ApexWorldMenu.toggle();
      },
      toggleCompare() {
        return window.ApexStore ? window.ApexStore.toggleCompare() : false;
      },
    };
  }

  boot();
})();
