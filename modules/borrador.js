(() => {
  const HOST = location.hostname || location.protocol;
  const KEY = 'site:' + HOST;

  let rules = [];        // [{ selector, label, added }]
  let enabled = true;
  let preview = null;    // selector que se está previsualizando
  let moduleOn = false;  // el módulo está activado en el panel de Navaja

  // ---------------------------------------------------------------
  // 1. Aplicar las reglas guardadas (CSS → también afecta a contenido
  //    que la página cargue más tarde)
  // ---------------------------------------------------------------
  const style = document.createElement('style');
  style.setAttribute('data-borrador', '');

  function mountStyle() {
    if (!style.isConnected) (document.head || document.documentElement).appendChild(style);
  }

  function render() {
    let css = '';
    if (enabled && moduleOn) {
      // Una línea por regla: si un selector fuera inválido, solo se pierde esa línea.
      css = rules
        .filter((r) => r.selector !== preview)
        .map((r) => `${r.selector}{display:none!important}`)
        .join('\n');
    }
    if (preview && moduleOn) {
      css += `\n${preview}{outline:3px dashed #f03e3e!important;outline-offset:-3px!important;background-color:rgba(240,62,62,.12)!important}`;
    }
    style.textContent = css;
    mountStyle();
    if (typeof renderList === 'function') renderList();
  }

  function applyData(d = {}) {
    rules = Array.isArray(d.rules) ? d.rules : [];
    enabled = d.enabled !== false;
    render();
  }

  function save() {
    if (!rules.length && enabled) return chrome.storage.local.remove(KEY);
    return chrome.storage.local.set({ [KEY]: { rules, enabled } });
  }

  chrome.storage.local.get(KEY, (data) => applyData(data[KEY]));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && KEY in changes) applyData(changes[KEY].newValue);
  });
  document.addEventListener('DOMContentLoaded', mountStyle);

  // ---------------------------------------------------------------
  // 2. Generar un selector CSS estable para un elemento
  // ---------------------------------------------------------------
  const goodId = (id) =>
    /^[A-Za-z][\w-]*$/.test(id) && !/\d{4,}/.test(id) && id.length < 50;

  const goodClass = (c) =>
    /^[A-Za-z_-][\w-]*$/.test(c) &&
    c.length <= 40 &&
    !/\d{3,}/.test(c) &&
    !/^(css|sc|jsx|emotion|svelte)-/.test(c) &&
    !/^(is-|has-)?(hover|active|focus|focused|selected|open|opened|visible|hidden|show|shown)$/i.test(c);

  function unique(sel) {
    try { return document.querySelectorAll(sel).length === 1; } catch { return false; }
  }

  function partFor(node, withNth) {
    if (node.id && goodId(node.id)) return '#' + CSS.escape(node.id);
    let p = CSS.escape(node.localName);
    const cls = [...node.classList].filter(goodClass).slice(0, 2);
    p += cls.map((c) => '.' + CSS.escape(c)).join('');
    if (withNth && node.parentElement) {
      const same = [...node.parentElement.children].filter((n) => n.localName === node.localName);
      if (same.length > 1) p += `:nth-of-type(${same.indexOf(node) + 1})`;
    }
    return p;
  }

  function selectorFor(el) {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      let p = partFor(node, false);
      let cand = [p, ...parts].join(' > ');
      if (unique(cand)) return cand;
      if (!p.startsWith('#')) {
        p = partFor(node, true);
        cand = [p, ...parts].join(' > ');
        if (unique(cand)) return cand;
      }
      parts.unshift(p);
      node = node.parentElement;
    }
    return parts.join(' > ');
  }

  function describe(el) {
    const tag = el.localName;
    const txt = (
      el.getAttribute('aria-label') ||
      el.getAttribute('alt') ||
      el.getAttribute('title') ||
      el.innerText ||
      ''
    ).trim().replace(/\s+/g, ' ').slice(0, 50);
    if (tag === 'img' || tag === 'picture') return 'Imagen' + (txt ? ` · ${txt}` : '');
    if (tag === 'svg') return 'Icono' + (txt ? ` · ${txt}` : '');
    if (tag === 'video') return 'Vídeo';
    return txt ? `${tag} · “${txt}”` : tag + (el.id ? '#' + el.id : '');
  }

  // Elegir un objetivo razonable (p. ej. el <svg> entero y no un <path> suyo)
  function normalize(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.closest('[data-qol-ui]')) return null;
    if (el instanceof SVGElement && el.localName !== 'svg') el = el.closest('svg') || el;
    return el;
  }

  function isRoot(el) {
    return !el || el === document.body || el === document.documentElement;
  }

  function hideElement(el) {
    if (isRoot(el)) return null;
    const selector = selectorFor(el);
    if (!selector || rules.some((r) => r.selector === selector)) return null;
    const rule = { selector, label: describe(el), added: Date.now() };
    rules.push(rule);
    enabled = true;
    render();
    save();
    return rule;
  }

  // ---------------------------------------------------------------
  // 3. Modo borrar (seleccionar elementos con el ratón)
  // ---------------------------------------------------------------
  let picking = false;
  let current = null;
  let history = [];      // para ↓ después de haber subido con ↑
  let sessionAdded = []; // para deshacer
  let lastX = 0, lastY = 0;
  let ui = null;
  const cursorStyle = document.createElement('style');
  cursorStyle.textContent = '*{cursor:crosshair!important}';

  function buildUI() {
    const host = document.createElement('div');
    host.setAttribute('data-borrador-ui', '');
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        *{box-sizing:border-box}
        .box{position:fixed;display:none;pointer-events:none;border:2px solid #f03e3e;
             background:rgba(240,62,62,.15);border-radius:3px}
        .tag{position:fixed;display:none;pointer-events:none;background:#f03e3e;color:#fff;
             font:600 11px/1.6 system-ui,-apple-system,Segoe UI,sans-serif;padding:1px 7px;border-radius:4px;
             white-space:nowrap;max-width:60vw;overflow:hidden;text-overflow:ellipsis}
        .dock{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:none;
              flex-direction:column;align-items:center;gap:8px;max-width:calc(100vw - 24px);
              font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;color:#e9e9ec}
        .dock.on{display:flex}
        .dock.top{top:16px;bottom:auto;flex-direction:column-reverse}
        .card{pointer-events:auto;background:#1d1d20;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35);cursor:default}
        .bar{display:flex;align-items:center;gap:14px;padding:8px 8px 8px 16px;white-space:nowrap}
        .title{font-weight:700;color:#ff8787}
        .hint{color:#a8a8b0}
        kbd{font:inherit;font-size:11px;background:#33333a;border-radius:4px;padding:1px 5px;color:#fff}
        button{font:600 12px system-ui,-apple-system,Segoe UI,sans-serif;border:0;border-radius:8px;
               padding:6px 12px;cursor:pointer;background:#33333a;color:#fff}
        button:hover{background:#44444c}
        button.done{background:#f03e3e}
        button.done:hover{background:#e03131}
        button:disabled{opacity:.4;cursor:default}
        .panel{width:340px;max-width:100%;padding:8px 6px 6px}
        .panel[hidden]{display:none}
        .ph{display:flex;align-items:center;justify-content:space-between;padding:0 6px 6px;color:#a8a8b0;
            font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
        .ph button{padding:2px 8px;font-size:11px;background:none;color:#a8a8b0}
        .ph button:hover{background:#33333a;color:#fff}
        ul{list-style:none;margin:0;padding:0;max-height:168px;overflow:auto}
        ul.collapsed{display:none}
        li{display:flex;align-items:center;gap:8px;padding:5px 6px 5px 8px;border-radius:8px}
        li:hover{background:#2a2a2f}
        li.new .lbl::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;
            background:#ff8787;margin-right:6px;vertical-align:middle}
        .lbl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        li button{padding:3px 9px;font-size:11px;flex:none}
        .toast{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:none;pointer-events:auto;
               align-items:center;gap:12px;padding:8px 8px 8px 14px;max-width:calc(100vw - 24px);
               font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;color:#e9e9ec;white-space:nowrap}
        .toast.on{display:flex}
        .toast .lbl{max-width:320px}
      </style>
      <div class="box"></div>
      <div class="tag"></div>
      <div class="dock">
        <div class="card panel" hidden>
          <div class="ph"><span class="ptitle">Ocultos en esta web</span><button class="fold">Ocultar lista</button></div>
          <ul class="list"></ul>
        </div>
        <div class="card bar">
          <span class="title">Modo borrar</span>
          <span class="hint">Clic: ocultar · <kbd>↑</kbd><kbd>↓</kbd> más grande / más pequeño · <kbd>Esc</kbd> salir</span>
          <span class="count"></span>
          <button class="move" title="Mover la barra arriba o abajo">⇅ Mover</button>
          <button class="undo" disabled>Deshacer</button>
          <button class="done">Hecho</button>
        </div>
      </div>
      <div class="card toast"><span class="lbl"></span><button class="tundo">Deshacer</button></div>`;
    document.documentElement.appendChild(host);
    const $ = (s) => root.querySelector(s);
    const ui = {
      host, box: $('.box'), tag: $('.tag'), dock: $('.dock'), count: $('.count'), undo: $('.undo'),
      panel: $('.panel'), ptitle: $('.ptitle'), list: $('.list'), fold: $('.fold'),
      toast: $('.toast'), toastLbl: $('.toast .lbl'), toastUndo: $('.tundo'),
    };
    $('.done').addEventListener('click', stopPicker);
    ui.undo.addEventListener('click', undo);
    $('.move').addEventListener('click', () => ui.dock.classList.toggle('top'));
    ui.fold.addEventListener('click', () => {
      const c = ui.list.classList.toggle('collapsed');
      ui.fold.textContent = c ? 'Ver lista' : 'Ocultar lista';
    });
    return ui;
  }

  function showHost() {
    ui = ui || buildUI();
    if (!ui.host.isConnected) document.documentElement.appendChild(ui.host);
    ui.host.style.display = '';
  }

  function maybeHideHost() {
    if (ui && !picking && !ui.toast.classList.contains('on')) ui.host.style.display = 'none';
  }

  function setPreview(selector) {
    if (preview === selector) return;
    preview = selector;
    render();
  }

  function restore(selector) {
    rules = rules.filter((x) => x.selector !== selector);
    sessionAdded = sessionAdded.filter((x) => x.selector !== selector);
    if (preview === selector) preview = null;
    render();
    save();
    if (picking) updateCount();
  }

  // Lista de elementos ocultos (visible mientras está activo el modo borrar)
  function renderList() {
    if (!ui || !picking) return;
    ui.panel.hidden = rules.length === 0;
    ui.ptitle.textContent = `Ocultos en esta web (${rules.length})`;
    const fresh = new Set(sessionAdded.map((r) => r.selector));
    ui.list.textContent = '';
    [...rules].reverse().forEach((rule) => {
      const li = document.createElement('li');
      if (fresh.has(rule.selector)) li.className = 'new';
      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = rule.label || rule.selector;
      li.title = rule.selector;
      const btn = document.createElement('button');
      btn.textContent = 'Mostrar';
      btn.addEventListener('click', () => restore(rule.selector));
      li.addEventListener('mouseenter', () => setPreview(rule.selector));
      li.addEventListener('mouseleave', () => setPreview(null));
      li.append(lbl, btn);
      ui.list.append(li);
    });
  }

  // Aviso con "Deshacer" al ocultar algo desde el clic derecho
  let toastTimer = null;
  function showToast(rule) {
    showHost();
    ui.toastLbl.textContent = 'Ocultado: ' + rule.label;
    ui.toast.classList.add('on');
    ui.toastUndo.onclick = () => { restore(rule.selector); closeToast(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(closeToast, 6000);
  }
  function closeToast() {
    clearTimeout(toastTimer);
    if (!ui) return;
    ui.toast.classList.remove('on');
    maybeHideHost();
  }

  const isUI = (t) => ui && t === ui.host;

  function setCurrent(el) {
    current = el;
    if (!el || !el.isConnected) {
      ui.box.style.display = ui.tag.style.display = 'none';
      return;
    }
    const r = el.getBoundingClientRect();
    Object.assign(ui.box.style, {
      display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
    });
    const id = el.id ? '#' + el.id : '';
    const cls = [...el.classList].slice(0, 2).map((c) => '.' + c).join('');
    ui.tag.textContent = `${el.localName}${id}${cls}  ${Math.round(r.width)}×${Math.round(r.height)}`;
    const top = r.top > 24 ? r.top - 22 : Math.min(r.bottom + 4, innerHeight - 22);
    Object.assign(ui.tag.style, { display: 'block', left: Math.max(4, r.left) + 'px', top: top + 'px' });
  }

  function updateCount() {
    const n = sessionAdded.length;
    ui.count.textContent = n ? `${n} oculto${n > 1 ? 's' : ''}` : '';
    ui.undo.disabled = !n;
    renderList();
  }

  function hidePicked(el) {
    if (isRoot(el)) return;
    const r = hideElement(el);
    if (r) sessionAdded.push(r);
    history = [];
    updateCount();
    const below = normalize(document.elementFromPoint(lastX, lastY));
    setCurrent(below && !isUI(below) && !isRoot(below) ? below : null);
  }

  function undo() {
    const r = sessionAdded[sessionAdded.length - 1];
    if (r) restore(r.selector);
  }

  function onMove(e) {
    lastX = e.clientX; lastY = e.clientY;
    if (isUI(e.target)) { if (current) { history = []; setCurrent(null); } return; }
    const el = normalize(e.target);
    if (el === current) return;
    if (current && history.length && current.contains(el)) return; // mantener lo elegido con ↑
    history = [];
    setCurrent(isRoot(el) ? null : el);
  }

  function block(e) {
    if (isUI(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  function onClick(e) {
    if (isUI(e.target)) return;
    block(e);
    hidePicked(current || normalize(e.target));
  }

  function onKey(e) {
    if (e.key === 'Escape') { block(e); stopPicker(); }
    else if (e.key === 'ArrowUp' && current) {
      block(e);
      const p = current.parentElement;
      if (!isRoot(p)) { history.push(current); setCurrent(p); }
    } else if (e.key === 'ArrowDown' && current) {
      block(e);
      const c = history.pop() || current.firstElementChild;
      if (c) setCurrent(c);
    } else if (e.key === 'Enter' && current) { block(e); hidePicked(current); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { block(e); undo(); }
  }

  const reposition = () => current && setCurrent(current);
  const BLOCKED = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'auxclick'];

  function startPicker() {
    if (picking) return;
    picking = true;
    closeToast();
    showHost();
    ui.dock.classList.add('on');
    sessionAdded = []; history = []; current = null;
    updateCount();
    document.documentElement.appendChild(cursorStyle);
    addEventListener('mousemove', onMove, true);
    addEventListener('click', onClick, true);
    addEventListener('keydown', onKey, true);
    addEventListener('scroll', reposition, true);
    addEventListener('resize', reposition, true);
    BLOCKED.forEach((t) => addEventListener(t, block, true));
  }

  function stopPicker() {
    if (!picking) return;
    picking = false;
    removeEventListener('mousemove', onMove, true);
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
    removeEventListener('scroll', reposition, true);
    removeEventListener('resize', reposition, true);
    BLOCKED.forEach((t) => removeEventListener(t, block, true));
    cursorStyle.remove();
    setCurrent(null);
    setPreview(null);
    ui.dock.classList.remove('on');
    maybeHideHost();
  }

  // ---------------------------------------------------------------
  // 4. Menú contextual (clic derecho → "Ocultar este elemento")
  // ---------------------------------------------------------------
  let lastContext = null;
  addEventListener('contextmenu', (e) => { lastContext = e.target; }, true);

  function contextTarget(el) {
    el = normalize(el);
    if (!el) return null;
    // Si se hizo clic dentro de un botón, enlace o imagen, ocultar el elemento completo
    return el.closest('button, a, img, picture, svg, video, [role="button"]') || el;
  }

  // ---------------------------------------------------------------
  // 5. Mensajes del popup y del service worker
  // ---------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    switch (msg?.type) {
      case 'info': reply({ host: HOST, picking }); break;
      case 'start-picker': case 'toggle-picker': case 'hide-context-target':
        if (!moduleOn) { reply({ disabled: true }); break; }
        handle(msg, reply); break;
      default: return;
    }
  });

  function handle(msg, reply) {
    switch (msg.type) {
      case 'start-picker': startPicker(); reply({ picking }); break;
      case 'toggle-picker': picking ? stopPicker() : startPicker(); reply({ picking }); break;
      case 'hide-context-target': {
        const rule = hideElement(contextTarget(lastContext));
        if (rule) { if (picking) { sessionAdded.push(rule); updateCount(); } else showToast(rule); }
        reply({ rule });
        break;
      }
    }
  }

  QoL.register('borrador', {
    enable() { moduleOn = true; render(); },
    disable() { moduleOn = false; stopPicker(); closeToast(); preview = null; render(); },
  });

  // El popup abre una conexión para previsualizar elementos ocultos;
  // al cerrarse el popup, la previsualización se quita sola.
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'borrador-popup') return;
    port.onMessage.addListener((m) => {
      if (m.type === 'preview') { preview = m.selector || null; render(); }
    });
    port.onDisconnect.addListener(() => { preview = null; render(); });
  });
})();
