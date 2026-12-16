// Copiar limpio: texto sin formato y sin referencias tipo [12] o [cita requerida].
(() => {
  function clean(t) {
    return t
      .replace(/\[(\d+|[a-z]|nota \d+|n\. \d+|cita requerida|citation needed|editar|edit|cita|sic)\]/gi, '')
      .replace(/ /g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/ ([.,;:])/g, '$1')
      .trim();
  }

  function onCopy(e) {
    if (QoL.isTyping(e)) return;
    const text = getSelection()?.toString();
    if (!text) return;
    e.clipboardData.setData('text/plain', clean(text));
    e.preventDefault();
    QoL.toast('📋 Copiado sin formato', 1200);
  }

  QoL.register('copiar', {
    enable() { document.addEventListener('copy', onCopy, true); },
    disable() { document.removeEventListener('copy', onCopy, true); },
  });
})();
