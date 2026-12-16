// Lista de módulos compartida por el popup, el service worker, los ajustes y los scripts de página.
const QOL_MODULES = [
  { id: 'borrador',   name: 'Borrador de páginas',      icon: '🧽', def: true,  desc: 'Oculta partes de las webs que no usas. Alt+Shift+E' },
  { id: 'lectura',    name: 'Modo lectura',             icon: '📖', def: true,  desc: 'Muestra solo el texto del artículo, limpio. Alt+Shift+L' },
  { id: 'subrayador', name: 'Subrayador',               icon: '🖍️', def: true,  desc: 'Selecciona texto para subrayarlo; sigue ahí al volver.' },
  { id: 'notas',      name: 'Notas por página',         icon: '📝', def: true,  desc: 'Una nota pegada a cada página o a todo el sitio. Alt+Shift+N' },
  { id: 'pdf',        name: 'Visor de PDF',             icon: '📄', def: true,  desc: 'Abre los PDF en un visor donde puedes subrayar, ver la lista de subrayados y usar modo oscuro.' },
  { id: 'oscuro',     name: 'Modo oscuro',              icon: '🌙', def: true,  desc: 'Oscurece las webs que elijas. Alt+Shift+D' },
  { id: 'video',      name: 'Velocidad de vídeo',       icon: '⏩', def: true,  desc: 'Con el vídeo en pantalla completa: S más lento, D más rápido, R normal.' },
  { id: 'copiar',     name: 'Copiar limpio',            icon: '📋', def: false, desc: 'Al copiar, quita formato y referencias tipo [12].' },
  { id: 'limitador',  name: 'Limitador de tiempo',      icon: '⏳', def: false, desc: 'Minutos máximos al día en las webs que elijas.' },
];

const QOL_DEFAULTS = Object.fromEntries(QOL_MODULES.map((m) => [m.id, m.def]));

function qolModules(stored) {
  return { ...QOL_DEFAULTS, ...(stored || {}) };
}

function qolToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function qolDomainMatch(host, domain) {
  host = (host || '').replace(/^www\./, '');
  domain = (domain || '').replace(/^www\./, '').trim().toLowerCase();
  return !!domain && (host === domain || host.endsWith('.' + domain));
}
