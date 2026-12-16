importScripts('defaults.js');

const CONTENT_FILES = chrome.runtime.getManifest().content_scripts[0].js;
let modules = { ...QOL_DEFAULTS };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (k) => chrome.storage.local.get(k);

async function loadModules() {
  modules = qolModules((await get('modules')).modules);
  return modules;
}

// Envía un mensaje al marco principal de la pestaña; si los scripts no están (pestaña
// abierta antes de instalar), los inyecta y reintenta.
async function send(tabId, msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
      await sleep(80);
      return await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
    } catch {
      return null;
    }
  }
}

// ---------------- Menú contextual ----------------
// Se serializa: al instalar se llama desde varios sitios a la vez y, sin esto,
// Chrome avisa de "duplicate id" al crear dos veces la misma opción.
let menuChain = Promise.resolve();
function setupMenus() {
  menuChain = menuChain.then(async () => {
    await chrome.contextMenus.removeAll();
    const items = [
      { id: 'borrador-hide', title: 'Ocultar este elemento', contexts: ['all'], visible: modules.borrador },
      { id: 'borrador-pick', title: 'Modo borrar (elegir varios)', contexts: ['all'], visible: modules.borrador },
      { id: 'reader', title: 'Abrir modo lectura', contexts: ['page'], visible: modules.lectura },
    ];
    for (const it of items) chrome.contextMenus.create(it, () => void chrome.runtime.lastError);
  }).catch(() => {});
  return menuChain;
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === 'borrador-hide') send(tab.id, { type: 'hide-context-target' });
  if (info.menuItemId === 'borrador-pick') send(tab.id, { type: 'start-picker' });
  if (info.menuItemId === 'reader') send(tab.id, { type: 'reader-toggle' });
});

// ---------------- Atajos de teclado ----------------
const COMMANDS = { 'toggle-picker': 'toggle-picker', reader: 'reader-toggle', dark: 'dark-toggle', note: 'note-toggle' };
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && COMMANDS[command]) send(tab.id, { type: COMMANDS[command] });
});

// ---------------- Instalación / arranque ----------------
chrome.runtime.onInstalled.addListener(async () => {
  await loadModules();
  setupMenus();
  syncPdfRule();
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  // Activar en las pestañas ya abiertas sin tener que recargarlas
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: CONTENT_FILES }).catch(() => {});
    chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['modules/video.js'] }).catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await loadModules();
  setupMenus();
  chrome.alarms.create('tick', { periodInMinutes: 1 });
});

chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.modules) { modules = qolModules(c.modules.newValue); setupMenus(); }
  if (c.modules || c.pdfAuto) syncPdfRule();
});

// ---------------- Visor de PDF ----------------
const visorUrl = (url) => chrome.runtime.getURL('visor.html') + '?file=' + encodeURIComponent(url);

// Los PDF de internet se redirigen al visor con una regla de red (así el botón Atrás funciona bien)
async function syncPdfRule() {
  const { pdfAuto = true } = await get('pdfAuto');
  const addRules = modules.pdf && pdfAuto ? [{
    id: 1,
    priority: 1,
    action: { type: 'redirect', redirect: { regexSubstitution: chrome.runtime.getURL('visor.html') + '?file=\\0' } },
    condition: { regexFilter: '^https?://[^?#]*\\.pdf([?#].*)?$', isUrlFilterCaseSensitive: false, resourceTypes: ['main_frame'] },
  }] : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1], addRules }).catch(console.warn);
}

// "Abrir en el visor de Chrome": dejar pasar esa URL una vez
let bypassId = 100;
async function bypass(url) {
  const id = bypassId++;
  const esc = url.split('#')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{
    id, priority: 2, action: { type: 'allow' }, condition: { regexFilter: '^' + esc + '(#.*)?$', resourceTypes: ['main_frame'] },
  }] });
  setTimeout(() => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] }), 20000);
}

// Los PDF del ordenador (file://) no pasan por la red: se detectan al cambiar la URL de la pestaña
const fileRedirected = new Set();
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url || !/^file:[^?#]*\.pdf$/i.test(info.url.split('#')[0])) return;
  await loadModules();
  const { pdfAuto = true } = await get('pdfAuto');
  if (!modules.pdf || !pdfAuto) return;
  const k = tabId + '|' + info.url;
  if (fileRedirected.has(k)) return; // ha vuelto atrás a propósito: dejarlo en el visor de Chrome
  fileRedirected.add(k);
  chrome.tabs.update(tabId, { url: visorUrl(info.url) });
});

// ---------------- Limitador (cada minuto) ----------------
async function usageToday() {
  let { usage } = await get('usage');
  if (!usage || usage.date !== qolToday()) usage = { date: qolToday(), sites: {}, extra: {} };
  return usage;
}

async function limitStatus(host) {
  const { limits = {} } = await get('limits');
  const domain = Object.keys(limits).find((d) => qolDomainMatch(host, d));
  if (!domain) return { blocked: false };
  const usage = await usageToday();
  const used = usage.sites[domain] || 0;
  const limit = Number(limits[domain]) || 0;
  const allowed = limit + (usage.extra[domain] || 0);
  return { domain, used, limit, allowed, blocked: used >= allowed };
}

async function tickLimiter() {
  if (!modules.limitador) return;
  if ((await chrome.idle.queryState(120)) === 'idle') return;
  const win = await chrome.windows.getLastFocused().catch(() => null);
  if (!win?.focused) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  if (!tab?.url?.startsWith('http')) return;
  const host = new URL(tab.url).hostname;
  const { limits = {} } = await get('limits');
  const domain = Object.keys(limits).find((d) => qolDomainMatch(host, d));
  if (!domain) return;
  const usage = await usageToday();
  usage.sites[domain] = (usage.sites[domain] || 0) + 1;
  await chrome.storage.local.set({ usage });
  const st = await limitStatus(host);
  if (st.blocked) {
    for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
      try { if (qolDomainMatch(new URL(t.url).hostname, domain)) chrome.tabs.sendMessage(t.id, { type: 'limit-block', ...st }, { frameId: 0 }).catch(() => {}); } catch {}
    }
  }
}

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'tick') return;
  await loadModules();
  tickLimiter().catch(console.error);
});

// ---------------- Mensajes ----------------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    switch (msg?.type) {
      case 'limit-status': return limitStatus(msg.host);
      case 'limit-extend': {
        const usage = await usageToday();
        usage.extra[msg.domain] = (usage.extra[msg.domain] || 0) + (msg.minutes || 5);
        await chrome.storage.local.set({ usage });
        return {};
      }
      case 'pdf-bypass': await bypass(msg.url); return {};
      case 'pdf-open': chrome.tabs.update(msg.tabId, { url: visorUrl(msg.url) }); return {};
      case 'close-this-tab': if (sender.tab) chrome.tabs.remove(sender.tab.id); return {};
      default: return undefined;
    }
  })().then((r) => { if (r !== undefined) reply(r); else reply(); });
  return true;
});

loadModules().then(() => { setupMenus(); syncPdfRule(); });
chrome.alarms.get('tick').then((a) => { if (!a) chrome.alarms.create('tick', { periodInMinutes: 1 }); });
