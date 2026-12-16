const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null));
  return e;
};
const sw = (checked, onchange) => {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onchange(input.checked));
  return el('label', { className: 'switch' }, input, el('span', { className: 'slider' }));
};
const rel = (ts) => new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

let tab, info = null, modules;

async function toTab(msg) {
  try { return await chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 }); } catch { return null; }
}

async function ensureContent() {
  const r = await toTab({ type: 'qol-info' });
  if (r) return r;
  try {
    const files = chrome.runtime.getManifest().content_scripts[0].js;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files });
    await new Promise((r) => setTimeout(r, 100));
    return await toTab({ type: 'qol-info' });
  } catch { return null; }
}

function showPane(name) {
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('sel', b.dataset.pane === name));
  ['web', 'mods'].forEach((p) => { $(p).hidden = p !== name; });
  if (name === 'web') renderWeb();
  if (name === 'mods') renderMods();
}

// ---------------- Esta web ----------------
async function renderWeb() {
  const box = $('web');
  box.textContent = '';
  if (!info) {
    const url = tab?.url || '';
    if (url.startsWith(chrome.runtime.getURL('visor.html'))) {
      box.append(el('div', { className: 'empty', textContent: 'Estás en el visor de PDF de Navaja. Selecciona texto para subrayarlo; con el botón 🖍️ de arriba ves todos los subrayados.' }));
      return;
    }
    if (modules.pdf && /^(https?|file):/.test(url)) {
      const b = el('button', { className: 'tile' }, el('span', { className: 'ic', textContent: '📄' }), el('span', { textContent: 'Abrir en el visor de PDF de Navaja' }),
        el('small', { textContent: 'Para subrayar este PDF' }));
      b.dataset.tip = 'Si esta pestaña es un PDF, ábrelo en el visor de Navaja para poder subrayarlo y usar el modo oscuro.';
      b.style.width = '100%';
      b.addEventListener('click', async () => { await chrome.runtime.sendMessage({ type: 'pdf-open', tabId: tab.id, url }); window.close(); });
      box.append(b, el('div', { className: 'empty', textContent: 'Las demás herramientas no funcionan en el visor de PDF de Chrome.' }));
      return;
    }
    box.append(el('div', { className: 'empty', textContent: 'Chrome no deja usar extensiones en esta página (páginas internas, Chrome Web Store…). Puedes activar o desactivar herramientas en la otra pestaña.' }));
    return;
  }
  const m = modules;
  const grid = el('div', { className: 'grid' });
  const tile = (ic, title, sub, fn, tip) => {
    const b = el('button', { className: 'tile' }, el('span', { className: 'ic', textContent: ic }), el('span', { textContent: title }), sub ? el('small', { textContent: sub }) : null);
    b.addEventListener('click', fn);
    if (tip) b.dataset.tip = tip;
    grid.append(b);
  };
  const act = (type) => async () => { await toTab({ type }); window.close(); };
  if (m.borrador) tile('🧽', 'Ocultar elementos', 'Alt+Shift+E', act('start-picker'),
    'Haz clic en cualquier parte de la web (botones, logos, imágenes…) para ocultarla. Seguirá oculta cada vez que vuelvas, y puedes deshacerlo.');
  if (m.lectura) tile('📖', 'Modo lectura', 'Alt+Shift+L', act('reader-toggle'),
    'Muestra solo el texto del artículo, sin menús ni anuncios. Puedes cambiar el tamaño de letra, el ancho y los colores.');
  if (m.notas) {
    const has = (await toTab({ type: 'note-has' }))?.has;
    tile('📝', has ? 'Ver nota' : 'Nota', has ? 'Esta web tiene una nota' : 'Alt+Shift+N', act('note-toggle'),
    'Abre una nota pegada a esta página (o a toda la web). Se guarda sola y vuelve a aparecer cuando entres.');
  }
  if (grid.children.length) box.append(grid);

  const rows = el('div');
  const row = (ic, title, sub, right, tip) => {
    const r = el('div', { className: 'row mod' },
      el('span', { className: 'ic', textContent: ic }),
      el('div', { className: 'txt' }, el('div', { textContent: title }), sub ? el('small', { textContent: sub }) : null), right);
    if (tip) r.dataset.tip = tip;
    rows.append(r);
  };

  if (m.oscuro) {
    const d = await toTab({ type: 'dark-get' });
    row('🌙', 'Modo oscuro en esta web', null, sw(!!d?.on, () => toTab({ type: 'dark-toggle' })),
      'Pone esta web con fondo oscuro. Las fotos y los vídeos se siguen viendo con sus colores normales.');
  }
  if (m.borrador) {
    const key = 'site:' + info.host;
    const data = (await chrome.storage.local.get(key))[key] || { rules: [], enabled: true };
    const n = data.rules?.length || 0;
    row('🧽', 'Elementos ocultos', n ? `${n} oculto${n > 1 ? 's' : ''} aquí · la lista sale en el modo borrar` : 'Nada oculto en esta web',
      sw(data.enabled !== false, (v) => {
        data.enabled = v;
        if (!data.rules.length && v) chrome.storage.local.remove(key); else chrome.storage.local.set({ [key]: data });
      }),
      'Apágalo para ver esta web tal cual, sin perder la lista de lo que tienes oculto.');
  }
  if (m.subrayador) {
    const c = (await toTab({ type: 'hl-count' }))?.count || 0;
    row('🖍️', c ? `${c} subrayado${c > 1 ? 's' : ''} en esta página` : 'Subrayador', 'Selecciona texto en la página para subrayarlo', null,
      'Selecciona un texto y elige un color en la barrita que aparece. Haz clic en un subrayado para cambiarle el color o quitarlo.');
  }
  if (m.video) {
    const { videoMode } = await chrome.storage.local.get('videoMode');
    row('⏩', 'Velocidad de vídeo', `S más lento · D más rápido · R normal · ${videoMode === 'playing' ? 'en pantalla completa o mientras se reproduce' : 'en pantalla completa'}`, null,
      videoMode === 'playing' ? 'Mientras ves un vídeo, pulsa S para ir más lento, D más rápido y R para volver a la velocidad normal.' : 'Pon el vídeo en pantalla completa y pulsa S para ir más lento, D más rápido y R para volver a la velocidad normal.');
  }
  if (m.limitador && /^https?:/.test(tab.url || '')) {
    const { limits = {} } = await chrome.storage.local.get('limits');
    const domain = Object.keys(limits).find((d) => qolDomainMatch(info.host, d));
    if (domain) {
      const { usage } = await chrome.storage.local.get('usage');
      const used = usage?.date === qolToday() ? usage.sites[domain] || 0 : 0;
      row('⏳', `Límite: ${limits[domain]} min al día`, `Hoy llevas ${used} min en ${domain}`, null,
        'Cuando llegues al límite, la web se tapa hasta mañana (puedes pedir 5 minutos más). Cámbialo o quítalo en Más ajustes.');
    } else {
      const input = el('input', { type: 'number', min: 1, value: 30 });
      const btn = el('button', { className: 'small', textContent: 'Limitar' });
      btn.addEventListener('click', async () => {
        const { limits = {} } = await chrome.storage.local.get('limits');
        limits[info.host.replace(/^www\./, '')] = Math.max(1, Number(input.value) || 30);
        await chrome.storage.local.set({ limits });
        renderWeb();
      });
      row('⏳', 'Limitar tiempo en esta web', 'Minutos al día', el('div', { className: 'limit' }, input, btn),
        'Pon un máximo de minutos al día para esta web. Cuando se acaban, la web se tapa hasta el día siguiente.');
    }
  }
  if (rows.children.length) box.append(rows);
  if (!box.children.length) box.append(el('div', { className: 'empty', textContent: 'No tienes activada ninguna herramienta de página. Actívalas en “Herramientas”.' }));
}

// ---------------- Herramientas (activar / desactivar) ----------------
function renderMods() {
  const box = $('mods');
  box.textContent = '';
  for (const mod of QOL_MODULES) {
    box.append(el('div', { className: 'row mod' },
      el('span', { className: 'ic', textContent: mod.icon }),
      el('div', { className: 'txt' }, el('div', { textContent: mod.name }), el('small', { textContent: mod.desc })),
      sw(!!modules[mod.id], async (v) => {
        modules[mod.id] = v;
        await chrome.storage.local.set({ modules });
      })));
  }
}

// ---------------- Explicación al pasar el ratón ----------------
const tipBox = el('div', { className: 'tipbox' });
document.body.append(tipBox);
let tipTimer = null;
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-tip]');
  clearTimeout(tipTimer);
  if (!t) { tipBox.classList.remove('on'); return; }
  tipTimer = setTimeout(() => {
    tipBox.textContent = t.dataset.tip;
    tipBox.classList.add('on');
    const r = t.getBoundingClientRect();
    const h = tipBox.offsetHeight;
    const below = r.bottom + 6 + h < innerHeight;
    tipBox.style.top = (below ? r.bottom + 6 : Math.max(6, r.top - h - 6)) + 'px';
  }, 350);
});
document.addEventListener('mouseleave', () => { clearTimeout(tipTimer); tipBox.classList.remove('on'); });

// ---------------- Inicio ----------------
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.pane)));
$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const st = await chrome.storage.local.get('modules');
  modules = qolModules(st.modules);
  info = tab?.id ? await ensureContent() : null;
  $('host').textContent = info ? info.host : 'Página del navegador';
  showPane(info || /^(https?|file):|^chrome-extension:/.test(tab?.url || '') ? 'web' : 'mods');
})();
