# Meeko DevTools

## Inspeccionar una interacción

En una aplicación que ya usa `@meekojs/meeko`, activa `devtools: true` en `meeko.config.ts` como se muestra abajo y arranca `pnpm exec meeko dev .`. Abre la página, pulsa un control que cambie una señal y selecciona la instancia en el panel flotante. El detalle muestra sus props y señales; la línea de tiempo deja relacionar el cambio con la interacción. Para comprobar una navegación, sigue el filtro **Navegación y datos** y compara los eventos de inicio y final mediante `operationId`. El panel sólo está disponible en desarrollo.

DevTools permite examinar y editar cada instancia hidratada durante el desarrollo con Vite. Hay dos interfaces sobre el mismo runtime: un panel dentro de la página y un panel de Chrome DevTools. Ambas consumen el hook `window.__MEEKO_DEVTOOLS__`, que sólo existe en desarrollo.

## Panel dentro de la página

Desde `1.8`, la forma recomendada es activarlo en `meeko.config.ts`, como `devtools: true` en Nuxt:

```ts
// meeko.config.ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({ devtools: true })
```

Con esa opción, `meeko dev` monta el panel en todas las páginas sin código de la aplicación. Nunca lo añade `meeko build`, `meeko start`, `meeko preview` ni una página prerenderizada: el bundle de producción no contiene `@meekojs/meeko/devtools-ui`. Por defecto es `false` en `1.x`, para que quien actualiza no vea un panel nuevo sin pedirlo. `{ position: "bottom-left" }` lo fija en otra esquina (`"bottom-right"`, la de por defecto, `"bottom-left"`, `"top-right"` o `"top-left"`), y `{ panel: false }` lo desactiva sin borrar las opciones. Un valor que no es válido detiene `meeko dev`, `build` y `check` con un mensaje que nombra la opción; véase la [referencia de `devtools`](reference/config/config-devtools.md). La [extensión de Chrome](#panel-de-chrome-devtools) y el [puente del editor](#puente-del-editor) funcionan con o sin la opción, porque leen el mismo hook.

Como alternativa, una aplicación puede montarlo por su cuenta, por ejemplo en otro contenedor; no combine las dos formas, o puede haber dos paneles:

```ts
if (import.meta.env.DEV) {
  const { mountDevtoolsPanel } = await import("@meekojs/meeko/devtools-ui");
  const panel = mountDevtoolsPanel({ position: "top-right" });
  // panel.unmount() libera la interfaz cuando deje de usarse.
}
```

El ejemplo Vite del repositorio lo monta así en modo desarrollo (`pnpm run build` y `pnpm run vite:dev`).

### Aspecto, minimizar y mover

- **Colores de Meeko.** El panel usa los tokens del sitio de Meeko (acento azul, superficies neutras e Inter si la página la tiene, con `system-ui` de respaldo). Es oscuro o claro según el sistema; si `<html>` tiene `data-theme="light"` o `"dark"` (la opción [`theme`](framework.md#tema-clarooscuro-sin-parpadeo)), sigue a la página y cambia con ella. Los tokens viven dentro de su Shadow DOM: ni el CSS de la aplicación lo altera ni el panel altera la aplicación.
- **Minimizar.** El botón **Minimizar** (o `Alt+Mayús+M` en cualquier parte de la página) pliega el panel a una pastilla con el logo y, en rosa, el número de eventos nuevos desde que se plegó. Un clic en la pastilla o el mismo atajo lo restauran. El foco pasa a la pastilla o al botón, y los lectores de pantalla oyen «Restaurar Meeko DevTools · N eventos nuevos».
- **Mover.** El asa de la cabecera (los seis puntos) lleva el panel a la esquina más cercana al soltarla; con el asa enfocada, las flechas lo mueven de esquina. La pastilla también se arrastra.
- **Memoria.** El estado plegado y la esquina elegida se guardan en `localStorage` (`meeko:devtools-panel`) del origen de la aplicación y sobreviven a las recargas. Si cambia `position` en la configuración, manda la nueva. Sin `localStorage` (modo privado, almacenamiento bloqueado) el panel funciona igual, sin memoria.

El panel ofrece:

- un árbol de instancias;
- el detalle de props y señales;
- un editor de señales;
- una línea de tiempo filtrable;
- navegación y preparación de datos con duración y origen, sin copiar sus valores;
- resaltado del DOM;
- un punto de parada por instancia.

Cada evento conserva el nombre y el archivo `.meeko` del componente y una copia segura del nuevo valor. Al seleccionar un evento de una instancia activa se abre su detalle. Los estilos viven en Shadow DOM para no alterar los de la aplicación.

## Navegación y datos

El filtro **Navegación y datos** de ambos paneles muestra las operaciones de la aplicación, separadas de las señales y del ciclo de vida de componentes:

| Evento                       | Fases                                  | Qué mide                                                                                 |
| ---------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `navigation`                 | `start` → `commit`, `cancel` o `error` | Desde que comienza una navegación cliente hasta confirmar su vista, cancelarla o fallar. |
| `data`                       | `start` → `ready`, `cancel` o `error`  | Preparación de módulos y datos antes del commit de la vista.                             |
| `data` con `source: "cache"` | `ready`                                | Lectura satisfecha por la caché local de recursos, sin repetir la petición.              |

Cada operación tiene un `operationId` que enlaza inicio y final, el patrón declarado de la ruta (por ejemplo, `/users/[id]`) y `durationMs` al finalizar. El origen de datos es `server`, `client` o `static` según el transporte de la ruta; las lecturas de recursos locales se identifican como `cache`. La duración de una navegación no espera al final visual de una View Transition.

Estos eventos no incluyen la URL resuelta, query, fragmento, parámetros, cabeceras, mensajes de error ni resultados del loader. Los eventos de caché tampoco incluyen claves de recursos ni valores. Las props y señales siguen siendo inspeccionables por sus mecanismos existentes: esta limitación se refiere a los metadatos de navegación y datos. Sin un runtime de desarrollo que instale el hook no se registran estas operaciones. Se conserva el límite compartido de los últimos 100 eventos.

## Panel de Chrome DevTools

1. Abre `chrome://extensions`, activa el modo de desarrollador y carga la carpeta `packages/devtools` del repositorio como extensión descomprimida.
2. Abre una aplicación Meeko servida por Vite en desarrollo y después las herramientas de desarrollador de Chrome.
3. En la pestaña **Meeko**:
   - selecciona una instancia para ver sus props, sus señales y su línea de tiempo;
   - filtra por señales o por instancia, y pulsa un evento para volver a su componente activo;
   - edita una señal desde **Editar señal**;
   - revisa los formularios de `useForm` de la instancia en **Formularios** (véase [Formularios](#formularios));
   - usa **Resaltar** para ubicar la instancia en la página;
   - activa el punto de parada y provoca una actualización de su señal.
4. En el panel **Elements**, el panel lateral **Meeko Color** mide el contraste del elemento seleccionado (véase [Color y contraste](#color-y-contraste)).

La extensión consulta el hook de la página inspeccionada. No necesita cuenta, servicio remoto, permisos de host ni scripts de contenido. Usa los mismos colores que el panel dentro de la página y sigue el tema claro u oscuro de Chrome DevTools. Su versión (`1.0.0`) es independiente de la del paquete npm; la instalación, el empaquetado y las pruebas se describen en [`packages/devtools/README.md`](../packages/devtools/README.md).

### Privacidad

Política de privacidad de la extensión Meeko DevTools para Chrome. Última actualización: 30 de noviembre de 2026.

- **Datos recogidos: ninguno.** La extensión no recoge, guarda ni transmite datos personales, historial de navegación ni contenido de las páginas.
- **Qué lee y cuándo.** Sólo con las herramientas de desarrollo abiertas, la pestaña **Meeko** lee de la página inspeccionada el estado que expone el runtime de desarrollo de Meeko: componentes, props, señales y eventos. Esos valores se muestran en el panel, permanecen en su memoria y se descartan al cerrarlo.
- **Sin permisos.** No pide permisos de Chrome ni acceso a sitios, y no tiene scripts de contenido ni procesos en segundo plano. En una página que no usa Meeko en desarrollo no lee nada.
- **Sin red ni terceros.** No hace peticiones de red, no usa cookies, analítica ni servicios externos, y no ejecuta código descargado. Nada se comparte ni se vende.
- **Cambios.** Si una versión futura cambiara alguna de estas prácticas, esta sección se actualizará antes de publicarla.
- **Contacto.** Las dudas sobre privacidad se atienden en las [incidencias del repositorio](https://github.com/meekojs/meeko/issues).

## Protocolo

El hook y cada captura declaran `protocolVersion: 1`. Los tipos públicos se exportan desde `@meekojs/meeko`:

- `DevtoolsHook`, `DevtoolsSnapshot`, `DevtoolsInstance`, `DevtoolsEvent`, `DevtoolsEventKind` y `DevtoolsValue`;
- `DevtoolsActivity`, para los metadatos opcionales de navegación y datos;
- `DevtoolsReadSite` y `DevtoolsReadKind`, para las lecturas;
- `DevtoolsWriteSite`, `DevtoolsAssignmentSite` y `DevtoolsEditSite`, para las escrituras;
- `DevtoolsCommandResult` y `DevtoolsProtocolVersion`;
- `DevtoolsSignalSite` (desde `1.1`), para la declaración de una señal;
- `DevtoolsForm`, `DevtoolsFormOutcome`, `DevtoolsFormOutcomeStatus` y `DevtoolsFormMode` (desde `1.15`), para los formularios de `useForm`.

Desde `1.1`, cada `DevtoolsInstance` de la captura puede llevar el campo opcional `signalSites`: un objeto que asocia el nombre de cada señal de `signals` con su declaración en el `.meeko` (`{ file, line, column }`, con línea y columna desde 1). Sólo aparece cuando la compilación de desarrollo conoce esa posición; un cliente del protocolo debe tratarlo como opcional.

El hook expone:

| Método                               | Efecto                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `snapshot()`                         | Captura serializable de instancias, eventos recientes y selección.                                       |
| `subscribe(listener)`                | Avisa de cada cambio; devuelve la función para cancelar la suscripción.                                  |
| `select(id)` / `highlight(id)`       | Selecciona o resalta una instancia; `null` las retira.                                                   |
| `setBreakpoint(id, enabled)`         | Activa o desactiva el punto de parada de una instancia.                                                  |
| `setSignal(instanceId, name, value)` | Sustituye el valor de una señal editable y devuelve `{ ok: true }` o `{ ok: false, error }`.             |
| `validateForm(instanceId, formId)`   | Desde `1.15`, opcional: valida un formulario como `form.validate()` (véase [Formularios](#formularios)). |
| `resetForm(instanceId, formId)`      | Desde `1.15`, opcional: restablece un formulario como `form.reset()`.                                    |

Desde `1.15`, cada `DevtoolsInstance` puede llevar además `forms?: DevtoolsForm[]`, y el hook las órdenes opcionales `validateForm` y `resetForm`. Un panel anterior ignora `forms`; uno nuevo debe tratar `forms` y las órdenes como opcionales, porque un runtime anterior a `1.15` no los tiene. El protocolo sigue en la versión 1: los cambios son aditivos. `DevtoolsFormOutcomeStatus` y `DevtoolsFormMode` pueden ganar miembros en un minor, como `DevtoolsEventKind`.

La versión sólo cambia con incompatibilidades y, según la [política de estabilidad](stability.md#devtools-y-editor), sólo en una versión major de Meeko. Dentro del protocolo 1 pueden aparecer campos o tipos de evento nuevos. Los dos paneles rechazan un hook o una captura con otra versión, o sin ella (runtimes anteriores a 1.0), y muestran un mensaje que indica la versión encontrada y la admitida. Nunca leen datos de un protocolo que no conocen. El panel integrado viaja en el mismo paquete que el runtime. La extensión de Chrome necesita un `@meekojs/meeko` que implemente el protocolo 1.

`packages/meeko/src/devtools-protocol.ts` es la única fuente de los tipos. La extensión usa una copia generada en `packages/devtools/types/protocol.d.ts`, que su `tsc` con `checkJs` comprueba sobre `protocol.js` y `panel.js`. Para regenerarla después de cambiar el protocolo:

```powershell
pnpm run devtools:types
```

`pnpm run devtools:check` falla si la copia queda desactualizada.

## Editar señales

Los dos paneles muestran un formulario **Editar señal** para la instancia seleccionada. Funciona así:

1. Elige una señal editable de la instancia. Los `computed` y los valores que no son señales no aparecen.
2. Escribe el nuevo valor en JSON y pulsa **Aplicar**.
3. El panel valida el JSON antes de enviarlo y muestra el error junto al botón si no es válido.
4. El runtime vuelve a validar el valor y lo asigna con `signal.value = value`. Los efectos, la plantilla y el punto de parada reaccionan como ante cualquier otra escritura.

Reglas:

- Sólo existe en desarrollo, porque el hook no se crea en SSR ni en producción.
- El valor sustituye el valor completo de la señal; no se fusiona con el anterior.
- El valor debe ser JSON estricto: `null`, booleanos, cadenas, números finitos, arrays y objetos planos, sin ciclos ni accesores.
- El texto inicial del editor es la copia acotada que muestra el panel, no necesariamente el valor original completo. Si el valor real era más profundo o largo que la copia, aplicar ese texto sin cambios lo reemplaza por la versión truncada.
- `setSignal` responde `{ ok: false, error }` si la instancia ya no está activa, si el nombre no es una señal editable propia o si el valor no es JSON válido.
- Si un observador lanza al propagar el cambio, el valor ya quedó escrito y la respuesta es `{ ok: false }` con el error.
- El evento resultante se marca como «Escrita desde DevTools» (`write: { kind: "devtools" }`).

## Formularios

Desde `1.15`, cada `useForm` que se ejecuta dentro de un componente hidratado aparece en la sección **Formularios** de la instancia seleccionada, en el panel de la página y en el de Chrome DevTools. Cada formulario muestra:

- su nombre: el de la variable del script que lo guarda (`contact` en `const contact = useForm(...)`) o, si no se conoce, `form N`, más su ID (`form-N`, estable mientras vive la instancia);
- sus valores como árbol, con una marca en cada ruta: **mensaje** (las rutas con mensajes se resaltan), **tocado** y **cambiado** (difiere de los valores iniciales; las filas de un array de campos se comparan por su clave, así que reordenarlas no las marca);
- todos los mensajes por ruta, en el orden en que los dieron el schema o el servidor, y el mensaje del formulario completo;
- `submitCount`, `validating`, `submitting`, `pending` y `submitted`;
- el resultado del último envío (`ok`, `invalid`, `error` o `skipped`) con su mensaje, sin el error original ni lo que devolvió `submit`; un `reset` o un `load` lo descartan;
- `validateOn`, `fieldValidateOn` y la `action` de un formulario nativo;
- las claves de las filas de cada array de campos (`useFieldArray` y `row.array`) por ruta;
- los botones **Validar** y **Restablecer**, que llaman a `validateForm` y `resetForm` del hook y son equivalentes a `form.validate()` y `form.reset()`. `validateForm` sólo confirma que la validación empezó; los mensajes llegan con la siguiente captura. Con un ID de instancia o de formulario desconocido (por ejemplo, ya desmontado) responden `{ ok: false, error }`.

Los cambios de un formulario avisan a los suscriptores como los de una señal, agrupados en una tarea, así que escribir en un campo no repinta el panel más de una vez. Los valores son copias acotadas, con los mismos límites que el resto de la captura; los mensajes, rutas y claves se acotan a 200 entradas y 500 caracteres por texto.

Funciona sólo en desarrollo: `useForm` registra el formulario en el componente que lo creó cuando el componente se hidrata en el navegador y lo da de baja al desmontarse. Un formulario creado fuera de un componente o en un render que sólo produce HTML (SSR) no se registra. Un build de producción no incluye nada de este registro.

## Color y contraste

La extensión de Chrome añade al panel **Elements** un panel lateral, **Meeko Color**, con el contraste del elemento seleccionado (`$0`). Sólo existe en la extensión: no lee el hook ni necesita `devtools: true`, porque mide estilos calculados, y funciona en cualquier página. Se actualiza al cambiar la selección en Elements (o con **Actualizar**, por ejemplo tras cambiar el tema); no sondea la página ni observa su DOM. Muestra:

- **Contraste del texto**: el color de texto y el fondo efectivo (se recorren los ascendientes y se componen los fondos translúcidos; `color-mix()`, `oklab()` y `light-dark()` se resuelven a sRGB con un canvas), la razón WCAG 2 y su veredicto para AA texto normal (4,5:1), AA texto grande y componentes de interfaz (3:1) y AAA (7:1). El texto grande es el de 24 px o más, o 18,66 px en negrita; el nivel que le corresponde al elemento aparece resaltado. La razón se redondea hacia abajo: 4,49 no cumple 4,5.
- **Superficie**: la clase de superficie más cercana (`ui-surface-solid`, `-soft`, `-subtle`, `-neutral`, `-raised` o `ui-surface`; dentro de una card, alerta o toast de color, su contexto `ui-context-*`, o su raíz pintada `ui-paint-*`, que mide el fondo que pinta), qué elemento es y su `--ui-surface`. Sin superficie propia indica la página.
- **Tono**: la clase `tone-*` más cercana y sus `--ui-tone-9`, `--ui-tone-11` y `--ui-tone-contrast`, con su razón: el relleno y el texto del tono sobre la superficie, y `tone-contrast` sobre `tone-9`.
- **Contexto**: `--ui-foreground` (4,5:1), `--ui-foreground-muted` (4,5:1), `--ui-border-strong` (3:1), `--ui-accent-9` (3:1), `--ui-accent-11` (4,5:1) y el anillo de foco `--ui-focus` (3:1), cada uno con su muestra y su razón sobre la superficie, y el contorno que el elemento tiene en ese momento si lo hay.

Una página sin `@meekojs/ui` (sin `--ui-surface`) sólo muestra la parte del texto. Límites: un fondo con imagen o degradado no se resuelve a un color y se avisa de que la medición es aproximada; la opacidad del elemento y los filtros no se tienen en cuenta; un color de texto sobre otro elemento superpuesto no se detecta; y `light-dark()` dentro de una propiedad personalizada se resuelve con el esquema de color del elemento.

## Puente del editor

Desde `1.1`, `meeko dev` publica los valores de las señales de las páginas abiertas para un editor local, que los muestra junto al código y puede editarlos (véase la [extensión de VS Code](../packages/vscode/README.md#valores-en-vivo)). El puente sólo existe en desarrollo y su protocolo no forma parte del contrato público (véase la [política de estabilidad](stability.md#fuera-del-contrato)).

### Funcionamiento

1. Al escuchar en loopback, `meeko dev` genera un token aleatorio por sesión y escribe un descriptor propio de su puerto, `.meeko/dev/editor-bridge-<puerto>.json` (con permisos `0600` donde el sistema los admite):

   ```json
   { "protocol": 1, "url": "http://127.0.0.1:4173/__meeko/editor-bridge", "token": "…", "pid": 12345, "root": "/ruta/al/proyecto", "startedAt": "2026-10-26T10:00:00.000Z" }
   ```

   Varios `meeko dev` del mismo proyecto, en puertos distintos, conviven sin sustituirse el descriptor, y el editor se conecta a todos. Al cerrarse, cada servidor borra el suyo si sigue siendo de su sesión. Al arrancar, borra los descriptores huérfanos de procesos que ya no existen (por ejemplo, de un `meeko dev` terminado a la fuerza), incluido el `.meeko/dev/editor-bridge.json` único de las versiones de desarrollo anteriores. El puerto es el que `meeko dev` usa de verdad: si `4173` estaba ocupado y tomó `4174`, el descriptor es `editor-bridge-4174.json`. Cuando `meeko dev` se reinicia porque cambió un `@meekojs/meeko` enlazado, el servidor nuevo escucha en el mismo puerto y escribe un descriptor con otra sesión y otro token; el editor vuelve a conectarse con él.

2. El editor lee los descriptores y abre `GET <url>/events` en cada uno, un stream SSE con los eventos `hello` (`protocol`, `session`, `root`), `snapshot` (todas las señales) y `update` (señales nuevas o cambiadas y las que desaparecen en `removed`). Si no había otro editor conectado, las pestañas abiertas no estaban enviando valores: el servidor les pide su estado y espera a que todas respondan, o como mucho unos 300 ms, antes de enviar `snapshot`; sin pestañas lo envía al momento. Lo que llega durante esa espera va en la propia instantánea, no en un `update`.
3. Para editar una señal, el editor envía `POST <url>/command` con `{ "type": "setSignal", "id", "value" }`. El servidor reenvía la orden a la pestaña que tiene la instancia y responde con su resultado, `{ ok: true }` o `{ ok: false, error }`, como `setSignal` del hook.
4. Entre el navegador y `meeko dev` los mensajes viajan por el WebSocket de HMR de Vite. El navegador sólo envía valores mientras hay al menos un editor conectado.

Cada señal lleva un `id` estable mientras vive la instancia (`pestaña/instancia/nombre`), el componente, el archivo `.meeko`, la línea y columna de su declaración (de `signalSites`) y su valor en JSON, copiado con los mismos límites que DevTools. Si la señal es el mismo objeto que otra de la pestaña, como el modelo que un hijo recibe del padre con `defineModel`, lleva además `alias` con la señal principal (`id`, `instanceId`, `component`, `name`, `file` y su línea y columna). La principal es la que declara la señal, no la que la recibe prestada, o la primera registrada. El editor muestra el alias junto a la principal y envía las ediciones a ella. Un valor de más de 4096 caracteres se recorta y se marca `truncated`; ese texto ya no es JSON válido. El navegador agrupa los cambios cada 100 ms y limita cada mensaje a unos 128 KB. El cuerpo de un comando admite como mucho 1 MB y una orden que la pestaña no responde en 5 s falla.

### Seguridad

Cada petición al puente debe cumplir todas estas condiciones; si no, responde `403` o `401` sin procesarla:

- **Loopback.** La conexión llega desde una dirección de loopback (`127.0.0.0/8` o `::1`).
- **`Host`.** La cabecera `Host` nombra un host de loopback (`localhost`, `127.x.x.x` o `[::1]`), lo que corta los ataques de DNS rebinding.
- **Sin `Origin`.** Una petición con cabecera `Origin` se rechaza, aunque venga de loopback. Los editores son procesos locales y no la envían; una página abierta en el navegador siempre la envía, así que ninguna puede usar el puente. Además, el plugin de Vite añade `**/.meeko/dev/**` a `server.fs.deny`, así que ninguna página puede leer el descriptor ni su token.
- **Token.** La cabecera `Authorization: Bearer <token>` lleva el token del descriptor, que se compara en tiempo constante.

`meeko dev` sólo arranca el puente cuando el servidor escucha en loopback o en todas las interfaces (`0.0.0.0` o `::`); en ese caso el descriptor apunta a `127.0.0.1`. Con otra dirección no hay puente. Para desactivarlo, arranque con `MEEKO_EDITOR_BRIDGE=0`; desde `1.7.1`, sin puente `meeko dev` lo dice tras la URL y lo anota en `.meeko/dev/server.json` (`editorBridge: false` y `editorBridgeReason`), y la extensión de VS Code lo muestra en su barra de estado:

```powershell
$env:MEEKO_EDITOR_BRIDGE = "0"; npm run dev
```

Si el puente no puede arrancar, `meeko dev` lo informa en la consola y la aplicación sigue funcionando sin valores en vivo.

## Ubicaciones en la línea de tiempo

Las ubicaciones sólo se generan en desarrollo, cuando el compilador trabaja con `hot`. En producción el código compilado no incluye instrumentación y el HTML de SSR es idéntico.

### Lecturas

Cada evento de señal se puede desplegar para ver las expresiones que dependían de ella en esa instancia, con archivo, línea, columna y tipo de lectura:

| Tipo        | Origen                                                    |
| ----------- | --------------------------------------------------------- |
| `text`      | Interpolación `{...}` de la plantilla.                    |
| `attribute` | Atributo enlazado (`bind:`).                              |
| `computed`  | Función pasada a `computed(...)` en el script `.meeko`.   |
| `if`        | Condición `if:when`.                                      |
| `each`      | Lista `each:of`.                                          |
| `prop`      | Prop pasada a un componente hijo (`name` indica la prop). |

El seguimiento usa las dependencias activas de cada instancia, así que una rama que ya no lee la señal deja de aparecer. Una lectura indica **dónde se usa** la señal, no quién la escribió.

### Escrituras

Cada evento de señal indica también qué escribió el nuevo valor, cuando se conoce:

- **Escrita en `archivo:línea:columna`**: es una asignación a `.value` del archivo `.meeko`. Cubre `=`, `??=`, `||=` y `&&=`, las asignaciones compuestas (`+=`, `-=`, …) y `++`/`--`. Vale tanto en el script como en las expresiones `on:` de la plantilla.
- **Escrita desde DevTools**: es una edición hecha con `setSignal`.

La atribución dura hasta el final de la tarea síncrona en curso y sólo se aplica si el valor coincide con el escrito. Una señal que cambia en cascada a partir de otra no hereda su origen.

## Alcance y límites

- Los formularios se registran por el componente que ejecuta `useForm` en su script. Uno creado dentro de un `effect` no aparece, y el nombre de variable sólo se conoce si el formulario es un binding del script (por ejemplo, `const contact = useForm(...)`).
- El hook aparece sólo al hidratar componentes compilados por Vite en desarrollo. No se crea durante SSR ni en el build de producción.
- Una instancia aparece con el estado «Hidratado» al completar su hidratación. Al desmontarse desaparece del árbol y deja un evento de desmontaje.
- Los valores mostrados son copias acotadas y serializables, para que ambos paneles puedan transportarlos sin ejecutar código de la aplicación:
  - profundidad 4, 50 elementos o claves por nivel y 500 caracteres por cadena;
  - funciones, nodos DOM y accesores se resumen;
  - la línea de tiempo conserva los 100 eventos más recientes.
- Algunas escrituras no tienen ubicación:
  - las hechas fuera de un archivo `.meeko`, por ejemplo en un módulo `.ts` importado;
  - las que no tienen un destino estable, como `make().value = 1` o `items[0].value = 1` (sólo se instrumentan identificadores, `this` y cadenas de propiedades con punto);
  - las asignaciones compuestas y los `++`/`--` que contienen un `await` o un `yield` directo. Las asignaciones simples con `await` sí se ubican.
- Una lectura sólo se ubica como `computed` cuando se llama al identificador `computed` con una función literal como argumento. Un alias o una función pasada por referencia no reciben ubicación.
- El punto de parada se dispara con los cambios de las señales editables del componente seleccionado. Para que el navegador pause, mantén abiertas las herramientas de desarrollo.
- DevTools no depura paso a paso cada expresión de plantilla.
