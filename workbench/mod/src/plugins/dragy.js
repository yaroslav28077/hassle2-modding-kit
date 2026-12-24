/* APEX Plugin — Dragy (0–60, 0–100, 100–200, 402 м acceleration timer) */
(function () {
  if (!window.ApexPlugins) return;

  const RUNS_KEY = 'apex_dragy_runs_v1';
  const ICON_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
      `<rect width="96" height="96" rx="22" fill="#0B1220"/>` +
      `<rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="rgba(52,211,153,0.45)" stroke-width="2.5"/>` +
      `<path d="M22 64 A30 30 0 1 1 74 64" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="7" stroke-linecap="round"/>` +
      `<path d="M22 64 A30 30 0 0 1 66 26" fill="none" stroke="#34D399" stroke-width="7" stroke-linecap="round"/>` +
      `<circle cx="48" cy="54" r="6" fill="#F8FAFC"/>` +
      `<path d="M48 54 L65 34" stroke="#F8FAFC" stroke-width="5" stroke-linecap="round"/>` +
    `</svg>`;

  function loadRuns() {
    try {
      const r = JSON.parse(localStorage.getItem(RUNS_KEY) || '[]');
      return Array.isArray(r) ? r.slice(0, 8) : [];
    } catch (_e) {
      return [];
    }
  }

  function saveRuns(runs) {
    try {
      localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(0, 8)));
    } catch (_e) {}
  }

  function fmt(sec) {
    return sec == null ? '—' : sec.toFixed(2) + ' с';
  }

  window.ApexPlugins.register({
    id: 'dragy',
    name: 'Dragy',
    title: 'Dragy — Замер разгона',
    description: 'Замер 0–60, 0–100, 100–200 км/ч и 402 м',
    command: '/dragy',
    iconSvg: ICON_SVG,
    enabledByDefault: true,

    renderPhoneScreen(container, api) {
      const h = api.h;
      let runs = loadRuns();

      let mode = 'idle'; // idle | armed | running | done
      let startTs = 0;
      let lastTs = 0;
      let distM = 0;
      let peakKmh = 0;
      let t60 = null;
      let t100 = null;
      let t200 = null;
      let t100Start = null;
      let t100to200 = null;
      let t402 = null;

      const hero = h('div', 'ap-dragy-hero');
      const statusBadge = h('span', 'ap-dragy-status', 'Готов к замеру');
      const spdVal = h('div', 'ap-dragy-speed', '0');
      const spdUnit = h('div', 'ap-dragy-unit', 'км/ч');
      hero.appendChild(statusBadge);
      hero.appendChild(spdVal);
      hero.appendChild(spdUnit);

      const grid = h('div', 'ap-dragy-grid');
      const mkCell = (lbl) => {
        const c = h('div', 'ap-dragy-cell');
        c.appendChild(h('span', 'ap-dragy-lbl', lbl));
        const v = h('strong', 'ap-dragy-val', '—');
        c.appendChild(v);
        grid.appendChild(c);
        return v;
      };
      const v60 = mkCell('0–60 км/ч');
      const v100 = mkCell('0–100 км/ч');
      const v100200 = mkCell('100–200 км/ч');
      const v402 = mkCell('1/4 мили (402 м)');
      const vDist = mkCell('Дистанция');
      const vPeak = mkCell('Макс. скорость');

      const actions = h('div', 'ap-dragy-actions');
      const btnArm = h('button', 'ap-primary-btn', 'Сброс / Старт');
      btnArm.type = 'button';
      const btnSave = h('button', 'ap-ghost-btn', 'Сохранить');
      btnSave.type = 'button';
      actions.appendChild(btnArm);
      actions.appendChild(btnSave);

      const histGroup = h('div', 'ap-group');
      const histHead = h('div', 'ap-group-head-row');
      histHead.appendChild(h('div', 'ap-group-title', 'Лучшие заезды'));
      const btnClear = h('button', 'ap-link-btn', 'Очистить');
      btnClear.type = 'button';
      histHead.appendChild(btnClear);
      const histCard = h('div', 'ap-card');
      histGroup.appendChild(histHead);
      histGroup.appendChild(histCard);

      container.appendChild(hero);
      container.appendChild(grid);
      container.appendChild(actions);
      container.appendChild(histGroup);

      function renderHistory() {
        histCard.innerHTML = '';
        if (!runs.length) {
          histCard.appendChild(h('div', 'ap-row ap-empty', 'Заездов пока нет. Разгонитесь с 0 км/ч.'));
          return;
        }
        runs.forEach((r) => {
          const row = h('div', 'ap-row ap-run-row');
          row.appendChild(h('span', 'ap-run-main', `0–100: ${fmt(r.t100)}`));
          row.appendChild(h('span', 'ap-run-sub', `402 м: ${fmt(r.t402)} · ${Math.round(r.peak)} км/ч`));
          histCard.appendChild(row);
        });
      }

      function resetRun() {
        mode = 'armed';
        startTs = 0;
        lastTs = performance.now();
        distM = 0;
        peakKmh = 0;
        t60 = t100 = t200 = t100Start = t100to200 = t402 = null;
        statusBadge.textContent = 'Ожидание старта…';
        statusBadge.className = 'ap-dragy-status is-armed';
        v60.textContent = v100.textContent = v100200.textContent = v402.textContent = '—';
        vDist.textContent = '0 м';
        vPeak.textContent = '0 км/ч';
      }

      btnArm.addEventListener('click', resetRun);
      btnSave.addEventListener('click', () => {
        if (t60 == null && t100 == null && peakKmh < 20) return;
        runs.unshift({ t60, t100, t100to200, t402, peak: peakKmh, ts: Date.now() });
        runs = runs.slice(0, 8);
        saveRuns(runs);
        renderHistory();
      });
      btnClear.addEventListener('click', () => {
        runs = [];
        saveRuns(runs);
        renderHistory();
      });

      resetRun();
      renderHistory();

      let timer = setInterval(() => {
        const now = performance.now();
        const dt = Math.min(0.15, (now - lastTs) / 1000);
        lastTs = now;
        const speed = Math.max(0, Number((window.Speedometer && window.Speedometer.speed) || 0));
        spdVal.textContent = String(Math.round(speed));

        if (mode === 'armed' && speed >= 2) {
          mode = 'running';
          startTs = now;
          statusBadge.textContent = 'Идёт замер';
          statusBadge.className = 'ap-dragy-status is-live';
        }

        if (mode === 'running') {
          const elapsed = (now - startTs) / 1000;
          distM += (speed / 3.6) * dt;
          if (speed > peakKmh) peakKmh = speed;

          if (t60 == null && speed >= 60) t60 = elapsed;
          if (t100 == null && speed >= 100) {
            t100 = elapsed;
            t100Start = elapsed;
          }
          if (t200 == null && speed >= 200) {
            t200 = elapsed;
            if (t100Start != null) t100to200 = elapsed - t100Start;
          }
          if (t402 == null && distM >= 402) {
            t402 = elapsed;
            mode = 'done';
            statusBadge.textContent = 'Финиш 402 м';
            statusBadge.className = 'ap-dragy-status is-done';
            runs.unshift({ t60, t100, t100to200, t402, peak: peakKmh, ts: Date.now() });
            runs = runs.slice(0, 8);
            saveRuns(runs);
            renderHistory();
          }

          v60.textContent = fmt(t60);
          v100.textContent = fmt(t100);
          v100200.textContent = fmt(t100to200);
          v402.textContent = fmt(t402);
          vDist.textContent = `${Math.round(distM)} м`;
          vPeak.textContent = `${Math.round(peakKmh)} км/ч`;
        }
      }, 30);

      return () => clearInterval(timer);
    },
  });
})();
