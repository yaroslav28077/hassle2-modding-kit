/* APEX Plugin — Калькулятор перекупа (Resale profit & margin calculator) */
(function () {
  if (!window.ApexPlugins) return;

  const DEALS_KEY = 'apex_resale_v1';
  const ICON_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
      `<rect width="96" height="96" rx="22" fill="#0F1724"/>` +
      `<rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="rgba(245,158,11,0.45)" stroke-width="2.5"/>` +
      `<rect x="22" y="18" width="52" height="60" rx="10" fill="none" stroke="#F8FAFC" stroke-width="4.5"/>` +
      `<rect x="30" y="26" width="36" height="14" rx="4" fill="#F59E0B"/>` +
      `<circle cx="35" cy="52" r="4" fill="#F8FAFC"/><circle cx="48" cy="52" r="4" fill="#F8FAFC"/><circle cx="61" cy="52" r="4" fill="#F59E0B"/>` +
      `<circle cx="35" cy="66" r="4" fill="#F8FAFC"/><circle cx="48" cy="66" r="4" fill="#F8FAFC"/><circle cx="61" cy="66" r="4" fill="#F59E0B"/>` +
    `</svg>`;

  function fmtRub(v) {
    const sign = v < 0 ? '−' : '';
    const n = Math.round(Math.abs(v));
    return sign + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽';
  }

  function loadDeals() {
    try {
      const r = JSON.parse(localStorage.getItem(DEALS_KEY) || '[]');
      return Array.isArray(r) ? r.slice(0, 12) : [];
    } catch (_e) {
      return [];
    }
  }

  function saveDeals(list) {
    try {
      localStorage.setItem(DEALS_KEY, JSON.stringify(list.slice(0, 12)));
    } catch (_e) {}
  }

  window.ApexPlugins.register({
    id: 'resale',
    name: 'Перекуп',
    title: 'Калькулятор перекупа',
    description: 'Расчёт прибыли, комиссии и ROI со сделок',
    command: '/calc',
    iconSvg: ICON_SVG,
    enabledByDefault: true,

    renderPhoneScreen(container, api) {
      const h = api.h;
      let deals = loadDeals();

      const resCard = h('div', 'ap-calc-result');
      const profitLbl = h('span', 'ap-calc-rlbl', 'Чистая прибыль');
      const profitVal = h('div', 'ap-calc-rval', '0 ₽');
      const roiPill = h('span', 'ap-calc-roi', 'ROI 0%');
      resCard.appendChild(profitLbl);
      resCard.appendChild(profitVal);
      resCard.appendChild(roiPill);

      const formCard = h('div', 'ap-card');
      function mkInput(label, placeholder, val) {
        const row = h('label', 'ap-row ap-calc-row');
        row.appendChild(h('span', 'ap-row-label', label));
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'ap-num-inp';
        inp.placeholder = placeholder;
        inp.value = String(val);
        inp.min = '0';
        row.appendChild(inp);
        formCard.appendChild(row);
        return inp;
      }

      const inpBuy = mkInput('Покупка (₽)', '1500000', 1500000);
      const inpTune = mkInput('Тюнинг / ремонт (₽)', '120000', 120000);
      const inpFee = mkInput('Комиссия (%)', '5', 5);
      const inpSell = mkInput('Продажа (₽)', '1950000', 1950000);

      const btnRow = h('div', 'ap-dragy-actions');
      const btnSave = h('button', 'ap-primary-btn', 'Сохранить сделку');
      btnSave.type = 'button';
      const btnClear = h('button', 'ap-ghost-btn', 'Очистить');
      btnClear.type = 'button';
      btnRow.appendChild(btnSave);
      btnRow.appendChild(btnClear);

      const histGroup = h('div', 'ap-group');
      const totalTitle = h('div', 'ap-group-title', 'Сделки · Итого: 0 ₽');
      const histCard = h('div', 'ap-card');
      histGroup.appendChild(totalTitle);
      histGroup.appendChild(histCard);

      container.appendChild(resCard);
      container.appendChild(formCard);
      container.appendChild(btnRow);
      container.appendChild(histGroup);

      function calc() {
        const buy = Math.max(0, Number(inpBuy.value) || 0);
        const tune = Math.max(0, Number(inpTune.value) || 0);
        const feePct = Math.max(0, Math.min(50, Number(inpFee.value) || 0));
        const sell = Math.max(0, Number(inpSell.value) || 0);
        const invested = buy + tune;
        const netSell = sell * (1 - feePct / 100);
        const profit = netSell - invested;
        const roi = invested > 0 ? (profit / invested) * 100 : 0;

        profitVal.textContent = fmtRub(profit);
        roiPill.textContent = `ROI ${roi >= 0 ? '+' : ''}${roi.toFixed(1)}%`;
        resCard.classList.toggle('is-neg', profit < 0);
        resCard.classList.toggle('is-pos', profit > 0);
        return { buy, tune, feePct, sell, profit, roi };
      }

      function renderDeals() {
        histCard.innerHTML = '';
        const total = deals.reduce((s, d) => s + (Number(d.profit) || 0), 0);
        totalTitle.textContent = `Сделки · Итого: ${fmtRub(total)}`;
        if (!deals.length) {
          histCard.appendChild(h('div', 'ap-row ap-empty', 'Нет сохранённых сделок.'));
          return;
        }
        deals.forEach((d) => {
          const row = h('div', 'ap-row ap-run-row');
          row.appendChild(h('span', 'ap-run-main', `${fmtRub(d.buy)} → ${fmtRub(d.sell)}`));
          const pr = h('span', 'ap-run-sub ' + (d.profit >= 0 ? 'is-pos' : 'is-neg'), fmtRub(d.profit));
          row.appendChild(pr);
          histCard.appendChild(row);
        });
      }

      [inpBuy, inpTune, inpFee, inpSell].forEach((i) => i.addEventListener('input', calc));
      btnSave.addEventListener('click', () => {
        const d = calc();
        if (d.buy <= 0 && d.sell <= 0) return;
        deals.unshift(d);
        deals = deals.slice(0, 12);
        saveDeals(deals);
        renderDeals();
      });
      btnClear.addEventListener('click', () => {
        deals = [];
        saveDeals(deals);
        renderDeals();
      });

      calc();
      renderDeals();
    },
  });
})();
