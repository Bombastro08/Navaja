import * as pdfjsLib from './pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdfjs/pdf.worker.min.mjs');

const $ = (id) => document.getElementById(id);
const S = chrome.storage.local;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ---------- URL del PDF ----------
// Llega como visor.html?file=<url>. Si viene de la redirección automática no está codificada.
const rawParam = location.href.split('?file=')[1] || '';
const FILE = /^(https?|file):/i.test(rawParam) ? rawParam : decodeURIComponent(rawParam);
const BASE = FILE.split('#')[0];
const KEY = 'hl:' + BASE;          // subrayados
const POS_KEY = 'pdfpos:' + BASE;  // última página leída
let fileName = decodeURIComponent((BASE.split('?')[0].split('/').pop() || 'documento.pdf'));
if (!/\.pdf$/i.test(fileName)) fileName += '.pdf';

const COLORS = { y: 'Amarillo', g: 'Verde', b: 'Azul', p: 'Rosa' };
const COLOR_EMOJI = { y: '🟨', g: '🟩', b: '🟦', p: '🟪' };

let pdf = null;
let pages = [];          // { div, num, w, h (a escala 1), page, rendered, ready, renderTask, hlLayer, srLayer, badgeLayer, textLayer }
let scale = 1;
let zoomMode = 'width';
let items = [];          // subrayados { id, rects:[[pág,x,y,w,h]], color, text, note, page, created, title }
let pdfData = null;      // bytes, para descargar / abrir en Chrome
let editing = null;

// ---------- Utilidades ----------
let toastTimer = null;
function toast(text, action, ms = 6000) {
  const t = $('toast');
  t.replaceChildren(el('span', null, text));
  if (action) { const b = el('button', null, action[0]); b.onclick = () => { action[1](); t.hidden = true; }; t.append(b); }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function showMsg(html, actions = []) {
  const m = $('msg');
  m.innerHTML = html;
  if (actions.length) {
    const a = el('div', 'actions');
    actions.forEach(([text, fn]) => { const b = el('button', null, text); b.onclick = fn; a.append(b); });
    m.append(a);
  }
  m.hidden = false;
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

async function openInChrome() {
  if (pdfData) {
    location.href = URL.createObjectURL(new Blob([pdfData], { type: 'application/pdf' }));
    return;
  }
  // Saltar la redirección a este visor solo para esta URL
  await chrome.runtime.sendMessage({ type: 'pdf-bypass', url: FILE });
  location.href = FILE;
}

// ---------- Carga ----------
async function load() {
  const prefs = await S.get(['pdfDark', 'pdfZoom', 'pdfNav', KEY, POS_KEY]);
  document.body.classList.toggle('dark', !!prefs.pdfDark);
  zoomMode = prefs.pdfZoom || 'width';
  $('zoom').value = zoomMode;
  items = prefs[KEY] || [];
  $('name').textContent = fileName;
  document.title = fileName + ' · Navaja';

  if (!FILE) return showMsg('<b>No se ha indicado ningún PDF.</b>');
  if (FILE.startsWith('file:') && !(await chrome.extension.isAllowedFileSchemeAccess())) {
    return showMsg(`<b>Navaja no tiene permiso para abrir PDF de tu ordenador.</b>
      <p>En la página de Navaja en chrome://extensions, activa <b>“Permitir acceso a URLs de archivos”</b> y vuelve a abrir el PDF.</p>`,
    [['Abrir los ajustes de Navaja', () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id })],
     ['Abrir en el visor de Chrome', openInChrome]]);
  }
  try {
    const task = pdfjsLib.getDocument({
      url: FILE,
      withCredentials: true,
      standardFontDataUrl: chrome.runtime.getURL('pdfjs/standard_fonts/'),
      wasmUrl: chrome.runtime.getURL('pdfjs/wasm/'),
      isEvalSupported: false,
      verbosity: pdfjsLib.VerbosityLevel.ERRORS, // sin avisos de fuentes raras que no afectan
    });
    pdf = await task.promise;
    pdf.getData().then((d) => { pdfData = d; });
  } catch (e) {
    console.warn(e);
    return showMsg(`<b>No se ha podido abrir este PDF aquí.</b>
      <p>Puede que la web pida iniciar sesión o que el archivo no sea un PDF.</p>`,
    [['Abrir en el visor de Chrome', openInChrome]]);
  }

  try {
    const meta = await pdf.getMetadata();
    const t = meta?.info?.Title;
    if (t && t.trim().length > 3) $('name').textContent = t.trim();
    $('name').title = fileName;
  } catch {}

  $('pageCount').textContent = `/ ${pdf.numPages}`;
  const container = $('pages');
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    const div = el('div', 'page');
    div.dataset.num = i;
    container.append(div);
    pages.push({ div, num: i, w: vp.width, h: vp.height, page: p, rendered: false });
  }

  const hasOutline = await buildOutline();
  if (prefs.pdfNav) openNav(hasOutline ? 'outline' : 'thumbs');
  else navTab = hasOutline ? 'outline' : 'thumbs';

  computeScale();
  layout();
  observe();
  updateCount();

  // Seguir donde lo dejaste
  const saved = prefs[POS_KEY];
  if (saved?.page > 1 && saved.page <= pages.length) {
    requestAnimationFrame(() => goTo(saved.page, false, saved.frac || 0));
    toast(`Seguías en la página ${saved.page}`, ['Ir al principio', () => goTo(1)]);
  }
  addEventListener('scroll', savePosition, { passive: true });
}

// ---------- Zoom y maquetación ----------
const navOpen = () => !$('nav').hidden;
const sideOpen = () => !$('side').hidden;

function computeScale() {
  const avail = Math.min(window.innerWidth - 48 - (navOpen() ? 260 : 0) - (sideOpen() ? 340 : 0), 1600);
  const p = pages[0];
  if (zoomMode === 'width') scale = Math.min(avail / p.w, 3);
  else if (zoomMode === 'page') scale = Math.min(avail / p.w, (window.innerHeight - 80) / p.h);
  else scale = Number(zoomMode) * (96 / 72);
}

function layout() {
  for (const pg of pages) {
    pg.div.style.width = Math.floor(pg.w * scale) + 'px';
    pg.div.style.height = Math.floor(pg.h * scale) + 'px';
    if (pg.rendered) { pg.renderTask?.cancel(); pg.div.textContent = ''; pg.rendered = false; pg.ready = null; }
  }
  // volver a pintar las visibles
  requestAnimationFrame(() => pages.forEach((pg) => isNear(pg.div) && render(pg)));
}

// Recalcular al abrir o cerrar un panel (solo cambia si el zoom es "ajustar")
function relayout() {
  document.body.classList.toggle('nav-open', navOpen());
  document.body.classList.toggle('side-open', sideOpen());
  if (!pages.length) return;
  if (zoomMode === 'width' || zoomMode === 'page') {
    const c = currentPage();
    computeScale();
    layout();
    goTo(c, false);
  }
}

function setZoom(mode) {
  const cur = currentPage();
  zoomMode = mode;
  S.set({ pdfZoom: mode });
  $('zoom').value = [...$('zoom').options].some((o) => o.value === String(mode)) ? String(mode) : '';
  if ($('zoom').value === '') {
    const o = el('option', null, Math.round(mode * 100) + ' %'); o.value = mode;
    $('zoom').append(o); $('zoom').value = mode;
  }
  computeScale();
  layout();
  goTo(cur, false);
}

function stepZoom(dir) {
  const cur = scale / (96 / 72);
  const steps = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const next = dir > 0 ? steps.find((s) => s > cur + 0.01) || 3 : [...steps].reverse().find((s) => s < cur - 0.01) || 0.5;
  setZoom(next);
}

// ---------- Pintado perezoso ----------
const isNear = (e) => { const r = e.getBoundingClientRect(); return r.bottom > -800 && r.top < innerHeight + 800; };

function observe() {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) render(pages[Number(e.target.dataset.num) - 1]);
  }, { rootMargin: '800px 0px' });
  pages.forEach((p) => io.observe(p.div));
}

function render(pg) {
  if (!pg) return Promise.resolve();
  if (pg.rendered) return pg.ready || Promise.resolve();
  pg.rendered = true;
  const vp = pg.page.getViewport({ scale });
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width * dpr);
  canvas.height = Math.floor(vp.height * dpr);
  const hlLayer = el('div', 'hlLayer');
  const srLayer = el('div', 'srLayer');
  const textLayer = el('div', 'textLayer');
  textLayer.style.setProperty('--total-scale-factor', vp.scale);
  const badgeLayer = el('div', 'badgeLayer');
  const num = el('div', 'num', pg.num);
  pg.div.replaceChildren(canvas, hlLayer, srLayer, textLayer, badgeLayer, num);
  Object.assign(pg, { hlLayer, srLayer, textLayer, badgeLayer });
  drawHighlights(pg);
  pg.ready = (async () => {
    try {
      pg.renderTask = pg.page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null, canvas });
      await pg.renderTask.promise;
      const tl = new pdfjsLib.TextLayer({ textContentSource: pg.page.streamTextContent(), container: textLayer, viewport: vp });
      await tl.render();
      textLayer.append(el('div', 'endOfContent'));
      drawSearch(pg);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.warn(e);
    }
  })();
  return pg.ready;
}

// ---------- Navegación ----------
function currentPage() {
  const mid = innerHeight / 3;
  for (const p of pages) { const r = p.div.getBoundingClientRect(); if (r.bottom > mid) return p.num; }
  return pages.length;
}
function goTo(n, smooth = true, frac = 0) {
  n = Math.min(Math.max(1, n), pages.length);
  const d = pages[n - 1].div;
  scrollTo({ top: d.offsetTop - 60 + frac * d.offsetHeight, behavior: smooth ? 'smooth' : 'auto' });
}

let posTimer = null;
function savePosition() {
  clearTimeout(posTimer);
  posTimer = setTimeout(() => {
    const n = currentPage();
    const d = pages[n - 1].div;
    const frac = Math.max(0, Math.min(1, (scrollY + 60 - d.offsetTop) / d.offsetHeight));
    S.set({ [POS_KEY]: { page: n, frac: Math.round(frac * 1000) / 1000, t: Date.now() } });
  }, 600);
}

addEventListener('scroll', () => {
  if (!pages.length) return;
  const n = currentPage();
  if (document.activeElement !== $('pageNum')) $('pageNum').value = n;
  markThumb(n);
}, { passive: true });

// ---------- Índice y miniaturas (panel izquierdo) ----------
let navTab = 'outline';
let thumbsBuilt = false;

async function destPage(dest) {
  try {
    if (typeof dest === 'string') dest = await pdf.getDestination(dest);
    if (!Array.isArray(dest)) return null;
    const ref = dest[0];
    if (typeof ref === 'number') return ref + 1;
    return (await pdf.getPageIndex(ref)) + 1;
  } catch { return null; }
}

async function buildOutline() {
  let outline = null;
  try { outline = await pdf.getOutline(); } catch {}
  const box = $('outline');
  if (!outline?.length) {
    box.replaceChildren(el('div', 'empty', 'Este PDF no tiene índice. Usa la pestaña “Páginas” para moverte por él.'));
    return false;
  }
  const mk = (nodes) => {
    const ul = document.createElement('ul');
    for (const n of nodes) {
      const li = document.createElement('li');
      const b = el('button', 'ol-item', n.title || '(sin título)');
      b.onclick = async () => {
        const p = await destPage(n.dest);
        if (p) goTo(p);
        else if (n.url) window.open(n.url, '_blank');
      };
      li.append(b);
      if (n.items?.length) li.append(mk(n.items));
      ul.append(li);
    }
    return ul;
  };
  box.replaceChildren(mk(outline));
  return true;
}

function buildThumbs() {
  if (thumbsBuilt) return;
  thumbsBuilt = true;
  const box = $('thumbs');
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting || e.target.dataset.done) continue;
      e.target.dataset.done = '1';
      const pg = pages[Number(e.target.dataset.num) - 1];
      const vp = pg.page.getViewport({ scale: (150 / pg.w) * (window.devicePixelRatio || 1) });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      e.target.querySelector('.tc').replaceChildren(c);
      pg.page.render({ canvasContext: c.getContext('2d'), viewport: vp, canvas: c }).promise.catch(() => {});
    }
  }, { root: box, rootMargin: '400px 0px' });
  for (const pg of pages) {
    const t = el('div', 'thumb');
    t.dataset.num = pg.num;
    const tc = el('div', 'tc');
    tc.style.height = Math.round((150 * pg.h) / pg.w) + 'px';
    t.append(tc, el('div', null, pg.num));
    t.onclick = () => goTo(pg.num);
    box.append(t);
    io.observe(t);
  }
  markThumb(currentPage());
}

function markThumb(n) {
  if (!thumbsBuilt) return;
  const box = $('thumbs');
  const prev = box.querySelector('.thumb.cur');
  if (prev?.dataset.num == n) return;
  prev?.classList.remove('cur');
  const cur = box.querySelector(`.thumb[data-num="${n}"]`);
  if (!cur) return;
  cur.classList.add('cur');
  if (!$('thumbs').hidden) {
    const r = cur.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) cur.scrollIntoView({ block: 'nearest' });
  }
}

function showTab(t) {
  navTab = t;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('sel', b.dataset.t === t));
  $('outline').hidden = t !== 'outline';
  $('thumbs').hidden = t !== 'thumbs';
  if (t === 'thumbs') buildThumbs();
}

function openNav(tab) {
  $('nav').hidden = false;
  showTab(tab || navTab);
  S.set({ pdfNav: true });
  relayout();
}
function closeNav() {
  $('nav').hidden = true;
  S.set({ pdfNav: false });
  relayout();
}
$('navBtn').onclick = () => (navOpen() ? closeNav() : openNav());
document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => showTab(b.dataset.t); });

// ---------- Buscador ----------
const fold = (s) => s.split('').map((c) => (c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')[0] || c).toLowerCase()[0] || c).join('');
let pageTexts = null;   // texto de cada página, plegado (sin tildes ni mayúsculas)
let matches = [];       // [{ page, k }]  k = n.º de aparición dentro de la página
let cur = -1;
let query = '';

async function ensureTexts() {
  if (pageTexts) return pageTexts;
  const out = [];
  for (const pg of pages) {
    const tc = await pg.page.getTextContent();
    out.push(fold(tc.items.map((i) => i.str || '').join('')));
  }
  pageTexts = out;
  return out;
}

function occurrences(hay, needle) {
  const res = [];
  if (!needle) return res;
  let i = hay.indexOf(needle);
  while (i !== -1) { res.push(i); i = hay.indexOf(needle, i + needle.length); }
  return res;
}

let searchTimer = null;
async function runSearch() {
  query = fold($('q').value.trim());
  matches = []; cur = -1;
  if (!query) { $('qCount').textContent = ''; pages.forEach(drawSearch); return; }
  $('qCount').textContent = 'Buscando…';
  const texts = await ensureTexts();
  if (fold($('q').value.trim()) !== query) return; // ha cambiado mientras buscaba
  texts.forEach((t, i) => occurrences(t, query).forEach((_, k) => matches.push({ page: i + 1, k })));
  if (!matches.length) { $('qCount').textContent = 'Sin resultados'; pages.forEach(drawSearch); return; }
  // empezar por el primer resultado desde la página actual
  const here = currentPage();
  cur = Math.max(0, matches.findIndex((m) => m.page >= here));
  await showMatch();
}

async function showMatch() {
  $('qCount').textContent = `${cur + 1} de ${matches.length}`;
  const m = matches[cur];
  const pg = pages[m.page - 1];
  pages.forEach((p) => p !== pg && drawSearch(p));
  if (!pg.rendered) { goTo(m.page, false); }
  await render(pg);
  drawSearch(pg);
  const c = pg.srLayer?.querySelector('.sr.cur');
  if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' });
  else goTo(m.page);
}

function step(dir) {
  if (!matches.length) return runSearch();
  cur = (cur + dir + matches.length) % matches.length;
  showMatch();
}

// Pinta los resultados de una página ya dibujada
function drawSearch(pg) {
  if (!pg?.srLayer) return;
  pg.srLayer.textContent = '';
  if (!query || !pg.textLayer) return;
  const nodes = [];
  const w = document.createTreeWalker(pg.textLayer, NodeFilter.SHOW_TEXT);
  let n, str = '';
  while ((n = w.nextNode())) { nodes.push({ n, start: str.length }); str += n.nodeValue; }
  const occ = occurrences(fold(str), query);
  if (!occ.length) return;
  const box = pg.div.getBoundingClientRect();
  const curK = matches[cur]?.page === pg.num ? matches[cur].k : -1;
  const at = (pos) => {
    for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].start <= pos) return [nodes[i].n, Math.min(pos - nodes[i].start, nodes[i].n.nodeValue.length)];
    return [nodes[0].n, 0];
  };
  occ.forEach((start, k) => {
    const r = document.createRange();
    r.setStart(...at(start));
    r.setEnd(...at(start + query.length));
    for (const rc of r.getClientRects()) {
      if (rc.width < 1) continue;
      const d = el('div', 'sr' + (k === curK ? ' cur' : ''));
      Object.assign(d.style, {
        left: ((rc.left - box.left) / box.width) * 100 + '%', top: ((rc.top - box.top) / box.height) * 100 + '%',
        width: (rc.width / box.width) * 100 + '%', height: (rc.height / box.height) * 100 + '%',
      });
      pg.srLayer.append(d);
    }
  });
}

function openSearch() {
  $('search').hidden = false;
  $('q').focus();
  $('q').select();
}
function closeSearch() {
  $('search').hidden = true;
  $('q').value = '';
  query = ''; matches = []; cur = -1;
  $('qCount').textContent = '';
  pages.forEach(drawSearch);
}
$('searchBtn').onclick = () => ($('search').hidden ? openSearch() : closeSearch());
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 250); });
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); clearTimeout(searchTimer); if (fold($('q').value.trim()) !== query) runSearch(); else step(e.shiftKey ? -1 : 1); }
  if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
});
$('qNext').onclick = () => step(1);
$('qPrev').onclick = () => step(-1);
$('qClose').onclick = closeSearch;

// ---------- Subrayados ----------
function save() {
  if (items.length) S.set({ [KEY]: items }); else S.remove(KEY);
  updateCount();
}
function updateCount() { $('hlCount').textContent = items.length; if (sideOpen()) renderSide(); }

function drawHighlights(pg) {
  if (!pg.hlLayer) return;
  pg.hlLayer.textContent = '';
  pg.badgeLayer.textContent = '';
  for (const it of items) {
    let last = null;
    for (const r of it.rects) {
      const [p, x, y, w, h] = r;
      if (p !== pg.num) continue;
      const d = el('div', 'hl');
      d.dataset.c = it.color;
      d.dataset.id = it.id;
      Object.assign(d.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' });
      pg.hlLayer.append(d);
      last = r;
    }
    if (last && it.note) {
      const b = el('div', 'badge', '💬');
      b.style.left = (last[1] + last[3]) * 100 + '%';
      b.style.top = last[2] * 100 + '%';
      pg.badgeLayer.append(b);
    }
  }
}
const redrawAll = () => pages.forEach(drawHighlights);

function pageOfRect(r) {
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (const p of pages) {
    const b = p.div.getBoundingClientRect();
    if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) return { p, b };
  }
  return null;
}

function selectionRects(range) {
  const out = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1 || r.height < 2) continue;
    const hit = pageOfRect(r);
    if (!hit) continue;
    const { p, b } = hit;
    out.push([p.num, (r.left - b.left) / b.width, (r.top - b.top) / b.height, r.width / b.width, r.height / b.height]);
  }
  // unir trozos de la misma línea
  out.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
  const merged = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && last[0] === r[0] && Math.abs(last[2] - r[2]) < r[4] * 0.5 && r[1] <= last[1] + last[3] + 0.01) {
      const right = Math.max(last[1] + last[3], r[1] + r[3]);
      const top = Math.min(last[2], r[2]);
      const bottom = Math.max(last[2] + last[4], r[2] + r[4]);
      last[3] = right - last[1]; last[2] = top; last[4] = bottom - top;
    } else merged.push([...r]);
  }
  return merged;
}

function hitHighlight(e) {
  const hit = pageOfRect({ left: e.clientX, top: e.clientY, width: 0, height: 0 });
  if (!hit) return null;
  const x = (e.clientX - hit.b.left) / hit.b.width, y = (e.clientY - hit.b.top) / hit.b.height;
  return items.find((it) => it.rects.some(([p, rx, ry, rw, rh]) => p === hit.p.num && x >= rx && x <= rx + rw && y >= ry && y <= ry + rh));
}

function showTB(x, y, item) {
  editing = item || null;
  $('tbCopy').hidden = $('tbDel').hidden = $('tbNote').hidden = !item;
  if (item) $('tbNote').textContent = item.note ? '💬 Editar comentario' : '💬 Comentar';
  const tb = $('tb');
  tb.hidden = false;
  const w = tb.offsetWidth;
  tb.style.left = Math.min(Math.max(8, x - w / 2), innerWidth - w - 8) + 'px';
  tb.style.top = (y > 110 ? y - 50 : y + 14) + 'px';
}
const hideTB = () => { $('tb').hidden = true; };

document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#tb, #noteBox')) { hideTB(); editing = null; }
});
document.addEventListener('mouseup', (e) => {
  if (e.target.closest('#tb, .bar, aside, nav, .search, #noteBox, .toast')) return;
  setTimeout(() => {
    const sel = getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      showTB(r.left + r.width / 2, r.top);
      return;
    }
    const it = hitHighlight(e);
    if (it) showTB(e.clientX, e.clientY, it);
  }, 0);
});
$('tb').addEventListener('mousedown', (e) => e.preventDefault());

$('tb').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'tbDel') { items = items.filter((x) => x !== editing); save(); redrawAll(); hideTB(); editing = null; return; }
  if (b.id === 'tbCopy') { await navigator.clipboard.writeText(editing.text + (editing.note ? `\n💬 ${editing.note}` : '')); hideTB(); return; }
  if (b.id === 'tbNote') { openNote(editing); return; }
  const color = b.dataset.c;
  if (editing) { editing.color = color; save(); redrawAll(); hideTB(); return; }
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const rects = selectionRects(sel.getRangeAt(0));
  if (!rects.length) return;
  const item = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    rects, color,
    text: sel.toString().replace(/\s+/g, ' ').trim(),
    page: rects[0][0],
    created: Date.now(),
    title: $('name').textContent,
  };
  items.push(item);
  items.sort((a, b) => a.page - b.page || a.rects[0][2] - b.rects[0][2]);
  save();
  sel.removeAllRanges();
  redrawAll();
  hideTB();
});

// ---------- Comentarios ----------
function openNote(item) {
  editing = item;
  const tb = $('tb').getBoundingClientRect();
  hideTB();
  const box = $('noteBox');
  box.hidden = false;
  box.style.left = Math.min(Math.max(8, tb.left), innerWidth - 316) + 'px';
  box.style.top = Math.min(tb.top, innerHeight - 180) + 'px';
  $('noteText').value = item.note || '';
  $('noteText').focus();
}
function closeNote() { $('noteBox').hidden = true; editing = null; }
$('noteCancel').onclick = closeNote;
$('noteSave').onclick = () => {
  if (editing) {
    const v = $('noteText').value.trim();
    if (v) editing.note = v; else delete editing.note;
    save();
    redrawAll();
  }
  closeNote();
};
$('noteText').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('noteSave').click();
  if (e.key === 'Escape') closeNote();
});

// ---------- Lista lateral y exportar ----------
function renderSide() {
  const list = $('sideList');
  list.textContent = '';
  if (!items.length) { list.append(el('div', 'empty', 'Selecciona texto en el PDF y elige un color para subrayarlo. Haz clic en un subrayado para añadirle un comentario.')); return; }
  for (const it of items) {
    const d = el('div', 'item');
    d.dataset.c = it.color;
    d.append(el('small', null, `Página ${it.page}`), document.createTextNode(it.text.length > 240 ? it.text.slice(0, 240) + '…' : it.text));
    if (it.note) d.append(el('div', 'note', '💬 ' + it.note));
    d.onclick = () => {
      const pg = pages[it.page - 1];
      const y = pg.div.offsetTop + it.rects[0][2] * pg.div.offsetHeight - 140;
      scrollTo({ top: y, behavior: 'smooth' });
      setTimeout(() => document.querySelectorAll(`.hl[data-id="${it.id}"]`).forEach((h) => {
        h.classList.add('flash'); setTimeout(() => h.classList.remove('flash'), 1200);
      }), 500);
    };
    list.append(d);
  }
}

function toggleSide(open = !sideOpen()) {
  $('side').hidden = !open;
  if (open) renderSide();
  relayout();
}
$('hlList').onclick = () => toggleSide();
$('sideClose').onclick = () => toggleSide(false);
$('sideCopy').onclick = async () => {
  const txt = items.map((it) => `(p. ${it.page}) ${it.text}${it.note ? `\n   💬 ${it.note}` : ''}`).join('\n\n');
  await navigator.clipboard.writeText(txt);
  $('sideCopy').textContent = '¡Copiado!';
  setTimeout(() => { $('sideCopy').textContent = 'Copiar todo'; }, 1200);
};

function exportNotes(byColor) {
  if (!items.length) { toast('Todavía no hay subrayados que exportar.', null, 3000); return; }
  const title = $('name').textContent;
  const line = (it, withPage) => `- ${withPage ? `(p. ${it.page}) ` : ''}${it.text}` + (it.note ? `\n  > 💬 ${it.note}` : '');
  let md = `# Apuntes: ${title}\n\n_Archivo: ${fileName} · Exportado el ${new Date().toLocaleDateString('es-ES')} con Navaja_\n`;
  if (byColor) {
    for (const c of Object.keys(COLORS)) {
      const list = items.filter((it) => it.color === c);
      if (!list.length) continue;
      md += `\n## ${COLOR_EMOJI[c]} ${COLORS[c]}\n\n` + list.map((it) => line(it, true)).join('\n') + '\n';
    }
  } else {
    const byPage = {};
    items.forEach((it) => (byPage[it.page] ||= []).push(it));
    for (const p of Object.keys(byPage).sort((a, b) => a - b)) {
      md += `\n## Página ${p}\n\n` + byPage[p].map((it) => `${COLOR_EMOJI[it.color]} ` + line(it, false).slice(2)).map((l) => '- ' + l).join('\n') + '\n';
    }
  }
  const base = fileName.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim() || 'documento';
  download(`Apuntes - ${base}.md`, md, 'text/markdown');
}
$('expPage').onclick = () => exportNotes(false);
$('expColor').onclick = () => exportNotes(true);

// ---------- Barra ----------
$('prev').onclick = () => goTo(currentPage() - 1);
$('next').onclick = () => goTo(currentPage() + 1);
$('pageNum').addEventListener('change', () => goTo(Number($('pageNum').value) || 1));
$('pageNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') { goTo(Number($('pageNum').value) || 1); e.target.blur(); } });
$('zoom').onchange = () => setZoom($('zoom').value);
$('zoomIn').onclick = () => stepZoom(1);
$('zoomOut').onclick = () => stepZoom(-1);
$('dark').onclick = () => { const on = document.body.classList.toggle('dark'); S.set({ pdfDark: on }); };
$('download').onclick = () => {
  if (!pdfData) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([pdfData], { type: 'application/pdf' }));
  a.download = fileName;
  a.click();
};
$('chrome').onclick = openInChrome;

let resizeTimer = null;
addEventListener('resize', () => {
  if (zoomMode !== 'width' && zoomMode !== 'page') return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { const c = currentPage(); computeScale(); layout(); goTo(c, false); }, 200);
});
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); return; }
  if (e.target.matches('input, select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) { e.preventDefault(); stepZoom(1); }
  if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); stepZoom(-1); }
  if (e.key === 'Escape') { hideTB(); closeNote(); if (!$('search').hidden) closeSearch(); }
});

load();
