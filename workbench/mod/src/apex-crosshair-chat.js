/* APEX v2 — Custom Crosshair + Minimal Chat Styling + /apex & /sborka Chat Command */
(function () {
  if (window.ApexCrosshair) return;

  const store = window.ApexStore;
  if (!store) return;

  let el = null;

  function render() {
    if (!document.body) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'apex-crosshair';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    }

    const cfg = store.get();
    const visible = cfg.enabled && cfg.crosshairEnabled && !store.isComparing() && !store.isAnyModalOpen();
    if (!visible) {
      el.hidden = true;
      return;
    }

    el.hidden = false;
    const size = Math.max(2, Math.min(28, Number(cfg.crosshairSize) || 7));
    const thick = Math.max(1, Math.min(6, Number(cfg.crosshairThickness) || 2));
    const gap = Math.max(0, Math.min(18, Number(cfg.crosshairGap) || 4));
    const color = cfg.crosshairColor || '#F8FAFC';
    const outline = cfg.crosshairOutline ? 'stroke:rgba(0,0,0,0.88);stroke-width:1.4px;paint-order:stroke fill;' : '';

    const c = 40;
    let svgBody = '';
    if (cfg.crosshairShape === 'dot' || cfg.crosshairShape === 'cross_dot') {
      const r = Math.max(1.5, thick * 0.85);
      svgBody += `<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="${color}" style="${outline}"/>`;
    }
    if (cfg.crosshairShape === 'cross' || cfg.crosshairShape === 'cross_dot') {
      const h = thick / 2;
      svgBody += `<rect x="${c - h}" y="${c - gap - size}" width="${thick}" height="${size}" rx="0.5" fill="${color}" style="${outline}"/>`;
      svgBody += `<rect x="${c - h}" y="${c + gap}" width="${thick}" height="${size}" rx="0.5" fill="${color}" style="${outline}"/>`;
      svgBody += `<rect x="${c - gap - size}" y="${c - h}" width="${size}" height="${thick}" rx="0.5" fill="${color}" style="${outline}"/>`;
      svgBody += `<rect x="${c + gap}" y="${c - h}" width="${size}" height="${thick}" rx="0.5" fill="${color}" style="${outline}"/>`;
    }
    if (cfg.crosshairShape === 'ring') {
      const r = gap + size * 0.65;
      if (cfg.crosshairOutline) {
        svgBody += `<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="rgba(0,0,0,0.85)" stroke-width="${thick + 2}"/>`;
      }
      svgBody += `<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${thick}"/>`;
      svgBody += `<circle cx="${c}" cy="${c}" r="1.4" fill="${color}"/>`;
    }

    el.innerHTML = `<svg viewBox="0 0 80 80" width="80" height="80">${svgBody}</svg>`;
  }

  function start() {
    render();
    store.subscribe(render);
    setInterval(render, 250);
  }

  window.ApexCrosshair = { render, start };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
