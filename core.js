// Núcleo compartido por los módulos de página: activar/desactivar en vivo y utilidades.
(() => {
  const mods = {};
  let state = null;

  function apply(name) {
    const m = mods[name];
    if (!m || !state) return;
    const want = !!state[name];
    if (want === m.on) return;
    m.on = want;
    try { want ? m.enable() : m.disable(); } catch (e) { console.error('[Navaja]', name, e); }
  }

  chrome.storage.local.get('modules', (d) => {
    state = qolModules(d.modules);
    Object.keys(mods).forEach(apply);
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !c.modules) return;
    state = qolModules(c.modules.newValue);
    Object.keys(mods).forEach(apply);
  });

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'qol-info') return;
    reply({ host: location.hostname || location.protocol, url: pageKey(), title: document.title });
  });

  function pageKey() {
    return location.origin + location.pathname + location.search;
  }

  // Contenedor con Shadow DOM para que el estilo de la web no afecte a nuestros paneles.
  function shadow(name, css) {
    const host = document.createElement('div');
    host.setAttribute('data-qol-ui', name);
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
    const root = host.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent = BASE_CSS + (css || '');
    root.appendChild(st);
    const mount = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
    mount();
    return { host, root, mount, remove: () => host.remove() };
  }

  const BASE_CSS = `
    *{box-sizing:border-box}
    .card{pointer-events:auto;background:#1d1d20;color:#e9e9ec;border-radius:12px;
          box-shadow:0 8px 30px rgba(0,0,0,.35);font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
    button{font:600 12px system-ui,-apple-system,Segoe UI,sans-serif;border:0;border-radius:8px;
           padding:6px 12px;cursor:pointer;background:#33333a;color:#fff}
    button:hover{background:#44444c}
    button.red{background:#f03e3e} button.red:hover{background:#e03131}`;

  // Aviso pequeño abajo en el centro
  let toastUI = null, toastTimer = null;
  function toast(text, ms = 1800) {
    if (!toastUI) {
      toastUI = shadow('toast', `.t{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:8px 14px;
        opacity:0;transition:opacity .15s;white-space:nowrap}.t.on{opacity:1}`);
      toastUI.el = document.createElement('div');
      toastUI.el.className = 'card t';
      toastUI.root.appendChild(toastUI.el);
    }
    toastUI.mount();
    toastUI.el.textContent = text;
    toastUI.el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastUI.el.classList.remove('on'), ms);
  }

  const isTyping = (e) => {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    return !!(t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName || '')));
  };

  window.QoL = {
    register(name, handlers) { mods[name] = { ...handlers, on: false }; apply(name); },
    isOn: (name) => !!(mods[name] && mods[name].on),
    pageKey, shadow, toast, isTyping,
  };
})();
