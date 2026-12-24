/* APEX Plugin — Маркет / Каталог имущества (1,499 extracted photos via prop-index.json) */
(function () {
  if (!window.ApexPlugins) return;

  const CATS = [
    { id: 'houses', label: 'Дома' },
    { id: 'gardens', label: 'Огороды' },
    { id: 'garages', label: 'Гаражи' },
    { id: 'business', label: 'Бизнесы' },
    { id: 'entrances', label: 'Подъезды' },
    { id: 'stalls', label: 'Ларьки' },
  ];

  const ICON_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
      `<rect width="96" height="96" rx="22" fill="#101822"/>` +
      `<rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="rgba(34,211,238,0.45)" stroke-width="2.5"/>` +
      `<path d="M22 44L48 24L74 44V72H22V44Z" fill="none" stroke="#F8FAFC" stroke-width="4.5" stroke-linejoin="round"/>` +
      `<rect x="40" y="52" width="16" height="20" rx="3" fill="#22D3EE"/>` +
    `</svg>`;

  let propIndex = null;
  let loadPromise = null;

  function ensureIndex() {
    if (propIndex) return Promise.resolve(propIndex);
    if (!loadPromise) {
      loadPromise = fetch('./assets/prop-index.json', { cache: 'force-cache' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          propIndex = (d && d.props) || {};
          return propIndex;
        })
        .catch(() => {
          propIndex = {};
          return propIndex;
        });
    }
    return loadPromise;
  }

  window.ApexPlugins.register({
    id: 'market',
    name: 'Маркет',
    title: 'Каталог имущества',
    description: '1 499 фото домов, гаражей, бизнесов и огородов',
    command: '/market',
    iconSvg: ICON_SVG,
    enabledByDefault: true,

    renderPhoneScreen(container, api) {
      const h = api.h;
      let activeCat = 'houses';
      let query = '';
      let limit = 20;
      let selected = null;

      const wrap = h('div', 'ap-market-wrap');
      container.appendChild(wrap);

      function render() {
        wrap.innerHTML = '';
        if (!propIndex) {
          wrap.appendChild(h('div', 'ap-row ap-empty', 'Загрузка каталога…'));
          return;
        }

        if (selected) {
          const catMeta = CATS.find((c) => c.id === selected.cat) || CATS[0];
          const detail = h('div', 'ap-mkt-detail');
          const img = document.createElement('img');
          img.className = 'ap-mkt-detail-img';
          img.src = `./street/prop/${selected.cat}/${selected.id}.jpg`;
          img.alt = `${catMeta.label} #${selected.id}`;
          detail.appendChild(img);
          detail.appendChild(h('div', 'ap-mkt-detail-title', `${catMeta.label} · №${selected.id}`));
          const actions = h('div', 'ap-dragy-actions');
          const btnBack = h('button', 'ap-ghost-btn', 'К списку');
          btnBack.type = 'button';
          btnBack.addEventListener('click', () => { selected = null; render(); });
          const btnCalc = h('button', 'ap-primary-btn', 'В перекуп');
          btnCalc.type = 'button';
          btnCalc.addEventListener('click', () => api.openPlugin('resale'));
          actions.appendChild(btnBack);
          actions.appendChild(btnCalc);
          detail.appendChild(actions);
          wrap.appendChild(detail);
          return;
        }

        // Category strip
        const catRow = h('div', 'ap-mkt-cats');
        CATS.forEach((c) => {
          const b = h('button', 'ap-chip-btn' + (activeCat === c.id ? ' is-active' : ''), c.label);
          b.type = 'button';
          b.addEventListener('click', () => {
            activeCat = c.id;
            limit = 20;
            render();
          });
          catRow.appendChild(b);
        });
        wrap.appendChild(catRow);

        // Search by ID
        const search = document.createElement('input');
        search.type = 'text';
        search.className = 'ap-url-inp';
        search.placeholder = 'Поиск по номеру (напр. 12)…';
        search.value = query;
        search.addEventListener('input', () => {
          query = search.value.trim();
          limit = 20;
          renderGrid();
        });
        wrap.appendChild(search);

        const countLbl = h('div', 'ap-mkt-count', '');
        const grid = h('div', 'ap-mkt-grid');
        const moreBtn = h('button', 'ap-ghost-btn', 'Показать ещё');
        moreBtn.type = 'button';
        moreBtn.addEventListener('click', () => {
          limit += 20;
          renderGrid();
        });

        wrap.appendChild(countLbl);
        wrap.appendChild(grid);
        wrap.appendChild(moreBtn);

        function renderGrid() {
          const list = propIndex[activeCat] || [];
          const filtered = query ? list.filter((id) => String(id).includes(query)) : list;
          countLbl.textContent = `Объектов: ${filtered.length}`;
          grid.innerHTML = '';

          const slice = filtered.slice(0, limit);
          if (!slice.length) {
            grid.appendChild(h('div', 'ap-row ap-empty', 'Ничего не найдено.'));
            moreBtn.hidden = true;
            return;
          }

          slice.forEach((id) => {
            const card = h('button', 'ap-mkt-card');
            card.type = 'button';
            const img = document.createElement('img');
            img.loading = 'lazy';
            img.src = `./street/prop/${activeCat}/${id}.jpg`;
            img.alt = `#${id}`;
            card.appendChild(img);
            card.appendChild(h('span', 'ap-mkt-id', `№${id}`));
            card.addEventListener('click', () => {
              selected = { cat: activeCat, id };
              render();
            });
            grid.appendChild(card);
          });
          moreBtn.hidden = filtered.length <= limit;
        }

        renderGrid();
      }

      render();
      ensureIndex().then(render);
    },
  });
})();
