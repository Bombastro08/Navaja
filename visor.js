import * as pdfjsLib from './pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdfjs/pdf.worker.min.mjs');

const $ = (id) => document.getElementById(id);
const S = chrome.storage.local;

// ---------- URL del PDF ----------
// Llega como visor.html?file=<url>. Si viene de la redirección automática no está codificada.
const rawParam = location.href.split('?file=')[1] || '';
const FILE = /^(https?|file):/i.test(rawParam) ? rawParam : decodeURIComponent(rawParam);
const KEY = 'hl:' + FILE.split('#')[0];
let fileName = decodeURIComponent((FILE.split('#')[0].split('?')[0].split('/').pop() || 'documento.pdf'));
if (!/\.pdf$/i.test(fileName)) fileName += '.pdf';

let pdf = null;
let pages = [];          // { div, num, w, h (a escala 1), rendered, renderTask }
let scale = 1;
let zoomMode = 'width';
let items = [];          // subrayados
let pdfData = null;      // bytes, para descargar / abrir en Chrome
let editing = null;

// ---------- Carga ----------
function showMsg(html, actions = []) {
  const m = $('msg');
  m.innerHTML = html;
  if (actions.length) {
    const a = document.createElement('div');
    a.className = 'actions';
    actions.forEach(([text, fn]) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; a.append(b); });
    m.append(a);
  }
  m.hidden = false;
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

async function load() {
  const prefs = await S.get(['pdfDark', 'pdfZoom', KEY]);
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
    const div = document.createElement('div');
    div.className = 'page';
    div.dataset.num = i;
    container.append(div);
    pages.push({ div, num: i, w: vp.width, h: vp.height, page: p, rendered: false });
  }
  computeScale();
  layout();
  observe();
  updateCount();
}

// ---------- Zoom y maquetación ----------
function computeScale() {
  const avail = Math.min(window.innerWidth - 48, 1600);
  const p = pages[0];
  if (zoomMode === 'width') scale = Math.min(avail / p.w, 3);
  else if (zoomMode === 'page') scale = Math.min(avail / p.w, (window.innerHeight - 80) / p.h);
  else scale = Number(zoomMode) * (96 / 72);
}

function layout() {
  for (const pg of pages) {
    pg.div.style.width = Math.floor(pg.w * scale) + 'px';
    pg.div.style.height = Math.floor(pg.h * scale) + 'px';
    if (pg.rendered) { pg.renderTask?.cancel(); pg.div.textContent = ''; pg.rendered = false; }
  }
  // volver a pintar las visibles
  requestAnimationFrame(() => pages.forEach((pg) => isNear(pg.div) && render(pg)));
}

function setZoom(mode) {
  const cur = currentPage();
  zoomMode = mode;
  S.set({ pdfZoom: mode });
  $('zoom').value = [...$('zoom').options].some((o) => o.value === String(mode)) ? String(mode) : '';
  if ($('zoom').value === '') {
    const o = document.createElement('option'); o.value = mode; o.textContent = Math.round(mode * 100) + ' %';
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
const isNear = (el) => { const r = el.getBoundingClientRect(); return r.bottom > -800 && r.top < innerHeight + 800; };

let io = null;
function observe() {
  io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) render(pages[Number(e.target.dataset.num) - 1]);
  }, { rootMargin: '800px 0px' });
  pages.forEach((p) => io.observe(p.div));
}

async function render(pg) {
  if (!pg || pg.rendered) return;
  pg.rendered = true;
  const vp = pg.page.getViewport({ scale });
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width * dpr);
  canvas.height = Math.floor(vp.height * dpr);
  const hlLayer = document.createElement('div');
  hlLayer.className = 'hlLayer';
  const textLayer = document.createElement('div');
  textLayer.className = 'textLayer';
  textLayer.style.setProperty('--total-scale-factor', vp.scale);
  const num = document.createElement('div');
  num.className = 'num';
  num.textContent = pg.num;
  pg.div.replaceChildren(canvas, hlLayer, textLayer, num);
  pg.hlLayer = hlLayer;
  pg.textLayer = textLayer;
  drawHighlights(pg);
  try {
    pg.renderTask = pg.page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null, canvas });
    await pg.renderTask.promise;
    const tl = new pdfjsLib.TextLayer({ textContentSource: pg.page.streamTextContent(), container: textLayer, viewport: vp });
    await tl.render();
    const end = document.createElement('div');
    end.className = 'endOfContent';
    textLayer.append(end);
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException') console.warn(e);
  }
}

// ---------- Navegación ----------
function currentPage() {
  const mid = innerHeight / 3;
  for (const p of pages) { const r = p.div.getBoundingClientRect(); if (r.bottom > mid) return p.num; }
  return pages.length;
}
function goTo(n, smooth = true) {
  n = Math.min(Math.max(1, n), pages.length);
  const top = pages[n - 1].div.offsetTop - 60;
  scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
}
addEventListener('scroll', () => { if (pages.length && document.activeElement !== $('pageNum')) $('pageNum').value = currentPage(); }, { passive: true });

// ---------- Subrayados ----------
function save() {
  if (items.length) S.set({ [KEY]: items }); else S.remove(KEY);
  updateCount();
}
function updateCount() { $('hlCount').textContent = items.length; if (!$('side').hidden) renderSide(); }

function drawHighlights(pg) {
  if (!pg.hlLayer) return;
  pg.hlLayer.textContent = '';
  for (const it of items) for (const [p, x, y, w, h] of it.rects) {
    if (p !== pg.num) continue;
    const d = document.createElement('div');
    d.className = 'hl';
    d.dataset.c = it.color;
    d.dataset.id = it.id;
    Object.assign(d.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' });
    pg.hlLayer.append(d);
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
  $('tbCopy').hidden = $('tbDel').hidden = !item;
  const tb = $('tb');
  tb.hidden = false;
  const w = tb.offsetWidth;
  tb.style.left = Math.min(Math.max(8, x - w / 2), innerWidth - w - 8) + 'px';
  tb.style.top = (y > 110 ? y - 50 : y + 14) + 'px';
}
const hideTB = () => { $('tb').hidden = true; editing = null; };

document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#tb')) hideTB();
});
document.addEventListener('mouseup', (e) => {
  if (e.target.closest('#tb, .bar, aside')) return;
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
  if (b.id === 'tbDel') { items = items.filter((x) => x !== editing); save(); redrawAll(); hideTB(); return; }
  if (b.id === 'tbCopy') { await navigator.clipboard.writeText(editing.text); hideTB(); return; }
  const color = b.dataset.c;
  if (editing) { editing.color = color; save(); redrawAll(); hideTB(); return; }
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const rects = selectionRects(sel.getRangeAt(0));
  if (!rects.length) return;
  items.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    rects, color,
    text: sel.toString().replace(/\s+/g, ' ').trim(),
    page: rects[0][0],
    created: Date.now(),
    title: $('name').textContent,
  });
  items.sort((a, b) => a.page - b.page || a.rects[0][2] - b.rects[0][2]);
  save();
  sel.removeAllRanges();
  redrawAll();
  hideTB();
});

// ---------- Lista lateral ----------
function renderSide() {
  const list = $('sideList');
  list.textContent = '';
  if (!items.length) { list.innerHTML = '<div class="empty">Selecciona texto en el PDF y elige un color para subrayarlo.</div>'; return; }
  for (const it of items) {
    const d = document.createElement('div');
    d.className = 'item';
    d.dataset.c = it.color;
    const s = document.createElement('small');
    s.textContent = `Página ${it.page}`;
    d.append(s, document.createTextNode(it.text.length > 240 ? it.text.slice(0, 240) + '…' : it.text));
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
$('hlList').onclick = () => { $('side').hidden = !$('side').hidden; if (!$('side').hidden) renderSide(); };
$('sideClose').onclick = () => { $('side').hidden = true; };
$('sideCopy').onclick = async () => {
  const txt = items.map((it) => `(p. ${it.page}) ${it.text}`).join('\n\n');
  await navigator.clipboard.writeText(txt);
  $('sideCopy').textContent = '¡Copiado!';
  setTimeout(() => { $('sideCopy').textContent = 'Copiar todo'; }, 1200);
};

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
  if (e.target.matches('input, select')) return;
  if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) { e.preventDefault(); stepZoom(1); }
  if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); stepZoom(-1); }
  if (e.key === 'Escape') { hideTB(); $('side').hidden = true; }
});

load();
