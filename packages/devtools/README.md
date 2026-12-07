# Meeko DevTools para Chrome

Panel local de Chrome DevTools para inspeccionar y editar componentes `.meeko` hidratados en desarrollo. Versión `1.0.0`, que implementa el protocolo DevTools 1. No requiere instalación de dependencias ni compilación.

## Cargar la extensión

1. Abre `chrome://extensions` y activa **Modo de desarrollador**.
2. Elige **Cargar descomprimida** y selecciona la carpeta `packages/devtools` de este repositorio.
3. Abre una aplicación Meeko servida con Vite en modo desarrollo, abre las herramientas de desarrollo de Chrome y selecciona la pestaña **Meeko**. Recarga la página si las herramientas ya estaban abiertas antes de cargar la extensión.

La carpeta es el paquete instalable para desarrollo. Si se distribuye como ZIP, hay que descomprimirlo antes de usar **Cargar descomprimida**. No se publica en Chrome Web Store desde este repositorio.

Para crear un ZIP con sólo los archivos necesarios de la extensión desde la raíz del repositorio:

```powershell
pwsh -NoProfile -File packages/devtools/package-zip.ps1
```

El resultado aparece en `packages/devtools/artifacts/meeko-devtools-1.0.0.zip`, contiene la carpeta `meeko-devtools/` y muestra su SHA-256. Para escribirlo fuera del repositorio, pasa `-OutputPath <ruta>.zip`. El empaquetador rechaza un nombre de archivo ya existente para evitar reemplazos accidentales. Con `-RootLayout` los archivos quedan en la raíz del ZIP, sin la carpeta `meeko-devtools/` ni este README, como exige Chrome Web Store; la publicación en la tienda sólo ocurre al subir una etiqueta `devtools-v<versión>` (ver [docs/releasing.md](../../docs/releasing.md)). El ZIP no incluye pruebas, scripts, `tsconfig.json` ni las declaraciones de tipos. La versión de esta extensión es independiente de la versión del paquete npm.

## Funciones

- Agrupa instancias por componente y permite buscarlas por nombre o archivo.
- Muestra propiedades, señales, parentesco, estado y eventos del puente de desarrollo.
- El filtro **Navegación y datos** muestra inicio y final de cada operación, su duración, el patrón de ruta y el origen `server`, `client`, `static` o `cache`. Los metadatos no copian URLs resueltas, parámetros, cabeceras ni resultados del loader. Consulta [Navegación y datos](https://meekojs.com/docs/devtools#navegación-y-datos).
- **Editar señal**: sustituye el valor de una señal editable de la instancia seleccionada por un valor JSON. El panel valida el JSON y muestra junto a **Aplicar** el error o la confirmación. El texto que estés escribiendo no se pisa con los refrescos del panel.
- La línea de tiempo muestra el componente, el archivo `.meeko`, la señal y el valor posterior. Permite filtrar sólo señales o la instancia seleccionada. Pulsa un evento para volver a una instancia que siga activa. Los eventos conservan su origen después del desmontaje.
- Cada evento de señal indica qué la escribió: «Escrita en `archivo:línea:columna`» para una asignación `.value` del archivo `.meeko` (script o handler `on:`) o «Escrita desde DevTools» para una edición. Al desplegarlo se ven las lecturas que dependían de ella, con línea, columna y tipo: texto, atributo, `computed`, condición (`if:when`), lista (`each:of`) o prop de un componente hijo.
- Permite seleccionar una instancia, resaltar su DOM y activar o desactivar su breakpoint.
- **Meeko Color** (panel lateral de Elements): mide el contraste del elemento seleccionado (`$0`) y se actualiza al cambiar la selección, sin sondeo. Muestra el texto y el fondo efectivo (se recorren los ascendientes, se componen los fondos translúcidos y un canvas resuelve `color-mix()`, `oklab()` y `light-dark()` a sRGB), la razón WCAG 2 con su veredicto para 4,5:1, 3:1 (AA texto grande y componentes) y 7:1, la superficie más cercana (`ui-surface*`, o dentro de una card, alerta o toast de color, su contexto `ui-context-*` o su raíz pintada `ui-paint-*`) con su `--ui-surface`, el tono `tone-*` con `--ui-tone-9/11/contrast`, el anillo de foco y los tokens del contexto (`--ui-foreground`, `--ui-foreground-muted`, `--ui-border-strong`, `--ui-accent-9/11`, `--ui-focus`) con muestras y su razón sobre la superficie. En una página sin `@meekojs/ui` sólo mide el texto. Un fondo con imagen o degradado se avisa como aproximado; la opacidad y los filtros no se tienen en cuenta. Véase [Color y contraste](https://meekojs.com/docs/devtools#color-y-contraste).
- Soporta navegación por teclado en la lista con flechas arriba y abajo.
- Usa los colores de Meeko, los mismos que el panel dentro de la página (`devtools: true` en `meeko.config.ts`), y sigue el tema claro u oscuro de Chrome DevTools.

El panel consulta `window.__MEEKO_DEVTOOLS__` de la página inspeccionada y sólo admite el protocolo 1. Si la página expone otra versión o un runtime anterior a 1.0 sin versión, muestra **Protocolo no compatible** con la versión encontrada y no lee sus datos; actualiza `@meekojs/meeko` en la aplicación. Además de leer `snapshot()`, sólo envía a la página las órdenes de una lista cerrada: `select`, `highlight`, `setBreakpoint` y `setSignal`. Este puente sólo existe tras la hidratación en el navegador con Vite en modo desarrollo. Una página SSR antes de hidratarse, una compilación de producción o una página ajena a Meeko mostrará **Meeko no detectado**. Los breakpoints pausan la ejecución al cambiar una señal de esa instancia; Chrome debe tener abiertos sus DevTools para ver la pausa. Las propiedades y señales llegan como copias acotadas (profundidad 4, 50 elementos por nivel y 500 caracteres por cadena) y el panel trunca su presentación a 100 000 caracteres por valor. Como el editor parte de esa copia, aplicar sin cambios un valor truncado lo sustituye por la versión acotada.

Las lecturas indican **dónde se usa la señal**; la escritura indica **qué produjo el nuevo valor**. Ambas sólo existen con la compilación de desarrollo (`hot`). Una escritura aparece sin ubicación en estos casos:

- se hizo desde un módulo `.ts`;
- su destino no es estable, como `make().value = 1`;
- es una asignación compuesta o un `++`/`--` que contiene un `await` o un `yield` directo.

Una lectura sólo se ubica como `computed` cuando se llama al identificador `computed` con una función literal. Los detalles están en [`docs/devtools.md`](https://meekojs.com/docs/devtools).

## Verificación local

Desde la raíz del repositorio:

```powershell
pnpm run devtools:check
pnpm -F meeko-devtools-extension run test:installed
```

`devtools:check` ejecuta `protocol.test.js`, `protocol-types.test.js`, `package.test.js`, `layout.test.js` y `color.test.js` (la lógica pura de contraste, el recolector de la página con un DOM simulado y, si hay Chrome y `playwright-core`, el panel lateral contra una página real con `$0`, el cambio de selección y la ausencia de sondeo), y después `tsc` con `checkJs` sobre la extensión.

Los tipos del protocolo no se escriben a mano en la extensión. `types/protocol.d.ts` se genera desde `packages/meeko/src/devtools-protocol.ts`, y `protocol.js` y `panel.js` los importan mediante JSDoc. Después de cambiar el protocolo, regenera la copia con:

```powershell
pnpm run devtools:types
```

La prueba `protocol-types.test.js` falla si la copia no coincide con la fuente. `protocol.test.js` comprueba además la versión admitida, la lista cerrada de órdenes, la normalización de lecturas, escrituras y formularios de `useForm` (con un runtime anterior a 1.15 que no los envía) y la validación del JSON del editor.

La prueba de layout abre Chrome en modo sin interfaz a 360, 400, 420 y 800 píxeles. Comprueba el contenido, el teclado, el editor (JSON no válido con su mensaje visible, y edición correcta), la sección de formularios (valores con marcas, mensajes por ruta, **Validar** y **Restablecer**), las escrituras y lecturas de la línea de tiempo, el aviso de protocolo no compatible y la ausencia de desplazamiento horizontal. Usa `playwright-core` del entorno de desarrollo y Chrome instalado; se omite cuando alguno no está disponible. Para otra ruta de Chrome, configura `MEEKO_CHROME` antes de ejecutarla.

La prueba `installed.e2e.js` inicia una aplicación Meeko con Vite y un perfil temporal aislado de **Chrome for Testing**. Carga la extensión real, comprueba que el panel se registre y usa `chrome.devtools.inspectedWindow.eval` para probar la versión del protocolo, instancias, selección, resaltado, breakpoint, eventos de señales con lectura `computed` y escritura `count.value++`, y `setSignal` reflejado en el DOM. Si Chrome for Testing está en otra ruta, usa `MEEKO_CHROME_FOR_TESTING`. Esta prueba se ejecuta aparte de `pnpm run verify` porque necesita una sesión gráfica. La apertura visual de la pestaña Meeko desde el menú de Chrome DevTools queda como comprobación manual.

Después de modificar un archivo de la extensión, usa **Recargar** en `chrome://extensions` y vuelve a abrir DevTools. El panel no necesita permisos de host ni scripts de contenido: usa la API oficial `chrome.devtools.inspectedWindow.eval` exclusivamente desde DevTools.

## Publicación en la Chrome Web Store (pendiente)

La extensión todavía no está publicada: se instala descomprimida desde esta carpeta o desde el zip de `package:zip`. El paquete y la ficha ya están preparados:

- **Iconos.** `icons/` contiene el logotipo a 16, 32, 48 y 128 px, declarados en `manifest.json`.
- **Ficha.** [`store/CHROMEWEBSTORE.md`](store/CHROMEWEBSTORE.md) reúne los textos, el propósito único, las respuestas del formulario de privacidad y la lista de comprobación previa a cada envío. `store/` guarda tres capturas de 1280×800 y la imagen promocional de 440×280. Nada de `store/` entra en el ZIP.
- **Política de privacidad.** Es la sección [Privacidad](https://meekojs.com/docs/devtools#privacidad) de la documentación, pública en `https://meekojs.com/docs/devtools#privacidad` cuando el sitio se despliega con ella.
- **Regenerar los gráficos.** `pnpm -F meeko-devtools-extension run store:assets` vuelve a crear iconos, capturas e imagen promocional con Chrome (`MEEKO_CHROME` para indicar su ruta). Repítelo cuando cambie la interfaz del panel.
- **Comprobación.** `tests/package.test.js`, incluido en `devtools:check`, verifica los límites del manifiesto, que no declara permisos, el tamaño real de iconos y capturas, y que el ZIP contiene todo lo que la extensión carga y nada de desarrollo.

Falta lo que depende del mantenedor:

- **Cuenta de desarrollador** de la Chrome Web Store (pago único de registro), con el nombre del publicador y un correo de contacto atendido.
- **Primer envío a mano** desde el panel con el ZIP de `package-zip.ps1 -RootLayout`; la API sólo actualiza elementos que ya existen. Los pasos y los secretos del workflow están en [docs/releasing.md](../../docs/releasing.md#chrome-web-store).
- **Mantenimiento.** Una versión nueva del protocolo DevTools exige publicar la extensión a la vez.
