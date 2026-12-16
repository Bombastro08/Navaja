// Velocidad de vídeo: S más lento, D más rápido, R vuelve a 1x.
// Se carga en todos los marcos (también vídeos incrustados de YouTube, Vimeo…), por eso no usa core.js.
(() => {
  let on = false;
  let step = 0.25;
  let mode = 'fullscreen'; // 'fullscreen' = solo en pantalla completa · 'playing' = también si se está reproduciendo
  let rate = 1;
  let badge = null, badgeTimer = null;

  function load(d) {
    on = { video: true, ...(d.modules || {}) }.video !== false;
    step = d.videoStep || 0.25;
    mode = d.videoMode || 'fullscreen';
  }
  chrome.storage.local.get(['modules', 'videoStep', 'videoMode'], load);
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !(c.modules || c.videoStep || c.videoMode)) return;
    chrome.storage.local.get(['modules', 'videoStep', 'videoMode'], load);
  });

  const isTyping = (e) => {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    return !!(t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName || '')));
  };

  const visible = (v) => {
    const r = v.getBoundingClientRect();
    return r.width > 80 && r.height > 50 && r.bottom > 0 && r.top < innerHeight;
  };

  function targetVideo() {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) {
      if (fs instanceof HTMLVideoElement) return fs;
      const v = fs.querySelector('video');
      if (v) return v;
    }
    if (mode !== 'playing') return null;
    return [...document.querySelectorAll('video')].find((v) => !v.paused && visible(v)) || null;
  }

  function show(v) {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    // En pantalla completa solo se ve lo que está dentro del elemento a pantalla completa
    const parent = fs && !(fs instanceof HTMLVideoElement) ? fs : document.documentElement;
    if (fs instanceof HTMLVideoElement) return; // vídeo nativo a pantalla completa: no se puede dibujar encima
    if (!badge) {
      badge = document.createElement('div');
      badge.setAttribute('data-qol-ui', 'video');
      badge.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;padding:6px 12px;border-radius:10px;'
        + 'background:rgba(29,29,32,.9);color:#fff;font:700 18px system-ui,-apple-system,Segoe UI,sans-serif;transition:opacity .2s;opacity:0';
    }
    if (badge.parentNode !== parent) parent.appendChild(badge);
    const r = v.getBoundingClientRect();
    badge.style.left = Math.max(8, r.left + 12) + 'px';
    badge.style.top = Math.max(8, r.top + 12) + 'px';
    badge.textContent = `${rate.toFixed(2).replace(/\.?0+$/, '')}×`;
    badge.style.opacity = '1';
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => { badge.style.opacity = '0'; }, 900);
  }

  function onKey(e) {
    if (!on || e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return;
    const k = (e.key || '').toLowerCase();
    if (k !== 's' && k !== 'd' && k !== 'r') return;
    const v = targetVideo();
    if (!v) return; // sin vídeo a pantalla completa (o reproduciéndose): la tecla funciona como siempre
    e.preventDefault();
    e.stopPropagation();
    if (k === 's') rate -= step;
    if (k === 'd') rate += step;
    if (k === 'r') rate = 1;
    rate = Math.round(Math.min(16, Math.max(0.1, rate)) * 100) / 100;
    v.playbackRate = rate;
    show(v);
  }

  // Algunos reproductores vuelven a 1× al cambiar de vídeo: reaplicar la velocidad elegida
  function onPlay(e) {
    if (on && rate !== 1 && e.target instanceof HTMLVideoElement && e.target.playbackRate !== rate) e.target.playbackRate = rate;
  }

  addEventListener('keydown', onKey, true);
  document.addEventListener('play', onPlay, true);
})();
