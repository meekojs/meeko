# Ficha de Chrome Web Store: Meeko DevTools

> Última actualización: 2026-11-30

Este archivo es la fuente de los textos y recursos que se copian en el [panel de desarrollador](https://chrome.google.com/webstore/devconsole) al enviar la extensión. No va dentro del ZIP. El alta de la cuenta y los secretos del workflow están en [docs/releasing.md](../../../docs/releasing.md#chrome-web-store).

## Ficha

**Nombre**

**Meeko DevTools**

**Descripción corta** (132 caracteres como máximo; es la `description` de `manifest.json`)

```text
Inspecciona componentes, señales y eventos de Meeko en desarrollo.
```

**Descripción detallada** (texto plano: la tienda no interpreta Markdown)

```text
Añade una pestaña «Meeko» a las herramientas de desarrollo de Chrome para inspeccionar y editar los componentes de una aplicación Meeko mientras la desarrollas.

FUNCIONES
• Árbol de componentes: agrupa las instancias por componente y las busca por nombre o archivo.
• Props y señales: muestra los valores actuales de la instancia seleccionada, su componente padre y sus hijos.
• Editar señal: cambia el valor de una señal y comprueba el resultado en la página al momento.
• Línea de tiempo: cada cambio de señal indica qué línea del archivo lo escribió y qué partes de la plantilla dependen de él.
• Navegación y datos: duración de cada navegación y de cada carga de datos, con su ruta y su origen (servidor, cliente, estático o caché).
• Resaltar: localiza en la página el elemento de una instancia.
• Punto de parada: pausa la ejecución cuando cambia una señal del componente elegido.
• Tema claro y oscuro, según el de las herramientas de desarrollo.

CÓMO SE USA
1. Abre tu aplicación Meeko en modo desarrollo (meeko dev).
2. Abre las herramientas de desarrollo de Chrome (F12).
3. Elige la pestaña «Meeko» y selecciona un componente.

La pestaña sólo muestra datos en aplicaciones Meeko en modo desarrollo. En una compilación de producción o en una página que no usa Meeko indica «Meeko no detectado» y no hace nada más.

PRIVACIDAD
La extensión no recoge, guarda ni envía ningún dato. No pide permisos, no accede a los sitios que visitas y no usa analítica ni servicios externos. Sólo lee la página que estás inspeccionando, mientras tienes abierta la pestaña «Meeko», y lo que lee no sale de tu navegador.

SOPORTE
Documentación: https://meekojs.com/docs/devtools
Errores y sugerencias: https://github.com/meekojs/meeko/issues

Versión 1.0.0: primera versión publicada en la tienda.
```

**Categoría:** Developer Tools

**Propósito único**

```text
Añade a Chrome DevTools un panel que inspecciona y edita los componentes y las señales de una aplicación Meeko en modo desarrollo.
```

**Idioma principal:** Español. La interfaz del panel está en español y la extensión no declara `_locales`, así que la ficha se publica en un solo idioma.

## Gráficos

Todos se regeneran con `pnpm -F meeko-devtools-extension run store:assets`. Las capturas salen del panel real con datos de ejemplo; hay que repetirlas cuando cambie la interfaz.

| Recurso                    | Medidas  | Archivo                               |
| -------------------------- | -------- | ------------------------------------- |
| Icono de la tienda         | 128×128  | `../icons/icon-128.png`               |
| Captura 1: componentes     | 1280×800 | `screenshot-1-componentes.png`        |
| Captura 2: línea de tiempo | 1280×800 | `screenshot-2-linea-de-tiempo.png`    |
| Captura 3: navegación      | 1280×800 | `screenshot-3-navegacion-y-datos.png` |
| Imagen promocional pequeña | 440×280  | `promo-440x280.png`                   |

No hay imagen de marquesina (1400×560); es opcional y sólo se usa si la tienda destaca la extensión.

## Permisos

`manifest.json` no declara `permissions`, `host_permissions`, scripts de contenido ni service worker, así que el formulario no pide ninguna justificación de permisos y Chrome no muestra avisos al instalar.

Si el revisor pregunta cómo lee la página sin permisos de host:

```text
La extensión sólo declara una página de DevTools. Lee el estado de la aplicación con chrome.devtools.inspectedWindow.eval, que únicamente actúa sobre la pestaña que el usuario está inspeccionando y mientras DevTools está abierto. Las expresiones evaluadas están incluidas en el paquete: leen window.__MEEKO_DEVTOOLS__.snapshot() e invocan una lista cerrada de cuatro órdenes (select, highlight, setBreakpoint y setSignal). No se descarga ni se ejecuta código remoto.
```

**¿Usa código remoto?** No.

## Privacidad y uso de datos

**¿Recoge datos del usuario?** No. En el formulario de prácticas de privacidad no se marca ninguna categoría (identificación personal, salud, finanzas, autenticación, comunicaciones, ubicación, historial web, actividad del usuario, contenido de sitios web).

El panel lee props y señales de la página inspeccionada para mostrarlas; esos valores se quedan en la memoria del panel, no se guardan (`chrome.storage` no se usa) y no se transmiten (el código no hace ninguna petición de red).

Certificaciones que se marcan:

- [x] Los datos no se venden a terceros.
- [x] Los datos no se usan con fines ajenos a la función única de la extensión.
- [x] Los datos no se usan para evaluar solvencia ni para préstamos.

**URL de la política de privacidad:** <https://meekojs.com/docs/devtools#privacidad>. Su texto es la sección «Privacidad» de [docs/devtools.md](https://meekojs.com/docs/devtools#privacidad). La URL debe responder antes del envío: comprueba que el sitio desplegado ya incluye esa sección.

## Distribución

**Visibilidad:** Pública. **Regiones:** todas.

## Datos del publicador

Los completa quien registre la cuenta; no se guardan en el repositorio.

- **Nombre del publicador:** pendiente.
- **Correo de contacto** (visible en la ficha y destino de los avisos de Google): pendiente.
- **URL de soporte:** <https://github.com/meekojs/meeko/issues>
- **Página principal:** <https://meekojs.com/docs/devtools>

## Antes de cada envío

1. Sube `version` en `manifest.json`: la tienda rechaza una versión igual o inferior a la publicada.
2. `pnpm run devtools:check` y `pnpm -F meeko-devtools-extension run test:installed`.
3. Si cambió la interfaz, `pnpm -F meeko-devtools-extension run store:assets` y sube las capturas nuevas.
4. Si el manifiesto pasa a declarar algún permiso o el código empieza a guardar o enviar datos, actualiza esta ficha, la sección «Privacidad» de la documentación y el formulario de la tienda antes de enviar.
5. Añade la versión al historial de abajo.
6. Primera versión: sube a mano el ZIP de `package-zip.ps1 -RootLayout`. Las siguientes: etiqueta `devtools-v<versión>`.

## Historial de versiones

| Versión | Fecha | Cambios                                | Estado   |
| ------- | ----- | -------------------------------------- | -------- |
| 1.0.0   | —     | Primera versión; protocolo DevTools 1. | Borrador |

## Notas de revisión

Sin envíos todavía. Anota aquí cada rechazo con su motivo y la corrección aplicada.
