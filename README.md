<p align="center">
  <img src="icons/128.png" width="96" alt="Navaja">
</p>

<h1 align="center">Navaja</h1>

<p align="center">
  Extensión para Chrome con herramientas para <b>leer y estudiar en la web</b>.<br>
  Cada herramienta se activa o desactiva cuando quieras, sin recargar la página.
</p>

<p align="center">
  <img src="docs/panel.png" width="300" alt="Panel de Navaja">
  &nbsp;&nbsp;
  <img src="docs/herramientas.png" width="300" alt="Activar y desactivar herramientas">
</p>

---

## 🆕 Novedades de la versión 2.4.0

El visor de PDF ahora tiene **buscador** (<kbd>Ctrl</kbd>+<kbd>F</kbd>), **índice y miniaturas** de las páginas, **comentarios** en los subrayados, **exportar apuntes** por páginas o por colores, y **vuelve a la página donde lo dejaste**.

¿Ya la tenías instalada? Mira [cómo actualizar](#actualizar). Historial completo en [CHANGELOG.md](CHANGELOG.md).

## Qué hace

| | Herramienta | Para qué sirve |
|---|---|---|
| 🧽 | **Borrador de páginas** | Haz clic en cualquier parte de una web (botones, logos, banners, imágenes…) para ocultarla. Seguirá oculta cada vez que vuelvas, y tienes una lista para deshacerlo. |
| 📖 | **Modo lectura** | Muestra solo el texto del artículo, sin menús ni anuncios. Puedes cambiar el tamaño de letra, el ancho y el tema (claro, sepia u oscuro). |
| 🖍️ | **Subrayador** | Selecciona texto y elige un color. Los subrayados se guardan y vuelven a aparecer al volver a la página. |
| 📄 | **Visor de PDF** | Los PDF se abren en un visor propio con buscador (sin importar tildes ni mayúsculas), índice y miniaturas de las páginas, subrayados con comentarios, exportación de apuntes por páginas o por colores, modo oscuro, y vuelve a la página donde lo dejaste. |
| 📝 | **Notas** | Una nota pegada a cada página (o a todo un sitio) que aparece cuando vuelves. |
| 🌙 | **Modo oscuro** | Oscurece las webs que elijas, o todas. Las fotos y los vídeos mantienen sus colores. |
| ⏩ | **Velocidad de vídeo** | Con el vídeo en pantalla completa: <kbd>S</kbd> más lento, <kbd>D</kbd> más rápido, <kbd>R</kbd> normal. Funciona también en vídeos incrustados (YouTube, Vimeo…). |
| 📋 | **Copiar limpio** | Al copiar texto, lo pega sin formato y sin referencias tipo `[12]`. |
| ⏳ | **Limitador de tiempo** | Pon un máximo de minutos al día para las webs que te distraen. |

### Capturas

| Borrador de páginas | Subrayador y notas |
|---|---|
| ![Borrador](docs/borrador.png) | ![Subrayador y notas](docs/subrayador-notas.png) |
| **Modo lectura** | **Visor de PDF** |
| ![Modo lectura](docs/lectura.png) | ![Visor de PDF](docs/visor-pdf.png) |

## Instalación

Navaja no está en la Chrome Web Store, así que se instala a mano (son 2 minutos):

1. Arriba en esta página pulsa el botón verde **Code → Download ZIP**.
2. Descomprímelo en una carpeta que no vayas a borrar (por ejemplo, en *Documentos*). Se creará la carpeta `navaja-main`.
3. Abre `chrome://extensions` en Chrome.
4. Activa **Modo de desarrollador** (arriba a la derecha).
5. Pulsa **Cargar descomprimida** y elige la carpeta `navaja-main`.
6. (Opcional) Fíjala en la barra con el icono del puzle 🧩.

Para abrir PDF que tengas **en tu ordenador**, entra en *Detalles* de Navaja y activa **Permitir acceso a URLs de archivos**.

Funciona también en Edge, Brave y Opera (cualquier navegador basado en Chromium).

### Actualizar

Descarga de nuevo el ZIP, sustituye los archivos de la carpeta y pulsa ↻ en Navaja en `chrome://extensions`. Tus datos (elementos ocultos, subrayados, notas…) se conservan siempre que uses **la misma carpeta**.

## Atajos de teclado

| Atajo | Acción |
|---|---|
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Modo borrar |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | Modo lectura |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd> | Nota de la página |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> | Modo oscuro en la web actual |

Se pueden cambiar en `chrome://extensions/shortcuts`. También tienes las opciones de clic derecho **Ocultar este elemento** y **Abrir modo lectura**.

## Privacidad

Navaja **no recoge ni envía ningún dato**. Todo (elementos ocultos, subrayados, notas, límites de tiempo, ajustes) se guarda solo en tu navegador, con `chrome.storage.local`. No hay servidores, cuentas, analíticas ni publicidad.

Desde *Más ajustes → Copia de seguridad* puedes exportar todos tus datos a un archivo y recuperarlos en otro ordenador.

### Por qué pide cada permiso

| Permiso | Uso |
|---|---|
| Acceso a todas las webs | Para aplicar el borrador, el subrayador, las notas o el modo oscuro en la web que estés viendo. |
| `storage`, `unlimitedStorage` | Guardar tus datos en el navegador. |
| `scripting`, `activeTab` | Activar las herramientas en pestañas que ya estaban abiertas. |
| `contextMenus` | Opciones del clic derecho. |
| `alarms`, `idle` | Contar los minutos del limitador (solo mientras usas el ordenador). |
| `declarativeNetRequestWithHostAccess` | Abrir los PDF en el visor de Navaja en lugar del de Chrome. |

## Estructura del código

```
manifest.json      Configuración de la extensión
background.js      Service worker: atajos, menú contextual, limitador, redirección de PDF
defaults.js        Lista de herramientas y valores por defecto
core.js            Activar/desactivar módulos en vivo y utilidades comunes
modules/           Una herramienta por archivo (borrador, lectura, subrayador…)
popup.*            Panel que se abre al pulsar el icono
opciones.*         Página de ajustes y datos guardados
visor.*            Visor de PDF
pdfjs/             PDF.js (motor de PDF de Mozilla)
```

Cada módulo se registra con `QoL.register(nombre, { enable, disable })`, así que añadir una herramienta nueva es crear un archivo en `modules/`, añadirlo a `manifest.json` y a la lista de `defaults.js`.

## Créditos y licencia

- Código de Navaja: licencia [MIT](LICENSE).
- Visor de PDF basado en [PDF.js](https://github.com/mozilla/pdf.js) de Mozilla, con licencia Apache 2.0 (ver `pdfjs/LICENSE`).
