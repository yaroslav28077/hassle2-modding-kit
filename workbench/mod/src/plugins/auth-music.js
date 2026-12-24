/* APEX Plugin — Фоновая музыка экрана входа (uses extracted playlist-0..2.mp3) */
(function () {
  if (!window.ApexPlugins) return;

  const VOL_KEY = 'apex_auth_music_vol_v1';
  const TRACKS = [
    { file: './sounds/hassle_mod/playlist-0.mp3', title: 'GTA VI Theme' },
    { file: './sounds/hassle_mod/playlist-1.mp3', title: 'Flower in a Hurricane' },
    { file: './sounds/hassle_mod/playlist-2.mp3', title: 'Blood in Your Eyes' },
  ];

  let audio = null;
  let pillEl = null;
  let idx = 0;
  let muted = false;
  let volume = 30;
  let active = false;

  try {
    const saved = Number(localStorage.getItem(VOL_KEY));
    if (Number.isFinite(saved)) volume = Math.max(0, Math.min(100, saved));
  } catch (_e) {}

  function isAuthOpen() {
    try {
      if (typeof window.getInterfaceStatus === 'function' && window.getInterfaceStatus('Authorization')) return true;
    } catch (_e) {}
    return Boolean(document.querySelector('.authorization, .authorization-wrapper'));
  }

  function ensureAudio() {
    if (!audio) {
      audio = new Audio();
      audio.volume = muted ? 0 : volume / 100;
      audio.addEventListener('ended', () => nextTrack());
    }
    return audio;
  }

  function playCurrent() {
    if (!active) return;
    const a = ensureAudio();
    const tr = TRACKS[idx % TRACKS.length];
    if (!a.src.endsWith(tr.file.replace('./', ''))) {
      a.src = tr.file;
    }
    a.volume = muted ? 0 : volume / 100;
    a.play().catch(() => {
      // Browser autoplay policy: user can click Play in the floating pill
    });
    updatePill();
  }

  function stop() {
    active = false;
    if (audio) {
      try { audio.pause(); } catch (_e) {}
    }
    if (pillEl) pillEl.hidden = true;
  }

  function nextTrack() {
    idx = (idx + 1) % TRACKS.length;
    if (audio) audio.src = '';
    playCurrent();
  }

  const SVG_NOTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16.5" cy="16" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  const SVG_MUTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5zM16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l8.5 6L6 18V6zM17 6v12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function mountPill() {
    if (pillEl && document.body && document.body.contains(pillEl)) return pillEl;
    if (!document.body) return null;

    pillEl = document.createElement('aside');
    pillEl.id = 'apex-auth-music';
    pillEl.setAttribute('aria-label', 'Фоновая музыка');
    pillEl.hidden = true;
    pillEl.innerHTML = `
      <button type="button" class="ax-am-btn" data-am="toggle" title="Пауза / Звук" aria-label="Пауза или звук">${SVG_NOTE}</button>
      <div class="ax-am-meta">
        <span class="ax-am-title" data-am="title">GTA VI Theme</span>
        <span class="ax-am-idx" data-am="idx">1/3</span>
      </div>
      <input type="range" class="ax-am-vol" data-am="vol" min="0" max="100" step="5" value="${volume}" aria-label="Громкость музыки">
      <button type="button" class="ax-am-btn" data-am="next" title="Следующий трек" aria-label="Следующий трек">${SVG_NEXT}</button>
    `;
    document.body.appendChild(pillEl);

    pillEl.querySelector('[data-am="toggle"]').addEventListener('click', () => {
      const a = ensureAudio();
      if (a.paused && !muted) {
        a.play().catch(() => {});
      } else {
        muted = !muted;
        a.volume = muted ? 0 : volume / 100;
      }
      updatePill();
    });
    pillEl.querySelector('[data-am="next"]').addEventListener('click', nextTrack);
    pillEl.querySelector('[data-am="vol"]').addEventListener('input', (e) => {
      volume = Number(e.target.value);
      muted = volume === 0;
      try { localStorage.setItem(VOL_KEY, String(volume)); } catch (_e) {}
      if (audio) audio.volume = volume / 100;
      updatePill();
    });
    return pillEl;
  }

  function updatePill() {
    const el = mountPill();
    if (!el) return;
    const tr = TRACKS[idx % TRACKS.length];
    el.querySelector('[data-am="title"]').textContent = tr.title;
    el.querySelector('[data-am="idx"]').textContent = `${(idx % TRACKS.length) + 1}/${TRACKS.length}`;
    const btn = el.querySelector('[data-am="toggle"]');
    btn.classList.toggle('is-muted', muted);
    btn.innerHTML = muted ? SVG_MUTE : SVG_NOTE;
  }

  function tick(api) {
    const enabled = api.isEnabled('authMusic') && api.store.get().enabled;
    const show = enabled && isAuthOpen();
    if (show && !active) {
      active = true;
      const el = mountPill();
      if (el) el.hidden = false;
      playCurrent();
    } else if (!show && active) {
      stop();
    }
  }

  window.ApexPlugins.register({
    id: 'authMusic',
    name: 'Музыка входа',
    title: 'Фоновая музыка входа',
    description: '3 трека на экране авторизации (с громкостью)',
    enabledByDefault: true,

    onInit(api) {
      setInterval(() => tick(api), 350);
    },
    onToggle(enabled) {
      if (!enabled) stop();
    },
  });
})();
