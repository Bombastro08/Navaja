// Modo lectura: muestra solo el contenido principal de la página en una vista limpia.
(() => {
  let ui = null;
  let prefs = { size: 19, width: 720, theme: 'claro', font: 'serif' };
  chrome.storage.local.get('readerPrefs', (d) => { prefs = { ...prefs, ...(d.readerPrefs || {}) }; });

  const THEMES = {
    claro:  { bg: '#ffffff', fg: '#1f2328', muted: '#6b7280', link: '#0b57d0', bar: '#f3f4f6' },
    sepia:  { bg: '#f6efe2', fg: '#3b2f22', muted: '#7a6a55', link: '#8a4b14', bar: '#ece2cf' },
    oscuro: { bg: '#18181b', fg: '#e4e4e7', muted: '#a1a1aa', link: '#8ab4f8', bar: '#232327' },
  };

  const REMOVE = [
    'script', 'style', 'link', 'noscript', 'iframe', 'form', 'button', 'input', 'select', 'textarea',
    'nav', 'aside', 'footer', 'header nav', '[role="navigation"]', '[role="complementary"]', '[aria-hidden="true"]',
    '.navbox', '.mw-editsection', '.noprint', '.mw-jump-link', '.metadata', '.sistersitebox', '.vertical-navbox',
    '.share', '.social', '.newsletter', '.advert', '.ad', '.ads', '[class*="cookie"]', '[data-qol-ui]',
  ].join(',');

  function scoreOf(el) {
    let s = 0;
    for (const p of el.querySelectorAll(':scope > p, :scope > div > p')) s += Math.min(p.textContent.trim().length, 2000);
    return s;
  }

  function findMain() {
    const direct = document.querySelector('#mw-content-text .mw-parser-output, article, [role="main"], main, #content, .post-content, .entry-content, .article-body');
    let best = null, bestScore = 0;
    for (const el of document.querySelectorAll('article, main, section, div')) {
      const s = scoreOf(el);
      if (s > bestScore) { best = el; bestScore = s; }
    }
    if (direct && direct.textContent.trim().length > 500 && (!best || direct.contains(best))) return direct;
    return best || direct || document.body;
  }

  function buildContent() {
    const main = findMain();
    const clone = main.cloneNode(true);
    clone.querySelectorAll(REMOVE).forEach((n) => n.remove());
    clone.querySelectorAll('img').forEach((img) => {
      const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src');
      if (lazy) img.src = lazy;
      img.removeAttribute('width'); img.removeAttribute('height'); img.removeAttribute('style');
      if (img.src) img.src = new URL(img.getAttribute('src'), location.href).href;
    });
    clone.querySelectorAll('a[href]').forEach((a) => { a.href = new URL(a.getAttribute('href'), location.href).href; a.target = '_blank'; });
    clone.querySelectorAll('[style]').forEach((n) => n.removeAttribute('style'));
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    const h1 = document.querySelector('h1');
    const title = (h1 && h1.textContent.trim()) || document.title;
    if (!clone.querySelector('h1')) {
      const t = document.createElement('h1');
      t.textContent = title;
      clone.prepend(t);
    }
    return clone;
  }

  function applyPrefs() {
    if (!ui) return;
    const t = THEMES[prefs.theme] || THEMES.claro;
    const v = ui.wrap.style;
    v.setProperty('--bg', t.bg); v.setProperty('--fg', t.fg); v.setProperty('--muted', t.muted);
    v.setProperty('--link', t.link); v.setProperty('--bar', t.bar);
    v.setProperty('--size', prefs.size + 'px'); v.setProperty('--width', prefs.width + 'px');
    v.setProperty('--font', prefs.font === 'serif' ? 'Georgia,"Iowan Old Style","Times New Roman",serif' : 'system-ui,-apple-system,"Segoe UI",sans-serif');
    ui.root.querySelectorAll('[data-theme]').forEach((b) => b.classList.toggle('sel', b.dataset.theme === prefs.theme));
    chrome.storage.local.set({ readerPrefs: prefs });
  }

  function open() {
    if (ui) return close();
    ui = QoL.shadow('lectura', `
      .wrap{position:fixed;inset:0;pointer-events:auto;overflow:auto;background:var(--bg);color:var(--fg)}
      .bar{position:sticky;top:0;display:flex;gap:6px;align-items:center;justify-content:center;flex-wrap:wrap;
           padding:8px;background:var(--bar);font:13px system-ui,sans-serif;z-index:1}
      .bar button{background:transparent;color:var(--fg);border:1px solid color-mix(in srgb,var(--fg) 25%,transparent)}
      .bar button:hover{background:color-mix(in srgb,var(--fg) 10%,transparent)}
      .bar button.sel{outline:2px solid var(--link)}
      .bar .sp{width:14px}
      .bar .close{background:#f03e3e;color:#fff;border-color:#f03e3e}
      .doc{max-width:var(--width);margin:0 auto;padding:32px 24px 120px;font-family:var(--font);font-size:var(--size);line-height:1.7}
      .doc h1{font-size:1.9em;line-height:1.2;margin:.2em 0 .6em}
      .doc h2,.doc h3{line-height:1.3;margin:1.6em 0 .5em}
      .doc a{color:var(--link)}
      .doc img,.doc video,.doc svg{max-width:100%;height:auto;border-radius:6px}
      .doc figure{margin:1.2em 0} .doc figcaption{color:var(--muted);font-size:.85em}
      .doc table{border-collapse:collapse;max-width:100%;display:block;overflow:auto;font-size:.85em}
      .doc td,.doc th{border:1px solid color-mix(in srgb,var(--fg) 20%,transparent);padding:4px 8px}
      .doc pre,.doc code{font-family:ui-monospace,Consolas,monospace;font-size:.85em}
      .doc pre{overflow:auto;padding:12px;background:color-mix(in srgb,var(--fg) 7%,transparent);border-radius:8px}
      .doc blockquote{margin:1em 0;padding-left:1em;border-left:3px solid var(--muted);color:var(--muted)}
      .doc sup{font-size:.65em}`);
    ui.wrap = document.createElement('div');
    ui.wrap.className = 'wrap';
    ui.wrap.innerHTML = `
      <div class="bar">
        <button data-a="smaller" title="Letra más pequeña">A−</button>
        <button data-a="bigger" title="Letra más grande">A+</button>
        <button data-a="narrow" title="Más estrecho">⇥⇤</button>
        <button data-a="wide" title="Más ancho">⇤⇥</button>
        <button data-a="font">Aa</button>
        <span class="sp"></span>
        <button data-theme="claro">Claro</button>
        <button data-theme="sepia">Sepia</button>
        <button data-theme="oscuro">Oscuro</button>
        <span class="sp"></span>
        <button class="close" data-a="close">Cerrar (Esc)</button>
      </div>
      <div class="doc"></div>`;
    ui.wrap.querySelector('.doc').appendChild(buildContent());
    ui.root.appendChild(ui.wrap);
    ui.wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.theme) prefs.theme = b.dataset.theme;
      const a = b.dataset.a;
      if (a === 'smaller') prefs.size = Math.max(13, prefs.size - 1);
      if (a === 'bigger') prefs.size = Math.min(30, prefs.size + 1);
      if (a === 'narrow') prefs.width = Math.max(480, prefs.width - 80);
      if (a === 'wide') prefs.width = Math.min(1200, prefs.width + 80);
      if (a === 'font') prefs.font = prefs.font === 'serif' ? 'sans' : 'serif';
      if (a === 'close') return close();
      applyPrefs();
    });
    applyPrefs();
    ui.prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.setAttribute('data-qol-reader', '');
    addEventListener('keydown', onKey, true);
    ui.wrap.tabIndex = -1;
    ui.wrap.focus();
  }

  function close() {
    if (!ui) return;
    removeEventListener('keydown', onKey, true);
    document.documentElement.style.overflow = ui.prevOverflow || '';
    document.documentElement.removeAttribute('data-qol-reader');
    ui.remove();
    ui = null;
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'reader-toggle') return;
    if (!QoL.isOn('lectura')) return reply({ disabled: true });
    ui ? close() : open();
    reply({ open: !!ui });
  });

  QoL.register('lectura', { enable() {}, disable: close });
})();
