/* APEX Plugin — Магнитола / Радио (Streaming radio player inside Phone) */
(function () {
  if (!window.ApexPlugins) return;

  const STATE_KEY = 'apex_radio_v1';
  const ICON_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
      `<rect width="96" height="96" rx="22" fill="#13111E"/>` +
      `<rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="rgba(96,165,250,0.45)" stroke-width="2.5"/>` +
      `<rect x="18" y="34" width="60" height="40" rx="10" fill="none" stroke="#F8FAFC" stroke-width="4.5"/>` +
      `<path d="M28 34 L62 18" stroke="#60A5FA" stroke-width="4.5" stroke-linecap="round"/>` +
      `<circle cx="36" cy="54" r="10" fill="none" stroke="#60A5FA" stroke-width="4"/>` +
      `<path d="M54 48 H68 M54 56 H68 M54 64 H64" stroke="#F8FAFC" stroke-width="3.5" stroke-linecap="round"/>` +
    `</svg>`;

  const STATIONS = [
    { id: 'local0', name: 'APEX Intro Mix', genre: 'Локальный · GTA VI', url: './sounds/hassle_mod/playlist-0.mp3' },
    { id: 'europa', name: 'Europa Plus', genre: 'Pop / Hits', url: 'https://ep256.hostingradio.ru:8052/europaplus256.mp3' },
    { id: 'record', name: 'Radio Record', genre: 'EDM / Club', url: 'https://radiorecord.hostingradio.ru/rr_main96.aacp' },
    { id: 'dfm', name: 'DFM', genre: 'Dance', url: 'https://dfm.hostingradio.ru/dfm96.aacp' },
    { id: 'lofi', name: 'Lo-Fi Chill', genre: 'Chill / Focus', url: 'https://streams.fluxfm.de/Chillhop/mp3-320/streams.fluxfm.de/' },
  ];

  let audio = null;
  let playing = false;
  let activeId = 'local0';
  let customUrl = '';
  let volume = 45;
  let statusText = 'Пауза';

  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
    if (saved.activeId) activeId = saved.activeId;
    if (typeof saved.customUrl === 'string') customUrl = saved.customUrl;
    if (Number.isFinite(Number(saved.volume))) volume = Math.max(0, Math.min(100, Number(saved.volume)));
  } catch (_e) {}

  function persist() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({ activeId, customUrl, volume }));
    } catch (_e) {}
  }

  function ensureAudio() {
    if (!audio) {
      audio = new Audio();
      audio.preload = 'none';
      audio.volume = volume / 100;
    }
    return audio;
  }

  function stopPlayback() {
    playing = false;
    statusText = 'Пауза';
    if (audio) {
      try { audio.pause(); audio.src = ''; } catch (_e) {}
    }
  }

  function startPlayback(url, onStatus) {
    const a = ensureAudio();
    a.volume = volume / 100;
    a.src = url;
    playing = true;
    statusText = 'Буферизация…';
    if (onStatus) onStatus(statusText, true);

    a.onplaying = () => { statusText = 'Играет'; if (onStatus) onStatus(statusText, true); };
    a.onerror = () => { playing = false; statusText = 'Не удалось открыть поток'; if (onStatus) onStatus(statusText, false); };
    a.play().catch(() => {
      playing = false;
      statusText = 'Нажмите Play ещё раз';
      if (onStatus) onStatus(statusText, false);
    });
  }

  window.ApexPlugins.register({
    id: 'radio',
    name: 'Магнитола',
    title: 'Магнитола / Радио',
    description: 'Онлайн-радиостанции и свой поток',
    command: '/radio',
    iconSvg: ICON_SVG,
    enabledByDefault: true,

    onToggle(enabled) {
      if (!enabled) stopPlayback();
    },

    renderPhoneScreen(container, api) {
      const h = api.h;

      const curStation = STATIONS.find((s) => s.id === activeId) || STATIONS[0];
      const np = h('div', 'ap-radio-np');
      const npStatus = h('span', 'ap-dragy-status' + (playing ? ' is-live' : ''), statusText);
      const npName = h('div', 'ap-radio-name', activeId === 'custom' ? 'Свой поток' : curStation.name);
      const npGenre = h('div', 'ap-radio-genre', activeId === 'custom' ? (customUrl || 'Укажите ссылку ниже') : curStation.genre);
      const playBtn = h('button', 'ap-primary-btn ap-radio-play', playing ? 'Стоп' : 'Играть');
      playBtn.type = 'button';
      np.appendChild(npStatus);
      np.appendChild(npName);
      np.appendChild(npGenre);
      np.appendChild(playBtn);

      const updateUi = (txt, isLive) => {
        npStatus.textContent = txt;
        npStatus.className = 'ap-dragy-status' + (isLive ? ' is-live' : '');
        playBtn.textContent = isLive ? 'Стоп' : 'Играть';
      };

      const volGroup = h('div', 'ap-group');
      const volCard = h('div', 'ap-card');
      const volRow = h('div', 'ap-row ap-row-slider');
      const vh = h('div', 'ap-slider-head');
      vh.appendChild(h('span', 'ap-row-label', 'Громкость'));
      const vOut = h('output', 'ap-slider-val', `${volume}%`);
      vh.appendChild(vOut);
      const vRange = document.createElement('input');
      vRange.type = 'range';
      vRange.className = 'ap-range';
      vRange.min = '0'; vRange.max = '100'; vRange.step = '5'; vRange.value = String(volume);
      vRange.addEventListener('input', () => {
        volume = Number(vRange.value);
        vOut.textContent = `${volume}%`;
        if (audio) audio.volume = volume / 100;
        persist();
      });
      volRow.appendChild(vh);
      volRow.appendChild(vRange);
      volCard.appendChild(volRow);
      volGroup.appendChild(volCard);

      const stGroup = h('div', 'ap-group');
      stGroup.appendChild(h('div', 'ap-group-title', 'Станции'));
      const stCard = h('div', 'ap-card');

      const renderStations = () => {
        stCard.innerHTML = '';
        STATIONS.forEach((st) => {
          const btn = h('button', 'ap-row ap-station-row' + (activeId === st.id ? ' is-active' : ''));
          btn.type = 'button';
          btn.innerHTML = `<div class="ap-row-text"><span class="ap-row-label">${st.name}</span><span class="ap-row-sub">${st.genre}</span></div><span class="ap-station-dot"></span>`;
          btn.addEventListener('click', () => {
            activeId = st.id;
            npName.textContent = st.name;
            npGenre.textContent = st.genre;
            persist();
            renderStations();
            startPlayback(st.url, updateUi);
          });
          stCard.appendChild(btn);
        });
      };
      renderStations();
      stGroup.appendChild(stCard);

      const customGroup = h('div', 'ap-group');
      customGroup.appendChild(h('div', 'ap-group-title', 'Своя ссылка'));
      const customCard = h('div', 'ap-card');
      const customRow = h('div', 'ap-row ap-row-stack');
      const urlInp = document.createElement('input');
      urlInp.type = 'url';
      urlInp.className = 'ap-url-inp';
      urlInp.placeholder = 'https://example.com/stream.mp3';
      urlInp.value = customUrl;
      const playCustom = h('button', 'ap-ghost-btn', 'Включить ссылку');
      playCustom.type = 'button';
      playCustom.addEventListener('click', () => {
        customUrl = urlInp.value.trim();
        if (!customUrl) return;
        activeId = 'custom';
        npName.textContent = 'Свой поток';
        npGenre.textContent = customUrl;
        persist();
        renderStations();
        startPlayback(customUrl, updateUi);
      });
      customRow.appendChild(urlInp);
      customRow.appendChild(playCustom);
      customCard.appendChild(customRow);
      customGroup.appendChild(customCard);

      playBtn.addEventListener('click', () => {
        if (playing) {
          stopPlayback();
          updateUi('Пауза', false);
        } else {
          const url = activeId === 'custom' && customUrl ? customUrl : (STATIONS.find((s) => s.id === activeId) || STATIONS[0]).url;
          startPlayback(url, updateUi);
        }
      });

      container.appendChild(np);
      container.appendChild(volGroup);
      container.appendChild(stGroup);
      container.appendChild(customGroup);
    },
  });
})();
