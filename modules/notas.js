// Notas: una nota para esta página y otra para todo el sitio, en un panel flotante.
(() => {
  const HOST = location.hostname || location.protocol;
  const keys = { page: () => 'note:' + QoL.pageKey(), site: () => 'note-site:' + HOST };
  let notes = { page: '', site: '' };
  let ui = null;
  let scope = 'page';
  let saveTimer = null;
  let pos = null;

  function load(cb) {
    chrome.storage.local.get([keys.page(), keys.site(), 'notePos'], (d) => {
      notes.page = d[keys.page()]?.text || '';
      notes.site = d[keys.site()]?.text || '';
      pos = d.notePos || null;
      cb && cb();
    });
  }

  function persist() {
    for (const s of ['page', 'site']) {
      const k = keys[s]();
      if (notes[s].trim()) chrome.storage.local.set({ [k]: { text: notes[s], title: document.title, updated: Date.now() } });
      else chrome.storage.local.remove(k);
    }
    refreshPill();
  }

  function build() {
    ui = QoL.shadow('notas', `
      .panel{position:fixed;right:20px;bottom:20px;width:320px;display:none;flex-direction:column;overflow:hidden}
      .panel.on{display:flex}
      .head{display:flex;align-items:center;gap:4px;padding:6px 6px 6px 10px;cursor:move;user-select:none;background:#26262b}
      .tab{background:none;color:#a8a8b0;padding:4px 10px}
      .tab.sel{background:#3a3a42;color:#fff}
      .grow{flex:1}
      .x{background:none;color:#a8a8b0;font-size:16px;padding:2px 8px}
      textarea{border:0;outline:0;resize:vertical;min-height:170px;max-height:60vh;padding:12px;background:#fff8c5;color:#2b2b2b;
               font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
      .foot{padding:4px 10px;font-size:11px;color:#a8a8b0}
      .pill{position:fixed;right:20px;bottom:20px;display:none;padding:7px 12px;cursor:pointer}
      .pill.on{display:block}`);
    ui.panel = document.createElement('div');
    ui.panel.className = 'card panel';
    ui.panel.innerHTML = `
      <div class="head">
        <button class="tab" data-s="page">Esta página</button>
        <button class="tab" data-s="site">Todo el sitio</button>
        <span class="grow"></span>
        <button class="x" title="Cerrar">×</button>
      </div>
      <textarea placeholder="Escribe aquí… se guarda solo."></textarea>
      <div class="foot"></div>`;
    ui.pill = document.createElement('div');
    ui.pill.className = 'card pill';
    ui.pill.textContent = '📝 Nota';
    ui.root.append(ui.panel, ui.pill);
    ui.ta = ui.panel.querySelector('textarea');
    ui.foot = ui.panel.querySelector('.foot');

    ui.panel.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { scope = t.dataset.s; showScope(); }));
    ui.panel.querySelector('.x').addEventListener('click', closePanel);
    ui.pill.addEventListener('click', openPanel);
    ui.ta.addEventListener('input', () => {
      notes[scope] = ui.ta.value;
      ui.foot.textContent = 'Guardando…';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { persist(); ui.foot.textContent = 'Guardado'; }, 400);
    });
    // evitar que los atajos de la web se activen al escribir
    ['keydown', 'keyup', 'keypress'].forEach((t) => ui.ta.addEventListener(t, (e) => e.stopPropagation()));

    // arrastrar
    const head = ui.panel.querySelector('.head');
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = ui.panel.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (ev) => {
        const x = Math.min(Math.max(0, ev.clientX - dx), innerWidth - r.width);
        const y = Math.min(Math.max(0, ev.clientY - dy), innerHeight - 40);
        Object.assign(ui.panel.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
      };
      const up = () => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        const rr = ui.panel.getBoundingClientRect();
        pos = { x: rr.left / innerWidth, y: rr.top / innerHeight };
        chrome.storage.local.set({ notePos: pos });
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    });
  }

  function showScope() {
    ui.panel.querySelectorAll('.tab').forEach((t) => t.classList.toggle('sel', t.dataset.s === scope));
    ui.ta.value = notes[scope];
    ui.foot.textContent = scope === 'page' ? 'Solo para esta página' : `Para todas las páginas de ${HOST}`;
  }

  function openPanel() {
    if (!ui) build();
    ui.mount();
    if (pos) Object.assign(ui.panel.style, {
      left: Math.min(pos.x * innerWidth, innerWidth - 330) + 'px', top: Math.min(pos.y * innerHeight, innerHeight - 120) + 'px', right: 'auto', bottom: 'auto',
    });
    if (!notes.page && notes.site) scope = 'site';
    showScope();
    ui.panel.classList.add('on');
    ui.pill.classList.remove('on');
    ui.ta.focus();
  }

  function closePanel() {
    if (!ui) return;
    clearTimeout(saveTimer);
    persist();
    ui.panel.classList.remove('on');
    refreshPill();
  }

  function refreshPill() {
    const has = !!(notes.page.trim() || notes.site.trim());
    if (has && !ui) build();
    if (!ui) return;
    ui.pill.classList.toggle('on', has && !ui.panel.classList.contains('on'));
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type === 'note-toggle') {
      if (!QoL.isOn('notas')) return reply({ disabled: true });
      ui && ui.panel.classList.contains('on') ? closePanel() : openPanel();
      reply({});
    } else if (msg?.type === 'note-has') {
      reply({ has: !!(notes.page.trim() || notes.site.trim()) });
    }
  });

  QoL.register('notas', {
    enable() {
      load(() => {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshPill, { once: true });
        else refreshPill();
      });
    },
    disable() { if (ui) { ui.remove(); ui = null; } },
  });
})();
