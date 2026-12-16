// Limitador: si ya se ha gastado el tiempo de hoy en esta web, la tapa con un aviso.
(() => {
  if (window.top !== window) return;
  const HOST = location.hostname;
  let ui = null;

  function block(info) {
    if (ui) return;
    document.querySelectorAll('video, audio').forEach((m) => m.pause());
    ui = QoL.shadow('limitador', `
      .wall{position:fixed;inset:0;pointer-events:auto;display:flex;align-items:center;justify-content:center;
            background:rgba(15,15,18,.96);backdrop-filter:blur(6px)}
      .box{max-width:420px;padding:28px;text-align:center;background:#1d1d20}
      h2{margin:0 0 6px;font-size:22px}
      p{color:#a8a8b0;margin:0 0 18px}
      .row{display:flex;gap:8px;justify-content:center}`);
    const wall = document.createElement('div');
    wall.className = 'wall';
    wall.innerHTML = `<div class="card box">
        <div style="font-size:40px">⏳</div>
        <h2>Se acabó el tiempo de hoy</h2>
        <p></p>
        <div class="row"><button class="more">5 minutos más</button><button class="red close">Cerrar pestaña</button></div>
      </div>`;
    wall.querySelector('p').textContent = `Ya has usado tus ${info.limit} min de hoy en ${info.domain}.`;
    wall.querySelector('.more').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'limit-extend', domain: info.domain, minutes: 5 }, () => unblock());
    });
    wall.querySelector('.close').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'close-this-tab' }));
    ui.root.appendChild(wall);
    // seguir pausando lo que intente reproducirse
    document.addEventListener('play', pause, true);
  }

  const pause = (e) => { if (ui && e.target.pause) e.target.pause(); };

  function unblock() {
    document.removeEventListener('play', pause, true);
    ui?.remove();
    ui = null;
  }

  function check() {
    chrome.runtime.sendMessage({ type: 'limit-status', host: HOST }, (r) => {
      if (chrome.runtime.lastError || !r) return;
      if (r.blocked) block(r); else unblock();
    });
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'limit-block') return;
    if (QoL.isOn('limitador')) block(msg);
    reply({});
  });

  QoL.register('limitador', {
    enable() {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check, { once: true });
      else check();
    },
    disable: unblock,
  });
})();
