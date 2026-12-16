const $ = (id) => document.getElementById(id);
const S = chrome.storage.local;
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null));
  return e;
};
const delBtn = (fn) => { const b = el('button', { className: 'x', textContent: '×', title: 'Borrar' }); b.addEventListener('click', fn); return b; };
const emptyRow = (text, cols = 3) => el('tr', {}, el('td', { colSpan: cols, className: 'empty', textContent: text }));
const download = (name, text, type) => {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
};

async function render() {
  const all = await S.get(null);
  const modules = qolModules(all.modules);

  document.querySelectorAll('[data-mod]').forEach((s) => { s.textContent = modules[s.dataset.mod] ? '' : '(desactivado)'; });
  document.querySelector('#c-limitador .off').textContent = modules.limitador ? '' : '(desactivado)';

  // Limitador
  const limits = all.limits || {};
  const usage = all.usage?.date === qolToday() ? all.usage : { sites: {}, extra: {} };
  const lt = $('limits'); lt.textContent = '';
  Object.entries(limits).forEach(([d, m]) => lt.append(el('tr', {},
    el('td', { textContent: d }), el('td', { className: 'r', textContent: `${m} min` }),
    el('td', { className: 'r', textContent: `${usage.sites[d] || 0} min` }),
    el('td', { className: 'r' }, delBtn(async () => { delete limits[d]; await S.set({ limits }); render(); })))));
  if (!lt.children.length) lt.append(emptyRow('Ninguna web limitada.', 4));

  // PDF
  $('pdfAuto').checked = all.pdfAuto !== false;
  const fileOk = await chrome.extension.isAllowedFileSchemeAccess();
  $('fileAccess').textContent = fileOk ? '✅ Puede abrir PDF de tu ordenador.'
    : 'Para abrir PDF de tu ordenador, activa “Permitir acceso a URLs de archivos” en los detalles de Navaja.';
  $('fileAccessBtn').hidden = fileOk;

  // Oscuro
  const dark = { all: false, sites: {}, ...(all.dark || {}) };
  $('darkAll').checked = dark.all;
  const dt = $('darkSites'); dt.textContent = '';
  Object.entries(dark.sites).forEach(([h, v]) => dt.append(el('tr', {},
    el('td', { textContent: h }), el('td', { className: 'muted', textContent: v ? 'Siempre oscuro' : 'Nunca oscuro' }),
    el('td', { className: 'r' }, delBtn(async () => { delete dark.sites[h]; await S.set({ dark }); render(); })))));

  // Vídeo
  $('vStep').value = String(all.videoStep || 0.25);
  $('vMode').value = all.videoMode || 'fullscreen';

  // Subrayados
  const hlKeys = Object.keys(all).filter((k) => k.startsWith('hl:'));
  const ht = $('hls'); ht.textContent = '';
  hlKeys.forEach((k) => {
    const url = k.slice(3), list = all[k];
    ht.append(el('tr', {},
      el('td', { className: 'clip' }, el('a', { href: url, target: '_blank', textContent: list[0]?.title || url })),
      el('td', { className: 'r muted', textContent: `${list.length}` }),
      el('td', { className: 'r' }, delBtn(async () => { if (confirm('¿Borrar los subrayados de esta página?')) { await S.remove(k); render(); } }))));
  });
  if (!hlKeys.length) ht.append(emptyRow('Todavía no has subrayado nada.'));

  // Notas
  const noteKeys = Object.keys(all).filter((k) => k.startsWith('note:') || k.startsWith('note-site:'));
  const nt = $('notes'); nt.textContent = '';
  noteKeys.forEach((k) => {
    const site = k.startsWith('note-site:');
    const where = site ? k.slice(10) : k.slice(5);
    nt.append(el('tr', {},
      el('td', { className: 'clip' }, site ? el('b', { textContent: `Sitio: ${where}` }) : el('a', { href: where, target: '_blank', textContent: all[k].title || where }),
        el('div', { className: 'muted clip', textContent: all[k].text.slice(0, 120) })),
      el('td', { className: 'r' }, delBtn(async () => { if (confirm('¿Borrar esta nota?')) { await S.remove(k); render(); } }))));
  });
  if (!noteKeys.length) nt.append(emptyRow('No hay notas.', 2));

  // Borrador
  const siteKeys = Object.keys(all).filter((k) => k.startsWith('site:'));
  const st = $('sites'); st.textContent = '';
  siteKeys.forEach((k) => st.append(el('tr', {},
    el('td', { textContent: k.slice(5) }),
    el('td', { className: 'r muted', textContent: `${all[k].rules?.length || 0} ocultos${all[k].enabled === false ? ' · pausado' : ''}` }),
    el('td', { className: 'r' }, el('button', { className: 'small', textContent: 'Mostrar todo' }))))
  );
  st.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', async () => {
    if (confirm('¿Volver a mostrar todo lo oculto en esta web?')) { await S.remove(siteKeys[i]); render(); }
  }));
  if (!siteKeys.length) st.append(emptyRow('No has ocultado nada todavía.'));
}

// ---- eventos ----
$('limAdd').addEventListener('click', async () => {
  let d = $('limDomain').value.trim().toLowerCase();
  try { if (d.includes('/')) d = new URL(d.includes('://') ? d : 'https://' + d).hostname; } catch {}
  d = d.replace(/^www\./, '');
  if (!d) return;
  const { limits = {} } = await S.get('limits');
  limits[d] = Math.max(1, Number($('limMin').value) || 30);
  await S.set({ limits });
  $('limDomain').value = '';
  render();
});

$('darkAll').addEventListener('change', async () => {
  const { dark = {} } = await S.get('dark');
  await S.set({ dark: { sites: {}, ...dark, all: $('darkAll').checked } });
});

$('pdfAuto').addEventListener('change', () => S.set({ pdfAuto: $('pdfAuto').checked }));
$('fileAccessBtn').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id }));
$('vStep').addEventListener('change', () => S.set({ videoStep: Number($('vStep').value) }));
$('vMode').addEventListener('change', () => S.set({ videoMode: $('vMode').value }));

$('hlExport').addEventListener('click', async () => {
  const all = await S.get(null);
  let md = `# Subrayados\n\n_Exportado el ${new Date().toLocaleString('es-ES')}_\n`;
  for (const k of Object.keys(all).filter((x) => x.startsWith('hl:'))) {
    const list = all[k];
    md += `\n## [${(list[0]?.title || k.slice(3)).replace(/[[\]]/g, '')}](${k.slice(3)})\n\n`;
    list.forEach((h) => { md += `- ${h.text.replace(/\s+/g, ' ').trim()}\n`; });
  }
  download('subrayados.md', md, 'text/markdown');
});

$('exp').addEventListener('click', async () => {
  const all = await S.get(null);
  download(`navaja-copia-${qolToday()}.json`, JSON.stringify({ navaja: 1, data: all }, null, 1), 'application/json');
});
$('imp').addEventListener('click', () => $('impFile').click());
$('impFile').addEventListener('change', async () => {
  const f = $('impFile').files[0];
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j || j.navaja !== 1 || typeof j.data !== 'object') throw new Error();
    if (!confirm('Esto añadirá los datos de la copia (y sustituirá los que coincidan). ¿Seguir?')) return;
    await S.set(j.data);
    $('impOk').textContent = 'Copia importada';
    render();
  } catch {
    $('impOk').textContent = 'Ese archivo no es una copia de Navaja';
  }
});

chrome.storage.onChanged.addListener((_c, a) => { if (a === 'local') render(); });
render();
