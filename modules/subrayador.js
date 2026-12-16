// Subrayador: selecciona texto → elige color. Se guarda por página y se vuelve a pintar al volver.
(() => {
  const COLORS = { y: '#ffe066', g: '#b2f2bb', b: '#a5d8ff', p: '#fcc2d7' };
  const KEY = () => 'hl:' + QoL.pageKey();
  let items = [];
  let active = false;
  let ui = null;
  let pageStyle = null;

  // ---------- índice de texto de la página ----------
  function buildIndex() {
    const nodes = [];
    const map = new Map();
    let str = '';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest('script,style,noscript,textarea,[data-qol-ui]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let n;
    while ((n = walker.nextNode())) {
      map.set(n, str.length);
      nodes.push({ node: n, start: str.length });
      str += n.nodeValue;
    }
    return { nodes, map, str };
  }

  function pointToOffset(idx, c, o) {
    if (c.nodeType === 3 && idx.map.has(c)) return idx.map.get(c) + o;
    const r = document.createRange();
    r.setStart(c, o);
    for (const x of idx.nodes) if (r.comparePoint(x.node, 0) >= 0) return x.start;
    return idx.str.length;
  }

  function wrap(idx, start, end, id, color) {
    for (const { node, start: s } of idx.nodes) {
      const e = s + node.nodeValue.length;
      if (e <= start) continue;
      if (s >= end) break;
      const a = Math.max(start, s) - s;
      const b = Math.min(end, e) - s;
      if (b <= a || !/\S/.test(node.nodeValue.slice(a, b))) continue;
      if (/^(tr|tbody|thead|table|ul|ol|select)$/i.test(node.parentNode.nodeName)) continue;
      let t = node;
      if (a > 0) t = t.splitText(a);
      if (b - a < t.nodeValue.length) t.splitText(b - a);
      const m = document.createElement('mark');
      m.className = 'qol-hl';
      m.dataset.qolId = id;
      m.dataset.c = color;
      t.parentNode.insertBefore(m, t);
      m.appendChild(t);
    }
  }

  function unwrap(id) {
    document.querySelectorAll(`mark.qol-hl${id ? `[data-qol-id="${id}"]` : ''}`).forEach((m) => {
      const parent = m.parentNode;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      m.remove();
      parent.normalize();
    });
  }

  function paint(item) {
    if (document.querySelector(`mark.qol-hl[data-qol-id="${item.id}"]`)) return true;
    const idx = buildIndex();
    let best = -1, bestScore = -1, from = 0, pos;
    while ((pos = idx.str.indexOf(item.text, from)) !== -1) {
      let score = 0;
      const pre = idx.str.slice(Math.max(0, pos - item.prefix.length), pos);
      const suf = idx.str.slice(pos + item.text.length, pos + item.text.length + item.suffix.length);
      for (let i = 1; i <= pre.length && pre[pre.length - i] === item.prefix[item.prefix.length - i]; i++) score++;
      for (let i = 0; i < suf.length && suf[i] === item.suffix[i]; i++) score++;
      if (score > bestScore) { best = pos; bestScore = score; }
      from = pos + 1;
    }
    if (best < 0) return false;
    wrap(idx, best, best + item.text.length, item.id, item.color);
    return true;
  }

  function paintAll() {
    if (!active) return;
    const missing = items.filter((it) => !paint(it));
    return missing.length;
  }

  function save() {
    if (items.length) chrome.storage.local.set({ [KEY()]: items });
    else chrome.storage.local.remove(KEY());
  }

  // ---------- barra flotante ----------
  function ensureUI() {
    if (ui) { ui.mount(); return; }
    ui = QoL.shadow('subrayador', `
      .tb{position:fixed;display:none;align-items:center;gap:6px;padding:6px 8px}
      .tb.on{display:flex}
      .dot{width:20px;height:20px;border-radius:50%;border:2px solid rgba(255,255,255,.25);cursor:pointer;padding:0}
      .dot:hover{transform:scale(1.15)}
      .del{padding:3px 8px;font-size:11px}`);
    ui.tb = document.createElement('div');
    ui.tb.className = 'card tb';
    ui.tb.innerHTML = Object.entries(COLORS).map(([k, c]) => `<button class="dot" data-c="${k}" style="background:${c}" title="Subrayar"></button>`).join('')
      + '<button class="del" hidden>Quitar</button>';
    ui.root.appendChild(ui.tb);
    ui.tb.addEventListener('mousedown', (e) => e.preventDefault()); // no perder la selección
    ui.tb.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.classList.contains('del')) removeItem(ui.editing);
      else if (ui.editing) recolor(ui.editing, b.dataset.c);
      else addFromSelection(b.dataset.c);
      hideTB();
    });
  }

  function showTB(rect, editingId) {
    ensureUI();
    ui.editing = editingId || null;
    ui.tb.querySelector('.del').hidden = !editingId;
    ui.tb.classList.add('on');
    const w = ui.tb.offsetWidth || 140;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), innerWidth - w - 8);
    const top = rect.top > 50 ? rect.top - 44 : rect.bottom + 8;
    Object.assign(ui.tb.style, { left: left + 'px', top: top + 'px' });
  }

  function hideTB() { if (ui) { ui.tb.classList.remove('on'); ui.editing = null; } }

  function addFromSelection(color) {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const idx = buildIndex();
    const start = pointToOffset(idx, range.startContainer, range.startOffset);
    const end = pointToOffset(idx, range.endContainer, range.endOffset);
    if (end <= start) return;
    const text = idx.str.slice(start, end);
    if (!text.trim()) return;
    const item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text, color,
      prefix: idx.str.slice(Math.max(0, start - 32), start),
      suffix: idx.str.slice(end, end + 32),
      created: Date.now(),
      title: document.title,
    };
    wrap(idx, start, end, item.id, color);
    items.push(item);
    save();
    sel.removeAllRanges();
  }

  function recolor(id, color) {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    it.color = color;
    document.querySelectorAll(`mark.qol-hl[data-qol-id="${id}"]`).forEach((m) => { m.dataset.c = color; });
    save();
  }

  function removeItem(id) {
    items = items.filter((x) => x.id !== id);
    unwrap(id);
    save();
  }

  function onMouseUp(e) {
    if (e.composedPath().some((n) => n.getAttribute && n.getAttribute('data-qol-ui'))) return;
    setTimeout(() => {
      const sel = getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim() && !QoL.isTyping(e)) {
        showTB(sel.getRangeAt(0).getBoundingClientRect());
        return;
      }
      const m = e.target.closest && e.target.closest('mark.qol-hl');
      if (m) showTB(m.getBoundingClientRect(), m.dataset.qolId);
      else hideTB();
    }, 0);
  }

  const onScroll = () => hideTB();

  function enable() {
    active = true;
    pageStyle = document.createElement('style');
    pageStyle.setAttribute('data-qol', 'subrayador');
    pageStyle.textContent = Object.entries(COLORS)
      .map(([k, c]) => `mark.qol-hl[data-c="${k}"]{background:${c}!important;color:#111!important;border-radius:2px;padding:0;cursor:pointer}`)
      .join('\n');
    document.documentElement.appendChild(pageStyle);
    document.addEventListener('mouseup', onMouseUp, true);
    addEventListener('scroll', onScroll, true);
    chrome.storage.local.get(KEY(), (d) => {
      items = d[KEY()] || [];
      const run = () => paintAll();
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
      else run();
      setTimeout(run, 2000); // para contenido que carga tarde
      setTimeout(run, 5000);
    });
  }

  function disable() {
    active = false;
    document.removeEventListener('mouseup', onMouseUp, true);
    removeEventListener('scroll', onScroll, true);
    hideTB();
    unwrap();
    pageStyle?.remove();
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'hl-count') return;
    reply({ count: items.length });
  });

  QoL.register('subrayador', { enable, disable });
})();
