// Modo oscuro por sitio (invierte colores y deja fotos y vídeos como están).
(() => {
  const HOST = location.hostname || location.protocol;
  let cfg = { all: false, sites: {} };
  let on = false;
  const style = document.createElement('style');
  style.setAttribute('data-qol', 'oscuro');
  style.textContent = `
    html:not([data-qol-reader]){filter:invert(1) hue-rotate(180deg)!important;background:#e9e9e9!important}
    html:not([data-qol-reader]) :is(img,video,picture,canvas,iframe,embed,object,svg image,[style*="background-image"],[data-qol-ui],[data-borrador-ui]){filter:invert(1) hue-rotate(180deg)!important}
    html:not([data-qol-reader]) picture img{filter:none!important}`;

  const wanted = () => on && (cfg.sites[HOST] ?? cfg.all);

  function render() {
    if (wanted()) { if (!style.isConnected) (document.head || document.documentElement).appendChild(style); }
    else style.remove();
  }

  chrome.storage.local.get('dark', (d) => { cfg = { all: false, sites: {}, ...(d.dark || {}) }; render(); });
  chrome.storage.onChanged.addListener((c, a) => {
    if (a === 'local' && c.dark) { cfg = { all: false, sites: {}, ...(c.dark.newValue || {}) }; render(); }
  });
  document.addEventListener('DOMContentLoaded', render);

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type === 'dark-get') return reply({ on: !!(cfg.sites[HOST] ?? cfg.all), host: HOST });
    if (msg?.type !== 'dark-toggle') return;
    if (!on) return reply({ disabled: true });
    const now = !(cfg.sites[HOST] ?? cfg.all);
    cfg.sites[HOST] = now;
    chrome.storage.local.set({ dark: cfg });
    render();
    QoL.toast(now ? '🌙 Modo oscuro activado en esta web' : '☀️ Modo oscuro desactivado en esta web');
    reply({ on: now });
  });

  QoL.register('oscuro', { enable() { on = true; render(); }, disable() { on = false; render(); } });
})();
