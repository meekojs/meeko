# API de Meeko UI

Referencia completa de `@meekojs/ui`. La [guía de Meeko UI](ui.md) la resume y la [web de Meeko UI](https://ui.meekojs.com) tiene una demo de cada componente.

Componentes visuales y estilos para Meeko. Es un paquete del mismo ecosistema, con versión propia, que se activa como módulo del framework.

## Instalación

En una aplicación externa de Meeko con Node.js 24 o superior, instala ambos paquetes publicados:

```sh
pnpm add @meekojs/meeko @meekojs/ui
```

Activa el módulo con la configuración siguiente. Después, en `app/pages/index.meeko`, puedes pintar `<UIButton>Guardar</UIButton>`; sin `to` ni `href` es un botón nativo de tipo `button`. Consulta el [ejemplo de aplicación](#uso) para un campo y una acción completos.

UI requiere Meeko `>=1.8 <2`. Para contribuir **dentro de este monorepo**, usa las dependencias `workspace:*` y ejecuta `pnpm install` desde su raíz; esa sintaxis no corresponde a una aplicación externa.

## Configuración

```ts
// meeko.config.ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	theme: true,
})
```

El módulo registra los componentes con el prefijo `UI`, la base global y `@tailwindcss/vite`. La aplicación compila los estilos de UI con su propio Tailwind 4, en una sola pasada con sus clases: instala `tailwindcss` y empieza `app/styles/main.css` con `@import 'tailwindcss';` y `@import '@meekojs/ui';`. Esa entrada trae los tokens, el tema y los `@source` de los componentes; Vite la procesa con el PostCSS del proyecto y genera los assets del build, y en desarrollo los cambios de CSS usan HMR. `theme: true` activa los temas del framework; el módulo UI también puede utilizarse sin esa opción.

### Opciones tipadas y marca existente

Registra el módulo por su nombre y escribe sus opciones en la clave `ui`, tipada sin importar nada: Meeko carga sus tipos en `.meeko/types/config.d.ts`. No necesitas copiar la paleta de UI: sus tokens pueden apuntar a las variables que ya tiene tu web.

```ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: {
		tokens: {
			primary: 'var(--pill)',
			primaryHover: 'var(--pill-hover)',
			onPrimary: 'var(--on-pill)',
			accent: 'var(--accent)',
			focus: 'var(--accent)',
			surface: 'var(--surface)',
			surfaceHover: 'var(--surface-2)',
			text: 'var(--ink)',
			muted: 'var(--muted)',
			border: 'var(--line)',
			font: 'var(--font-ui)',
		},
		defaults: {
			button: { radius: 'full' },
			link: { radius: 'full', variant: 'outline', color: 'neutral' },
			card: { variant: 'soft' },
		},
	},
})
```

`UIOptions`, `UITokens` y `UIDefaults` se exportan como tipos de `@meekojs/ui`. Los defaults son por aplicación y petición SSR; no hay estado mutable global. Las props explícitas ganan sobre `ui.defaults`, y éstos sobre los valores de base. Cada componente admite `class` y `ui`, que se suman a las de sus instancias, y unos pocos, variantes: véase [Clases y variantes por defecto](#clases-y-variantes-por-defecto). Sin opciones se conserva la configuración original y no se instala el plugin de defaults.

`tokens` admite `primary`, `primaryHover`, `onPrimary`, `accentSoft`, `accentText`, `surface`, `surfaceHover`, `text`, `textSoft`, `muted`, `border`, `borderStrong`, `danger`, `secondary`, `success`, `info`, `warning`, `ring`, `radius`, `font`, `controlHeight`, `controlPadding`, `controlWeight` y `controlFontSize`. Cada clave asigna tokens `--ui-*`: `primary` es `--ui-color-primary` y el paso `--ui-color-primary-9` con el que pinta un botón sólido (`primaryHover`, el 10; `accentSoft` y `accentText`, el 3 y el 11; `danger`, el 9 y el 11 de su escala), `text` es `--ui-color-text`, `surface`, a la vez, las superficies y los controles, y `borderStrong`, el borde fuerte de un panel y el de los controles de formulario (`--ui-color-border-strong` y `--ui-color-control-border`, que es `--ui-border-strong` en la página). Las referencias `var(...)` siguen los temas de la aplicación sin duplicar sus colores. Un color de marca (hex, `oklch()`, un `var(...)` o cualquier color CSS) en `primary`, `secondary`, `success`, `info`, `warning` o `danger` es el paso 9 de ese color y el navegador deriva el resto de su escala, en claro y en oscuro: véase [Color de marca](#color-de-marca).

`UIBadge`, `UIAlert`, `UIToast`, `UIAvatar`, `UISparkline`, el enlace de `UIStat`, el ítem `danger` de `UIMenu` y la etiqueta destacada de `UINavigationTree` pintan con los pasos de la escala de su color (`--ui-color-<color>-3` de fondo, `-11` de texto y `-7` de borde), no con los tokens semánticos `--ui-color-<color>-soft`, `-text` y `-border`: redefinir éstos en una hoja no les cambia el color. `ui.tokens` sí lo hace, porque asigna también los pasos; en CSS, redefine los pasos o da una clase al componente.

`base: false` omite la base global de UI (véase [Personalización](#personalización)).

Las opciones se validan al cargar el módulo. Los tokens se añaden a la hoja CSS de UI antes de pasar por PostCSS; no se generan estilos inline ni archivos en `node_modules`. Las hojas de la aplicación se cargan después y pueden sobrescribirlos.

### Textos e idiomas

`UIModal`, `UITable`, `UISelect` y `UIThemeToggle` pintan unos pocos textos por su cuenta. El paquete los trae en español e inglés y elige así:

1. **Con `@meekojs/i18n`**, el idioma del documento (`useI18n().locale`), sin configurar nada. UI no depende de ese paquete: lee su contexto si existe.
2. **Sin él**, `ui.locale`.
3. **Sin ninguno**, español, como hasta ahora.

```ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: {
		// Sin @meekojs/i18n, el idioma de los textos; con él, el respaldo de un idioma sin textos.
		locale: 'en',
		messages: {
			en: { table: { empty: 'Nothing here yet.' } },
			fr: {
				modal: { close: 'Fermer' },
				table: { empty: 'Aucune donnée.' },
				select: { empty: 'Aucun résultat', clear: 'Effacer la sélection' },
				themeToggle: {
					labels: { light: 'Clair', dark: 'Sombre', system: 'Système' },
					unknown: 'Changer de thème',
					group: 'Thème',
					cycle: 'Thème : {current}. Passer à {next}',
				},
			},
		},
	},
})
```

| Texto                                                        | Español                                     | Inglés                                        | Lo sustituye en un componente                       |
| ------------------------------------------------------------ | ------------------------------------------- | --------------------------------------------- | --------------------------------------------------- |
| `modal.close`                                                | `Cerrar modal`                              | `Close modal`                                 | `closeLabel`                                        |
| `table.empty`                                                | `No hay datos.`                             | `No data.`                                    | `emptyText`, snippet `empty`                        |
| `select.empty`                                               | `Sin resultados`                            | `No results`                                  | snippet `empty`                                     |
| `select.clear`                                               | `Quitar selección`                          | `Clear selection`                             | `clearLabel`                                        |
| `themeToggle.labels`                                         | `Claro`, `Oscuro`, `Sistema`                | `Light`, `Dark`, `System`                     | `labels`                                            |
| `themeToggle.unknown`                                        | `Cambiar tema`                              | `Change theme`                                | `messages.unknown`                                  |
| `themeToggle.group`                                          | `Tema`                                      | `Theme`                                       | `messages.group`                                    |
| `themeToggle.cycle`                                          | `Tema: {current}. Cambiar a {next}`         | `Theme: {current}. Switch to {next}`          | `messages.cycle`                                    |
| `modal.confirm`                                              | `Confirmar`                                 | `Confirm`                                     | `confirmLabel` de `confirm()`                       |
| `modal.cancel`                                               | `Cancelar`                                  | `Cancel`                                      | `cancelLabel` de `confirm()`                        |
| `copyButton.copy`                                            | `Copiar`                                    | `Copy`                                        | `label`                                             |
| `copyButton.copied`                                          | `Copiado`                                   | `Copied`                                      | `copiedLabel`                                       |
| `copyButton.failed`                                          | `No se pudo copiar`                         | `Could not copy`                              | `failedLabel`                                       |
| `input.show`                                                 | `Mostrar contraseña`                        | `Show password`                               | `showLabel` de `UIInput`                            |
| `input.hide`                                                 | `Ocultar contraseña`                        | `Hide password`                               | `hideLabel` de `UIInput`                            |
| `numberInput.decrease`, `numberInput.increase`               | `Disminuir`, `Aumentar`                     | `Decrease`, `Increase`                        | `decreaseLabel`, `increaseLabel` de `UINumberInput` |
| `composer.label`, `composer.send`, `composer.stop`           | `Mensaje`, `Enviar`, `Detener`              | `Message`, `Send`, `Stop`                     | `label`, `sendLabel`, `stopLabel` de `UIComposer`   |
| `splitView.back`                                             | `Volver`                                    | `Back`                                        | `backLabel` de `UISplitView`                        |
| `steps.complete`, `steps.current`                            | `Completado`, `Actual`                      | `Completed`, `Current`                        | — (texto oculto de `UISteps`)                       |
| `textLink.external`                                          | `(se abre en una pestaña nueva)`            | `(opens in a new tab)`                        | `externalLabel` de `UITextLink`                     |
| `dateRange.from`, `dateRange.to`                             | `Desde`, `Hasta`                            | `From`, `To`                                  | `fromLabel`, `toLabel` de `UIDateRange`             |
| `dateRange.today`, `last7Days`, `thisMonth`, `previousMonth` | `Hoy`, `7 días`, `Este mes`, `Mes anterior` | `Today`, `7 days`, `This month`, `Last month` | `presets` de `UIDateRange`                          |

- **Prioridad.** Una prop o un snippet del componente ganan sobre todo lo demás. Después, `ui.messages` gana sobre los textos del paquete en ese idioma.
- **Idiomas.** `ui.locale` y las claves de `ui.messages` se validan al cargar y se leen en su forma canónica: `EN` es `en` y `pt-br` es `pt-BR`. Una etiqueta inválida, como `en-u`, es un error de configuración.
- **Lo que falta** se toma del idioma base (`pt` para `pt-BR`), de `ui.locale` y, por último, del español. Un idioma de `@meekojs/i18n` sin textos de UI, como `ar`, se muestra en el idioma de `ui.locale`, o en español sin él.
- **`themeToggle.cycle`** es una plantilla de texto, porque las opciones se serializan al cliente: `{current}` y `{next}` son las etiquetas en minúsculas. Para otra forma, usa la función `messages.cycle` del componente. `themeToggle.labels` admite también el nombre de un tema propio.
- **Hidratación.** El idioma sale de la URL o de la configuración y no cambia sin un documento nuevo, así que SSR, prerender e hidratación eligen el mismo texto. `document.lang` y `Accept-Language` no intervienen.

Los tipos `UIMessages` y `UIMessageOverrides` se exportan desde `@meekojs/ui`. Un idioma, una sección o un texto desconocidos, o un valor vacío, detienen el arranque con un error `ui:`.

## Uso

```html
<script lang="ts">
	const name = signal('')
	const error = signal<string | undefined>(undefined)

	function save() {
		error.value = name.value.trim() ? undefined : 'Escribe tu nombre.'
	}
</script>

<template>
	<UIField
		id="user-name"
		label="Nombre"
		description="Como aparecerá en tu perfil."
		bind:error="error.value"
		required
	>
		<snippet
			name="default"
			params="id, describedBy"
		>
			<UIInput
				bind:id="id"
				bind:describedBy="describedBy"
				bind:invalid="Boolean(error.value)"
				model="name"
				required
			/>
		</snippet>
	</UIField>

	<UIButton on:click="save">Guardar</UIButton>
</template>
```

`UIField` entrega el ID del control y el ID de su descripción o error al snippet. Pasa esos valores al control, junto con `invalid` y `required` cuando corresponda: el campo no los propaga automáticamente.

## Componentes

### Container

`UIContainer` centra contenido con un ancho máximo y gutters fluidos, desde móvil hasta 4K. Se registra automáticamente con el módulo.

```html
<UIContainer
	as="section"
	size="4k"
	gutter="md"
	ariaLabel="Proyectos"
>
	<h2>Proyectos del equipo</h2>
</UIContainer>
```

- `size`: `sm` (40rem), `md` (48rem), `lg` (64rem), `xl` (80rem, por defecto), `2xl` (96rem), `3xl` (120rem), `4k` (240rem) o `full` (sin máximo).
- `gutter`: `none`, `sm`, `md` (por defecto) o `lg`. El padding lateral está incluido en el ancho exterior y usa propiedades lógicas para RTL. `md` equivale a `clamp(1rem, 2vw, 4rem)`; `sm`, a `clamp(0.75rem, 1vw, 1.5rem)`; `lg`, a `clamp(1.5rem, 3vw, 6rem)`.
- `as`: `div` por defecto; también `section`, `main`, `article`, `header`, `footer`, `nav` y `aside`.
- `id`, `ariaLabel` y `class`: identidad, nombre accesible y personalización. Requiere el snippet `default`.

Con una raíz de 16px, `4k` admite hasta 3840px CSS. Siempre respeta el ancho del padre y se centra en pantallas mayores; `full` permite ocupar todo el espacio disponible. Para lectura o formularios usa un límite menor, o anida un contenedor con `gutter="none"`. El componente no recorta el contenido ni evita el scroll de sus hijos.

Puedes sobrescribir `--ui-container-max-width` y `--ui-container-gutter` desde una clase del propio contenedor. Los tipos `UIContainerSize`, `UIContainerGutter` y `UIContainerTag` se exportan desde `@meekojs/ui`. La web pública usa Container en su estructura y documenta su API en `/container`.

### Controles básicos

| Componente    | API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `UIButton`    | Ruta (`to`, `params`, `search`), enlace (`href`, `target`, `rel`, `download`) o botón (`type`, `disabled`, `pressed`); véase [UIButton](#uibutton-ruta-enlace-o-botón). Admite `variant`, `color`, `size`, `radius`, `width`, `elevation`, `class`, evento `click` y snippet `default`. Por defecto `button`, `solid`, `primary`, `md` y radio `md`.                                                                                                                                                                                                                                 |
| `UIInput`     | Modelo de texto con `model`. Props: `id`, `name`, `type`, `placeholder`, `required`, `disabled`, `invalid`, `describedBy`, `variant`, `color`, `size`, `radius` y `class`; véase [Aspecto del campo](#aspecto-del-campo). Tipos admitidos: `text`, `email`, `password`, `search`, `url`, `tel`, `number`, `date`, `datetime-local`, `time` y `month`. Por defecto usa `text` y un valor vacío; véase [Números, horas y meses](#números-horas-y-meses). Con `type="password"`, `reveal` añade un botón para ver la contraseña; véase [Mostrar la contraseña](#mostrar-la-contraseña). |
| `UIDateRange` | Dos fechas nativas con `model:from` y `model:to`, atajos (`presets`, `today`), `min`, `max`, `maxDays` y evento `change` con un rango válido; véase [Rango de fechas](#rango-de-fechas-uidaterange).                                                                                                                                                                                                                                                                                                                                                                                 |
| `UIField`     | Requiere `id`, `label` y el snippet `default(id, describedBy)`. Props opcionales: `description`, `error`, `required`, `class`. El error tiene prioridad sobre la descripción y se anuncia con `role="alert"`.                                                                                                                                                                                                                                                                                                                                                                        |

También incluye `UIApp` y `UIModal` para [modales](#modales), `UITable` para [tablas](#tablas), `UICard` para [cards](#cards), y los componentes de navegación y etiquetas siguientes.

### UIButton: ruta, enlace o botón

`UIButton` pinta el elemento que corresponde a lo que hace, con el mismo aspecto (el de `variant`, `color`, `size` y `radius`, más tu `class`), también en hover, foco y con los estilos de enlace de la aplicación:

- **Con `to`**, un `<MeekoLink>`: un enlace a una ruta de la aplicación que navega sin recargar. `to` sólo admite rutas que existen; `params` es obligatorio en una ruta dinámica, con sus claves, y no se admite en una estática; `search` es la query string.
- **Con `href`**, un `<a>` a cualquier URL, con `target`, `rel` y `download`. Con `target="_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.
- **Sin ninguno**, un `<button>` con `type` (`button` por defecto, así que nunca envía un formulario sin pedirlo) y `disabled`.
- **Conmutador con texto.** Desde `1.11`, `pressed` convierte el `<button>` en un conmutador, como en `UIIconButton`: pinta `aria-pressed` (`"true"` o `"false"`) y el aspecto de activo de su `variant`. Sin `pressed` no lleva `aria-pressed`, y en un enlace o una ruta es un error de tipos: `<UIButton variant="outline" bind:pressed="paid.value" on:click="() => (paid.value = !paid.value)">Pagadas</UIButton>`.

```html
<UIButton
	to="/users/[id]"
	bind:params="{ id: user.id }"
	bind:search="{ tab: 'actividad' }"
>
	Perfil
</UIButton>
<UIButton
	href="https://github.com/meekojs/meeko"
	target="_blank"
	variant="outline"
	color="neutral"
>
	GitHub
</UIButton>
<UIButton
	type="submit"
	bind:disabled="saving.value"
	on:click="save"
>
	Guardar
</UIButton>
```

- **Combinaciones inválidas.** `to` con `href`, `type` o `disabled` en un enlace, `target`, `rel`, `download` o `hreflang` en un botón, `resolve` sin `to`, una ruta inexistente y unos `params` que no son los de la ruta son errores de tipos en `meeko check` y en el editor.
- **Un enlace no se deshabilita.** `<a>` no tiene `disabled` nativo y emularlo con `aria-disabled` deja el `href` navegable con el teclado, el clic central o sin JavaScript; quitar el `href` lo saca del orden de tabulación. Por eso `disabled` sólo existe sin `to` ni `href`: si la acción no está disponible, no pinte el enlace o use un botón deshabilitado.
- **Atributos.** `id`, `title`, `lang`, `tabindex`, `aria-*` y `data-*` llegan al elemento en las tres formas (`UIForwardedAttributes`: los comunes a `<a>` y `<button>`). Un enlace, con `to` o con `href`, acepta además `target`, `rel`, `download` y los atributos propios de `<a>` (`UIAnchorAttributes`: `hreflang`, `ping`, `referrerpolicy`…). `on:click` recibe el `MouseEvent` en las tres; en un enlace, `event.preventDefault()` cancela la navegación.
- **Enlaces localizados.** Con `to`, el `href` pasa por los resolvedores de enlaces de la aplicación, como `<MeekoLink>`: con `@meekojs/i18n`, `<UIButton to="/guide">` apunta a `/en/guide` en una página en inglés, `hreflang="es"` elige otro idioma y `bind:resolve="false"` deja la ruta tal cual.
- **Aspecto.** Es la receta `buttonTheme` de `@meekojs/ui/theme`, sobre el catálogo compartido: `variant` es el tratamiento (`solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`) y `color`, el color semántico (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`); cada pareja pinta con los pasos de su escala. `size` va de `xs` a `xl` sobre los tokens `--ui-control-*`, `radius` de `none` a `full`, `width` es `auto` o `full` y `elevation` añade sombra. Sin ellas es `solid`, `primary`, `md` y radio `md`. `class` se fusiona con Tailwind Merge: una utilidad tuya gana a la de la receta que fija la misma propiedad (`class="rounded-none"` quita el radio). Un `outline` `neutral` conserva el borde de los controles (`--ui-color-control-border`), con contraste 3:1.
- **Desde la API anterior.** `tone`, `shape` y los valores `primary` y `secondary` de `variant` ya no existen: `variant="primary"` es `variant="solid" color="primary"` (el aspecto por defecto); `variant="secondary"`, `variant="surface" color="neutral"`; `variant="outline"` y `variant="ghost"`, lo mismo con `color="neutral"`; `tone="danger"`, `color="danger"`, y `shape="pill"`, `radius="full"`. La prop `appearance` desaparece: sus claves son props.
- **Tipos.** `UIButtonProps`, `UILinkProps`, `UIRouteTarget`, `UIForwardedAttributes`, `UIAnchorAttributes`, `UIActionAppearance` y los valores del aspecto (`UIButtonVariant`, `UIButtonColor`, `UIButtonSize`, `UIButtonRadius`, `UIButtonWidth` y `UIButtonElevation`) se importan desde `@meekojs/ui/runtime`.

### UIIconButton y UIHint

`UIIconButton` es una acción de sólo icono con las tres formas de `UIButton` (`to`, `href` o un `<button>`), sus `variant` (salvo `link`), `color`, `size`, `radius`, `elevation`, `loading`, `disabled`, `type` y evento `click`. Es cuadrada, `ghost` y `neutral` por defecto. `label` es obligatorio: es su nombre accesible (`aria-label`) y el texto de su `UITooltip`, que no se anuncia como descripción para no leerlo dos veces; `tooltip="false"` lo quita si el contexto ya explica la acción. El icono es `icon`, el nombre de un icono del paquete (`UIIconName`: `close`, `menu`, `check`, `info`…) o el trazo `d` de un `<path>` en una rejilla de 16 por 16, o el snippet `default`, con un `<svg aria-hidden="true">` propio.

```html
<UIIconButton
	label="Cerrar"
	icon="close"
	on:click="close"
/>
<UIIconButton
	label="Fijar el panel"
	variant="outline"
	bind:pressed="pinned.value"
	on:click="() => (pinned.value = !pinned.value)"
>
	<svg
		viewBox="0 0 16 16"
		aria-hidden="true"
	>
		<path d="M8 2v12" />
	</svg>
</UIIconButton>
<UIIconButton
	label="Ajustes"
	to="/settings"
	icon="menu"
/>
```

`UIHint` es un ⓘ con una ayuda en un tooltip, para ponerlo junto a un texto o dentro de un encabezado. Toma el tamaño y el color del texto que lo rodea (`em`), se alcanza con el teclado y abre la ayuda con el puntero, con el foco y al pulsarlo, también en táctil. Es un `<button>` nombrado por `label` (por defecto el texto `hint.label` de los mensajes, «Más información») y descrito por la ayuda (`aria-describedby`). La ayuda es `text` o el snippet `default`; `placement` dice dónde se abre (`top` por defecto).

```html
<h2>Ingresos <UIHint text="Importe cobrado, sin impuestos ni devoluciones." /></h2>
<p>
	Margen bruto
	<UIHint
		label="Qué es el margen"
		placement="right"
	>
		Ingresos menos los
		<em>costes directos</em>
	</UIHint>
</p>
```

- **Contenido de frase.** Los dos pintan sólo un botón o un enlace y un `<span>` con `popover`, así que valen dentro de `<p>`, `<h2>` o `<label>` sin romper la hidratación.
- **Conmutadores.** `pressed` sólo existe en un `<button>`: pinta `aria-pressed` y el aspecto de activo. Un enlace con `pressed` es un error de tipos.
- **Deshabilitados.** Un `<button disabled>` no recibe foco y algunos navegadores no le dan eventos de puntero, así que su tooltip puede no abrirse: si el motivo importa, explícalo fuera del botón.
- **Defaults.** `ui.defaults.iconButton` admite `variant`, `color`, `size`, `radius`, `class` y los slots `base`, `icon` y `tooltip`; `ui.defaults.hint`, `class` y los mismos slots.
- **Tipos.** `UIIconButtonProps`, `UIIconName`, `UIHintProps` y `HintSnippets` se importan desde `@meekojs/ui/runtime`.

### UICopyButton

`UICopyButton` copia `value` al portapapeles con el mismo mecanismo que el botón de `UICodeBlock` (`copyText()`, con la API del portapapeles o, sin ella, una selección). Con texto tiene el aspecto de `UIButton` (`surface` y `neutral` por defecto) y su texto pasa a «Copiado» o «No se pudo copiar» durante el mismo tiempo que el de un bloque de código; con `iconOnly`, el de `UIIconButton` (`ghost` por defecto), con su tooltip y nombrado por `label`, y el icono pasa a una marca o una cruz.

```html
<UICopyButton value="pnpm add @meekojs/ui" />
<UICopyButton
	bind:value="token.value"
	iconOnly
	label="Copiar el token"
	on:copy="() => track('token')"
	on:copyError="(error) => console.warn(error)"
/>
```

- **Accesible.** El resultado se anuncia en una región `role="status"` que existe desde el SSR, vacía hasta que hay algo que decir. Con `iconOnly` el nombre del botón no cambia: lo dice el aviso.
- **Sin JavaScript.** No puede copiar, así que espera oculto (`visibility: hidden`, sin mover nada) hasta que se hidrata en un navegador que puede copiar.
- **Eventos.** `copy` recibe el texto copiado y `copyError`, el error.
- **Estado.** El botón lleva `data-copy-state` (`idle`, `copied` o `failed`). En todas las variantes salvo `solid` el botón toma el tono `success` o `danger` del resultado (texto, borde y relleno), tal como lo calcula la superficie más cercana, y `--ui-copy-button-copied-color` y `--ui-copy-button-failed-color`, que no vienen declarados, lo sustituyen en cualquier elemento; sobre un sólido, el texto conserva su color.
- **Textos.** `label`, `copiedLabel` y `failedLabel`, o los mensajes `copyButton.copy`, `copyButton.copied` y `copyButton.failed` de [los textos](#textos-e-idiomas).
- **Props.** `variant` (salvo `link`), `color`, `size`, `radius`, `disabled`, `tooltip` y `placement` (con `iconOnly`), `class` y `ui` (`base`, `status`); `id`, `aria-*` y `data-*` llegan al botón. `ui.defaults.copyButton` admite `variant`, `color`, `size`, `radius` y `class`. Es contenido de frase.
- **Tipos.** `UICopyButtonProps` se importa desde `@meekojs/ui/runtime`.

### Mostrar la contraseña

`<UIInput type="password" reveal>` pone al final del campo un botón con un ojo que lo cambia entre contraseña y texto. Con otro `type`, `reveal` no hace nada, y sin `reveal` el marcado es sólo el `<input>`.

```html
<UIInput
	id="password"
	type="password"
	name="password"
	autocomplete="current-password"
	reveal
	model="password"
/>
```

- **Accesible.** Es un `<button type="button">`, así que no envía el formulario, con `aria-pressed` (`true` con la contraseña a la vista) y `aria-controls` con el `id` del campo si lo tiene. Su nombre es `showLabel` o el mensaje `input.show` («Mostrar contraseña») y, a la vista, `hideLabel` o `input.hide` («Ocultar contraseña»). Al pulsarlo, el foco se queda en el botón.
- **Sin JavaScript.** Espera invisible (`visibility: hidden`, sin mover nada) hasta hidratar; el campo sigue siendo de contraseña.
- **Aspecto.** Un cuadrado tan alto como `--ui-control-height-md`, con el color del texto suave; el campo reserva ese hueco al final. Se deshabilita con el campo.
- **Props.** `reveal`, `showLabel` y `hideLabel`, en `UIInputProps`.

### Números, horas y meses

`UIInput` admite `type="number"`, `"time"` y `"month"`, además de `date` y `datetime-local`. `min`, `max`, `step` e `inputmode` son los atributos nativos y llegan tal cual al `<input>`.

```html
<UIInput
	type="number"
	name="quantity"
	min="0"
	step="0.5"
	inputmode="decimal"
	model="quantity"
/>
<UIInput
	type="time"
	name="start"
	step="900"
	model="start"
/>
<UIInput
	type="month"
	name="period"
	min="2026-01"
	model="period"
/>
```

- **El modelo es texto.** También con `number`, el modelo es un `Signal<string>` con el texto del control (`'42'`, `'09:30'`, `'2026-11'`), como el `model` de un `<input>` nativo: un campo vacío o a medio escribir (`-`, `1e`) no tiene número, y un `number` lo perdería. Conviértelo donde lo uses (`Number(quantity.value)`, o un `v.transform` en el schema de `useForm`); vacío es `''`.
- **Aspecto.** Las cifras de `number`, `time`, `month`, `date` y `datetime-local` tienen el mismo ancho (`tabular-nums`) y, en WebKit, el valor de una fecha o una hora se alinea al principio. Los selectores y los botones de incremento son los del navegador, con el `color-scheme` del tema.

### Aspecto del campo

`UIInput` es la receta `inputTheme` de `@meekojs/ui/theme`, sobre el catálogo compartido: `variant` es el tratamiento (`outline`, `surface`, `soft` o `ghost`, sólo la línea inferior) y `color`, el color semántico (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`) del fondo y del texto. `size` va de `xs` a `xl` sobre los tokens `--ui-control-*` y `radius`, de `none` a `full`. Sin ellas es el campo de siempre: `outline`, `neutral`, `md` y radio `md`.

```html
<UIInput
	name="q"
	type="search"
	variant="soft"
	color="primary"
	size="lg"
	radius="full"
	model="query"
/>
```

- **Borde y error.** Sea cual sea su color, el borde es el de los controles (`--ui-color-control-border`, con contraste 3:1), y `invalid` lo cambia al de peligro.
- **Tamaño.** Cada `size` mide el alto de su token `--ui-control-height-*`, como un `UIButton` del mismo tamaño: `xs` y `sm` toman además el texto de ese botón (12px y 14px, en `--ui-input-font-size-xs` y `-sm`) y un relleno vertical menor; de `md` en adelante el texto es `--ui-input-font-size`. Con puntero táctil (`pointer: coarse`) los tres valen 16px, para que iOS no amplíe la página al enfocar el campo, y el campo crece por encima de `--ui-control-height-*` lo que pida esa línea. `size` es la variante, no el atributo nativo: ya no llega al `<input>`, así que el ancho en caracteres se da con una clase (`class="w-48"` o `class="max-w-[20ch]"`).
- **Por aplicación.** `ui.defaults.input` admite `variant`, `color`, `size`, `radius` y `class`; la prop de la instancia gana.
- **Desde la API anterior.** La prop `appearance` desaparece: sus claves son props (`bind:appearance="{ variant: 'soft' }"` es `variant="soft"`), y `color` admite ahora los siete colores. `<UIInput size="20">` ya no fija el ancho nativo: usa una clase.
- **Tipos.** `UIInputVariant`, `UIInputColor`, `UIInputSize` y `UIInputRadius` se importan desde `@meekojs/ui/runtime`; `InputThemeProps`, desde `@meekojs/ui/theme`.

### Rango de fechas: UIDateRange

`UIDateRange` agrupa dos `<input type="date">` nativos, «Desde» y «Hasta», en un `<fieldset>` con nombre, con atajos y la validación del rango: lo que una página de filtros arma a mano con dos `UIInput type="date"`.

```html
<script lang="ts">
	import type { UIDateRangeValue } from '@meekojs/ui/runtime'

	const from = signal('')
	const to = signal('')
	function load(range: UIDateRangeValue) {
		// Sólo llega un rango completo y válido.
	}
</script>

<template>
	<UIDateRange
		label="Periodo"
		model:from="from"
		model:to="to"
		fromName="desde"
		toName="hasta"
		today="2026-11-24"
		min="2020-01-01"
		bind:maxDays="366"
		on:change="load"
	/>
</template>
```

- **Modelos.** `model:from` y `model:to`, dos `Signal<string>` con `YYYY-MM-DD` o `''`, como el `model` de `UIInput type="date"`. Reflejan lo que escribe el usuario, también un rango inválido o a medias, para que el campo nunca deshaga su edición. También admiten `bind:from` y `on:update:from`.
- **`change`.** Recibe `{ from, to }` sólo cuando el usuario (al escribir o con un atajo) deja un rango completo, válido y distinto del último en vigor, sea el último emitido o el que haya escrito el padre. Un rango al revés, demasiado largo, fuera de límites o con una fecha a medias no lo emite: carga los datos en `change`, no al observar los modelos.
- **Atajos.** `presets` es una lista de `{ label, range(today) }`, donde `today` es `YYYY-MM-DD` y `range` devuelve `{ from, to }`. Por defecto: «Hoy», «7 días» (hoy y los seis anteriores), «Este mes» (del día 1 a hoy) y «Mes anterior» (entero; en enero, diciembre del año anterior), con los textos `dateRange.today`, `last7Days`, `thisMonth` y `previousMonth`. `bind:presets="[]"` los quita. El que coincide con el rango lleva `aria-pressed="true"`; son botones `type="button"` en un grupo llamado `dateRange.presets` («Atajos»).
- **«Hoy», SSR e hidratación.** El componente nunca lee el reloj al pintar. Con `today` (pásalo desde el servidor, en la zona horaria del negocio) el HTML ya trae los atajos activos y la hidratación encuentra lo mismo. Sin `today`, los atajos se pintan deshabilitados en el servidor y al hidratar, y se activan al montar con la fecha local del navegador: no hay desajuste. Las fechas se calculan como días del calendario en UTC, sin depender de la zona horaria, con fines de mes y años bisiestos.
- **Validación.** `min` y `max` (`YYYY-MM-DD`) llegan a los dos campos y se comprueban en cada fecha, aunque falte la otra. `maxDays` cuenta los dos extremos: con `366` cabe un año bisiesto entero. Un rango inválido marca con `aria-invalid` (y el borde de peligro) las fechas culpables, y un mensaje con `role="alert"`, referido por su `aria-describedby`, dice el motivo: `dateRange.order`, `tooLong` (`{days}`), `beforeMin` (`{min}`) o `afterMax` (`{max}`), con las fechas formateadas en el idioma del documento. Una fecha vacía no es un error; usa `required` para exigirlas. `invalid` marca las dos fechas por una validación propia, sin mensaje.
- **Nombre y `UIField`.** `label` pinta una `<legend>` visible; `ariaLabel` nombra el grupo sin ella. Dentro de `UIField`, pásale `bind:id="id"` y `bind:describedBy="describedBy"`: el grupo toma su nombre de la etiqueta del campo (`aria-labelledby="<id>-label"`; `UIField` da ese `id` a su `<label>`) y las dos fechas, su descripción. Sin nada de eso, el grupo se llama `dateRange.label` («Periodo»). Las etiquetas de las fechas son `fromLabel` y `toLabel`, o `dateRange.from` y `dateRange.to`.
- **Formularios.** `fromName`, `toName`, `form`, `required` y `disabled` (que deshabilita también los atajos, por ser el del `<fieldset>`).
- **Aspecto.** Es la receta `dateRangeTheme` de `@meekojs/ui/theme`, sin variantes. Las fechas tienen el aspecto de `UIInput type="date"` (`inputTheme`), y los atajos, el de un `UIButton` `outline` `neutral` `sm` (`buttonTheme`), con el acento suave del color primario al estar pulsados. Las dos fechas comparten fila y bajan una bajo otra si no caben. `class` llega al `<fieldset>` y `ui`, a `base`, `legend`, `presets`, `preset`, `fields`, `field`, `fieldLabel`, `input` y `error`; `ui.defaults.dateRange` admite `class` y `ui`.
- **Tipos.** `UIDateRangeProps`, `UIDateRangeValue`, `UIDateRangePreset` y `UIDateRangeIssue`, desde `@meekojs/ui/runtime`.

### UIAvatar

`UIAvatar` pinta la foto de una persona o, sin ella, sus iniciales: la primera letra de hasta dos palabras de `name` («Ana Pérez» es «AP») y, si `name` es un correo, sólo la primera letra de lo que va antes de la `@`. Sin nombre, pinta el snippet `fallback` o el glifo de una persona.

```html
<UIAvatar name="Ana Pérez" />
<UIAvatar
	name="Ana Pérez"
	bind:src="user.avatarUrl"
	size="sm"
	radius="md"
/>
<UIButton variant="ghost" color="neutral" ariaLabel="Tu cuenta"><UIAvatar bind:name="user.email" size="sm" decorative /></UIButton>
```

- **Accesible.** Con foto, su `alt` es el nombre; sin ella, la caja es `role="img"` con `aria-label`, y las iniciales no se leen. `label` sustituye a `name` como nombre accesible. Dentro de un control que ya tiene nombre, `decorative` lo oculta (`aria-hidden="true"` y `alt=""`).
- **Imagen que falla.** Si la foto no carga, pasa a las iniciales al hidratar, también si falló antes. Otra `src` lo vuelve a intentar.
- **Tamaños y forma.** `size` es `sm`, `md` (por defecto) o `lg`, de `--ui-avatar-size-sm` (1,5rem, cabe en un control `sm`), `-md` (2rem) y `-lg` (2,5rem), con el texto de `--ui-avatar-font-size-*`. `radius` va de `none` a `full` (por defecto, un círculo).
- **Colores.** Es la receta `avatarTheme` de `@meekojs/ui/theme`: `variant` (`soft` por defecto, `solid`, `surface` u `outline`) y `color` (los siete semánticos; `primary` por defecto) pintan el fondo y las iniciales.
- **Desde la API anterior.** `shape` desaparece: `shape="circle"` es `radius="full"`, el valor por defecto, y `shape="rounded"`, `radius="md"`. Los tokens `--ui-avatar-bg`, `--ui-avatar-color` y `--ui-avatar-radius` ya no existen: usa `variant`, `color` y `radius`, o `class`.
- **Props.** `name`, `src`, `size`, `variant`, `color`, `radius`, `label`, `decorative`, `class` y `ui` (`base`, `image`, `glyph`); snippet `fallback`. `ui.defaults.avatar` admite `size`, `variant`, `color`, `radius`, `class` y `ui`. Es contenido de frase.
- **Tipos.** `UIAvatarProps`, `AvatarSnippets` y los valores `UIAvatarVariant`, `UIAvatarColor`, `UIAvatarRadius` y `UIAvatarSize` se importan desde `@meekojs/ui/runtime`.

### Texto y código en línea

- `UIText` pinta un texto con el elemento de `as` (`span` por defecto; `p`, `h1`…`h6`, `label`, `time`, `strong`, `blockquote`, `figcaption`…) y la escala de UI. Cada prop fija sólo lo suyo y sin ella el texto hereda: `size` es un paso de la escala (`xs`…`6xl`, con su interlineado y su interletrado) o un papel (`body`, `lead`, `heading-sm`, `heading-md`, `heading-lg`, `heading-xl`, `display`) que lee `--ui-text-<papel>-size`, `-line-height` y `-tracking`; `color` es `default`, `muted` o el paso 11 de un tono (`auto`, `primary`, `secondary`, `success`, `info`, `warning`, `danger`); `weight` (`normal`, `medium`, `semibold`, `bold`), `font` (`sans`, `mono`, `display`, que lee `--ui-font-display`), `align`, `wrap` (`normal`, `balance`, `pretty`) y `truncate`. Los demás atributos llegan al elemento. Receta `textTheme`; `ui.defaults.text` acepta `class`.
- `UICode` es código en línea, un `<code>` con los colores del código de UI (`color="code"`, por defecto) o de un tono del catálogo, `variant` `soft` (por defecto), `outline` o `plain`, y `size` `inherit` (por defecto, `--ui-prose-code-size` del texto que lo rodea), `xs`, `sm` o `md`. Receta `codeTheme`; `ui.defaults.code` acepta `class`, `variant`, `color` y `size`. Para un bloque, `UICodeBlock`.

```html
<UIText as="h2" size="heading-md" weight="semibold" wrap="balance">Productos</UIText>
<UIText as="p" color="muted">Edita <UICode>meeko.config.ts</UICode> y reinicia el servidor.</UIText>
```

Una aplicación da su escala a todos los textos redefiniendo los tokens en su hoja, en `:root, [data-theme]` como los demás:

```css
:root,
[data-theme] {
	--ui-font-display: 'Onest', var(--ui-font-sans);
	--ui-text-heading-md-size: clamp(1.5rem, 1.25rem + 0.8vw, 2.25rem);
	--ui-text-heading-md-tracking: -0.025em;
}
```

Las utilidades `text-ui-xs`, `text-ui-sm`… que defina una aplicación no las reconoce la fusión de clases de UI, que las toma por un color: en `class` o `ui` de un componente de UI quitan su color de texto. Usa los pasos de UI (`text-xs`, `text-sm`…) o `text-(length:--mi-token)`.

### Navegación y etiquetas

- `UILink` da apariencia de acción a un `<a>` real, con los defaults de `ui.defaults.link`. Recibe `href` (cualquier URL) o `to` (una ruta de la aplicación con `params` y `search` tipados, como en `UIButton`, con navegación del cliente y el `href` localizado con `@meekojs/i18n`); uno de los dos, no ambos. Con los dos acepta `target`, `rel`, `download`, `hreflang` y `lang`. Comparte `variant`, `color`, `size`, `radius`, `width` y `elevation` con `UIButton`, y admite `ariaLabel`, `class`, `id`, `title`, `aria-*`, `data-*` y evento `click`. No simula botones ni utiliza roles artificiales. Para `target="_blank"` añade `noopener noreferrer` si no se especifica `rel`.
- `UILinkCard` es una superficie enlazada: requiere `title` y un destino, `href` (cualquier URL) o `to` (una ruta de la aplicación con `params`, `search` y `resolve`, como en `UILink`, con navegación del cliente y el `href` localizado con `@meekojs/i18n`), con `description`, `class` y snippet `default` opcionales. Su aspecto es la receta `linkCardTheme`, con los `variant`, `color`, `radius` y `elevation` de `UICard` y sus valores por defecto, más los estados del puntero; admite `ui.defaults.linkCard` con esas cuatro. Acepta `target`, `rel`, `download`, `hreflang`, `lang`, `id`, `aria-*`, `data-*` y evento `click`; `title` es el texto de la card, no el atributo HTML. El contenido no debe incluir otros enlaces ni botones porque toda la card es un único enlace.
- `UITextLink` (desde `1.16`) es el enlace de texto, el de `UIProse` como componente: un `<a>` (con `href`) o un `<MeekoLink>` (con `to`, `params`, `search`, `resolve` y `match`) sin la caja de un control, con el acento de la superficie y subrayado. `color` (`auto` por defecto, `default`, `muted`, `inherit`, `primary`, `secondary`, `success`, `info`, `warning` o `danger`), `underline` (`always` por defecto, `hover` o `none`), `size` (`inherit` por defecto, `xs`, `sm`, `md` o `lg`) y `weight` (`inherit`, `medium` o `semibold`). Un `href` que empieza por `http://` o `https://` se abre en una pestaña nueva (`target="_blank"`, `rel="noopener noreferrer"`), con un icono y el aviso `textLink.external` para lectores de pantalla (o `externalLabel`); `bind:external="false"` lo evita y `external` lo fuerza. Los iconos van en los snippets `start` y `end`, o como `<svg>` en el contenido, con el tamaño de la letra. Reenvía `target`, `rel`, `download`, `hreflang`, `lang`, `id`, `aria-*`, `data-*` y el evento `click`. Su aspecto es la receta `textLinkTheme` (slots `base`, `start`, `end` e `icon`) y admite `ui.defaults.textLink` con `color` y `underline`. Para un enlace con aspecto de botón, `UILink`.
- `UIBadge` muestra metadatos con la receta `badgeTheme`: `variant` (`soft` por defecto, `solid`, `surface` u `outline`), `color` (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`; `neutral` por defecto) y `radius` (de `none` a `full`; `full` por defecto), con `dot`, `class`, `ui` (`base`, `dot`) y snippet `default` obligatorio. `ui.defaults.badge` admite `variant`, `color`, `radius`, `class` y `ui`. Conserva semántica de texto; no añade anuncios o interacción. `tone` y `appearance` desaparecen: `tone="success"` es `color="success"`, `tone="accent"` es `color="primary"`, y las claves de `appearance` son props. Los valores `UIBadgeVariant`, `UIBadgeColor` y `UIBadgeRadius` se importan desde `@meekojs/ui/runtime`.

```html
<UILink
	to="/docs"
	variant="solid"
	color="primary"
>
	Empezar
</UILink>
<UILinkCard
	to="/docs/framework"
	title="Framework"
	description="Rutas, SSR y datos."
/>
<UIBadge color="info">Función</UIBadge>
```

La web pública `apps/meeko` consume estas acciones en su portada, cabecera y errores; `UILinkCard` compone el índice documental y `UIBadge` los metadatos de referencia. Su `meeko.config.ts` enlaza los tokens con la paleta actual, incluidas las acciones neutras y el foco azul.

Desde UI 1.8, `UIPopover`, `UISelect`, `UICombobox` y `UIThemeToggle` están en el módulo UI. `MeekoPopover`, `MeekoSelect` y `MeekoThemeToggle` quedaron obsoletos en core 1.8 y se retirarán en 2.0. Para sustituir `MeekoSelect`, usa `UISelect` para elegir una opción o `UICombobox` si necesitas búsqueda o selección múltiple; no tienen el mismo contrato. Véase [Migración a 1.8](migration-1.8.md).

## Personalización

[`DESIGN.md`](../packages/ui/DESIGN.md) es el contrato visual: qué token usar para cada cosa, tamaños, tipografía y estados. Las hojas del módulo se cargan antes de `app/styles/main.css`. Sobrescribe las variables CSS desde esa hoja de la aplicación:

```css
:root {
	--ui-color-primary-9: #6750a4;
	--ui-color-primary-10: #503d85;
	--ui-radius-md: 0.75rem;
}

:root[data-theme='dark'] {
	--ui-color-primary-9: #7c5cff;
	--ui-color-primary-10: #8a6eff;
}
```

El tema oscuro usa `data-theme="dark"` en el elemento raíz.

El módulo carga además la base global en la capa `ui-base`: la [escala fluida](../packages/ui/DESIGN.md#escala-fluida) de la raíz, reset, `body` con fondo, texto y fuente, `color-scheme`, `::selection`, barras de desplazamiento y foco. Sirve también Inter en `/_meeko-ui/fonts/`, con su `preload` y, desde `1.13`, con caché larga (`immutable`) porque el hash de su contenido va en el nombre, de modo que la aplicación no necesita copiar la fuente. Cualquier regla de la aplicación gana a esa capa; `ui: { base: false }` la omite por completo.

### Clases por slot

Los componentes se pintan con clases de Tailwind 4 que tu aplicación compila junto con las suyas en `app/styles/main.css` (véase [Empezar en una aplicación](ui.md#empezar-en-una-aplicación)): necesita `tailwindcss` instalado. Leen los tokens `--ui-*`, así que `ui.tokens`, el tema oscuro y redefinir un token cambian también los componentes.

Para retocar un componente concreto, dale tus clases:

- **`class`** llega al elemento raíz, como siempre. En `UITable` llega a la `<table>`.
- **`ui`** añade clases a cada parte, por el nombre de su slot. `class` equivale a `ui.base` y se añade después. Sólo la tienen los componentes con varias partes; `UIButton`, `UILink`, `UIInput`, `UITextarea` y `UIContainer` usan `class`.

```html
<UICard
	title="Plan Pro"
	class="pricing-card"
	bind:ui="{ header: 'pricing-header', title: 'pricing-title', footer: 'pricing-footer' }"
>
	…
</UICard>
<UIField
	id="email"
	label="Correo"
	bind:ui="{ label: 'form-label', error: 'form-error' }"
>
	…
</UIField>
<UIBadge
	color="success"
	dot
	bind:ui="{ dot: 'pulse' }"
>
	Publicado
</UIBadge>
```

```ts
useToast().add({ text: 'Guardado', ui: { base: 'toast-wide' } })
```

Los nombres de los slots están en el JSDoc de cada tipo de props (`UICardProps`, `UIFieldProps`…), y el editor los completa. `UIThemeProps` y `UIVariantSlots`, de `@meekojs/ui/runtime`, describen las props de un componente con sus variantes y su `ui`.

**Qué gana.** Tus clases se fusionan con las del componente con Tailwind Merge, en todos los componentes: una utilidad tuya sustituye a la de la receta que fija la misma propiedad con los mismos modificadores (`class="bg-amber-500"` en `UIInput` quita `bg-control`, pero no `not-disabled:hover:bg-control-hover`), y el resto de clases se conserva. Vale para `class`, para cada slot de `ui` y para `ui.defaults`, cuyas clases van antes que las de la instancia, que ganan. Una clase que no es de Tailwind (`pricing-title`) no choca con ninguna y se suma. Un tamaño de fuente (`text-sm`) no quita el interlineado de la receta (`leading-*`): en Tailwind 4 se suman en cualquier orden. Donde la receta conserva el interlineado del padre (`text-sm/[inherit]`, como la etiqueta de `UIField`), tu `text-lg` la sustituye y trae el interlineado de Tailwind para ese tamaño; añade `leading-*` si quieres otro. `mergeClasses` y `themeMergeConfig`, de `@meekojs/ui/theme`, son esa misma fusión, para tus propias recetas. Los estilos de UI siguen las capas de Tailwind, porque tu `app/styles/main.css` los compila junto con los tuyos (`@import 'tailwindcss';` y `@import '@meekojs/ui';`): `ui-base` (la base global, en su propia hoja) queda justo encima del preflight (`base`), lo que aún se escribe a mano, como las View Transitions, va en `components`, y las utilidades de UI, en `utilities`, junto a las de tu aplicación; entre dos utilidades en conflicto no decide la capa, sino la fusión, que deja sólo la tuya. Por eso cualquier regla sin capa de tu CSS gana a todas, sea cual sea su especificidad, y el preflight no quita a los componentes sus bordes, relleno ni fondo. Una regla sobre un elemento, como `a { color: … }`, también gana a un enlace de UI: limítala a tu contenido si no quieres cambiar los componentes.

```css
/* app/styles/main.css, sin @layer */
.pricing-title {
	color: var(--ui-color-primary-text);
}
.form-error {
	font-weight: var(--ui-font-weight-semibold);
}
```

### Clases y variantes por defecto

`ui.defaults` da a todas las instancias de un componente las mismas clases, sin repetirlas en cada una: así cambia una aplicación la densidad de todo su panel. La clave es el nombre del componente en camelCase sin el prefijo `UI` (`card`, `table`, `stat`, `alert`, `descriptionList`, `modal`, `drawer`…), y cada componente que acepta `class` o `ui` admite aquí las dos:

```ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: {
		defaults: {
			card: { padding: 'sm', ui: { header: 'panel-card-header' } },
			table: { density: 'compact', class: 'panel-table' },
			stat: { ui: { value: 'panel-stat-value' } },
		},
	},
})
```

- **`class` y `ui` se suman.** Las clases de `ui.defaults` se añaden a las de cada instancia, no las sustituyen: van primero las del componente, después las de `ui.defaults` y al final las de la instancia. `class` llega donde llega la prop de la instancia: en `UITable`, a la `<table>`. Sin fusión de clases, en un conflicto decide la cascada, como explica [Qué gana](#clases-por-slot): una regla sin capa de tu aplicación gana a las de UI, y entre dos reglas tuyas deciden su especificidad y su orden en tu hoja, no el orden de las clases en el atributo.
- **Variantes.** Unas pocas admiten un valor de base: `variant`, `color`, `size` y `radius` en `button`, `link`, `iconButton`, `copyButton` e `input`; `size`, `variant`, `color` y `radius` en `avatar`; `variant`, `color` y `radius` en `badge`; `variant`, `color`, `radius`, `elevation`, `padding`, `density` y `actionsWrap` en `card`; `variant`, `color`, `radius` y `elevation` en `linkCard`; `size` en `segmentedControl` y `numberInput`; `size` y `radius` en `composer`; `gap` en `fieldGroup`; `variant`, `color` y `size` en `code`; `color` y `underline` en `textLink`; `color`, `size` y `variant` en `progress`; `color` y `size` en `statusDot`; `variant`, `orientation`, `size` y `color` en `steps`, y `density` en `table`. La prop explícita de la instancia gana siempre. En `card`, un `padding` o una `density` de la instancia ganan a los dos de `ui.defaults`, y en cada nivel `padding` gana a `density`. Las demás variantes no tienen default porque dependen de cada instancia: el `variant` y el `color` de `UIAlert` o `UIToast` dicen qué es el mensaje, y `layout`, `side`, `sticky`, `size` de `UIModal` o `columns` siguen a la estructura y el contenido de cada página. Su aspecto se retoca con `class` y `ui`.
- **Componentes.** `UIButton`, `UILink`, `UIInput`, `UITextarea`, `UIContainer`, `UIProse`, `UIPopover` y `UITooltip` no tienen slots: sólo admiten `class`. `toast` sólo admite `ui` y también se aplica a los avisos de `useToast()`. `markdownEditor` es `UIMarkdownEditor`, de `@meekojs/ui/editor`. El tipo `UIDefaults` describe cada componente con sus slots reales, y el editor los completa.
- **Validación.** Un componente, una opción o un slot desconocidos, una clase vacía o un valor de variante que no existe hacen fallar la carga del módulo con un error que dice qué se admite, como `ui: unknown slot head in defaults.card.ui; its slots are base, header, title, description, actions, body, footer`.
- **Cliente.** Los defaults viajan con el JavaScript de cada página, como una copia plana de los valores validados: pon ahí clases, no datos.

### Migración desde las clases retiradas

Antes, los componentes llevaban clases `.meeko-ui-*` y atributos `data-*` que sólo servían para darles estilo, y una aplicación podía seleccionarlos en su CSS. Ya no existen: una regla como `.meeko-ui-card-title { … }` o `.meeko-ui-button[data-variant='outline'] { … }` deja de aplicarse sin dar error. Para migrar:

1. Busca en tus hojas y plantillas `meeko-ui-` y los selectores de atributo de componentes de UI (`[data-variant]`, `[data-tone]`, `[data-size]`…).
2. Pon un nombre tuyo en el componente, con `class` o con la parte que corresponda de `ui`, según la tabla.
3. Cambia el selector de tu regla por ese nombre. Si la regla dependía de una variante (`[data-variant='outline']`), pon la clase sólo donde usas esa variante, o pásala desde el mismo sitio que la prop.
4. Deja tu regla sin `@layer`: así gana a la de UI.

| Clase o atributo retirado                                                                                                                            | Ahora                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.meeko-ui-button` y sus `data-variant`, `data-size`, `data-shape`, `data-tone`                                                                      | `class` de `UIButton` o `UILink`; la variante, con las props `variant`, `color`, `size` y `radius`.                                                       |
| `.meeko-ui-badge`, `-badge-dot`                                                                                                                      | `UIBadge`: `class` (o `ui.base`) y `ui.dot`.                                                                                                              |
| `.meeko-ui-input`, `-textarea`                                                                                                                       | `class` de `UIInput` o `UITextarea`.                                                                                                                      |
| `.meeko-ui-field`, `-field-label`, `-field-description`, `-field-error`, `-field-meta`, `-counter`                                                   | `UIField`: `ui.base`, `ui.label`, `ui.description`, `ui.error`, `ui.meta`, `ui.counter`.                                                                  |
| `.meeko-ui-choice`, `-choice-content`, `-choice-description`, `-switch`                                                                              | `UICheckbox` o `UISwitch`: `ui.base`, `ui.content`, `ui.description`; el control, `ui.input`.                                                             |
| `.meeko-ui-radio-group`, `-radio-options` y su `data-variant`                                                                                        | `UIRadioGroup`: `ui.base`, `ui.options`, `ui.option`, `ui.legend`, `ui.input`; la prop `variant`.                                                         |
| `.meeko-ui-slider`                                                                                                                                   | `UISlider`: `ui.base` y `ui.input`.                                                                                                                       |
| `.meeko-ui-card`, `-card-header`, `-card-title`, `-card-description`, `-card-actions`, `-card-body`, `-card-footer` y `data-variant`, `data-padding` | `UICard`: `ui.base`, `ui.header`, `ui.title`, `ui.description`, `ui.actions`, `ui.body`, `ui.footer`; las props `variant`, `color` y `padding`.           |
| `.meeko-ui-link-card`, `-link-card-title`, `-link-card-description`                                                                                  | `UILinkCard`: `ui.base`, `ui.title`, `ui.description`.                                                                                                    |
| `.meeko-ui-table-scroll`, `.meeko-ui-table`, `-table-empty` y `data-layout`, `data-density`, `data-numeric`                                          | `UITable`: `ui.base` (el contenedor), `class` o `ui.table`, `ui.empty`, `ui.headerCell`, `ui.cell`, `ui.footerCell`, `ui.bodyRow`.                        |
| `--table-border`, `--table-background`, `--table-hover`                                                                                              | Una regla tuya sobre `ui.table`, `ui.cell` o `ui.bodyRow`.                                                                                                |
| `.meeko-ui-stat`, `-stat-value`, `-stat-detail`                                                                                                      | `UIStat`: `ui.base`, `ui.label`, `ui.value`, `ui.detail`.                                                                                                 |
| `.meeko-ui-description-list` y `data-columns`                                                                                                        | `UIDescriptionList`: `ui.base`, `ui.item`, `ui.label`, `ui.value`, `ui.code`, `ui.detail`; la prop `columns`.                                             |
| `.meeko-ui-modal`, `-modal-heading`, `-modal-body`, `-modal-footer`, `-modal-close` y `data-size`                                                    | `UIModal`: `ui.base`, `ui.heading`, `ui.title`, `ui.description`, `ui.body`, `ui.footer`, `ui.close`; la prop `size`.                                     |
| `.meeko-ui-drawer`, `-drawer-trigger`, `-drawer-panel`, `-drawer-heading`, `-drawer-body`, `-drawer-footer`, `-drawer-close` y `data-side`           | `UIDrawer`: `ui.base`, `ui.trigger`, `ui.panel`, `ui.heading`, `ui.title`, `ui.body`, `ui.footer`, `ui.close`.                                            |
| `.meeko-ui-alert`, `-alert-icon`, `-alert-content`, `-alert-title`, `-alert-description`, `-feedback-actions`, `-dismiss` y `data-tone`              | `UIAlert`: `ui.base`, `ui.icon`, `ui.content`, `ui.title`, `ui.description`, `ui.actions`, `ui.dismiss`; las props `variant` y `color`.                   |
| `.meeko-ui-toast`, `-toast-content`, `-toast-message`                                                                                                | `UIToast` o `useToast().add()`: `ui.base`, `ui.content`, `ui.message`, `ui.actions`, `ui.dismiss`.                                                        |
| `.meeko-ui-empty`, `-empty-title`, `-empty-description`                                                                                              | `UIEmpty`: `ui.base`, `ui.title`, `ui.description`, `ui.actions`.                                                                                         |
| `.meeko-ui-skeleton`; `.meeko-ui-disclosure`, `-disclosure-body`                                                                                     | `UISkeleton`: `ui.base`, `ui.line`. `UIDisclosure`: `ui.base`, `ui.summary`, `ui.body`.                                                                   |
| `.meeko-ui-tabs`, `-tabs-list`, `-tabs-tab`, `-tabs-panel`, `-tabs-indicator`                                                                        | `UITabs`: `ui.base`, `ui.list`, `ui.tab`, `ui.panel`, `ui.indicator`.                                                                                     |
| `.meeko-ui-page`, `-page-body`, `-page-sidebar`, `-page-main`, `-page-aside`, `-page-bar`, `-page-notices`, `-skip-link`                             | `UIPage`: `ui.base`, `ui.body`, `ui.sidebar`, `ui.main`, `ui.aside`, `ui.bar`, `ui.notices`, `ui.skip`.                                                   |
| `.meeko-ui-page-header`, `-page-header-row`, `-page-header-text`, `-page-header-actions`                                                             | `UIPageHeader`: `ui.base`, `ui.row`, `ui.text`, `ui.title`, `ui.description`, `ui.actions`.                                                               |
| `.meeko-ui-container` y `data-size`, `data-gutter`                                                                                                   | `class` de `UIContainer`; las props `size` y `gutter`.                                                                                                    |
| `.meeko-ui-header`, `-header-bar`, `-header-nav`, `-header-actions`, `-header-toggle`, `-header-menu` y `data-sticky`                                | `UIHeader`: `ui.base`, `ui.bar`, `ui.nav`, `ui.link`, `ui.actions`, `ui.toggle`, `ui.menu`; la prop `sticky`.                                             |
| `.meeko-ui-footer`, `-footer-inner`, `-footer-about`, `-footer-groups`, `-footer-title`, `-footer-actions`, `-footer-legal`                          | `UIFooter`: `ui.base`, `ui.inner`, `ui.about`, `ui.groups`, `ui.title`, `ui.list`, `ui.link`, `ui.actions`, `ui.legal`.                                   |
| `.meeko-ui-nav-tree`, `-nav-group`, `-nav-group-title`, `-nav-link`, `-nav-label`, `-nav-chevron`, `-nav-empty`                                      | `UINavigationTree`: `ui.base`, `ui.group`, `ui.title`, `ui.link`, `ui.label`, `ui.chevron`, `ui.empty`.                                                   |
| `.meeko-ui-nav-tabs`, `-nav-tabs-indicator` y su `data-variant`                                                                                      | `UINavigationTabs`: `ui.base`, `ui.link`, `ui.indicator`; la prop `variant`.                                                                              |
| `.meeko-ui-breadcrumb`; `.meeko-ui-pagination`, `-pagination-count`; `.meeko-ui-page-nav`, `-page-nav-link`                                          | `UIBreadcrumb`: `ui.base`, `ui.list`, `ui.item`, `ui.link`. `UIPagination`: `ui.base`, `ui.count`, `ui.action`. `UIPageNavigation`: `ui.base`, `ui.link`. |
| `.meeko-ui-toc`, `-toc-title`, `-toc-collapsible` y `data-nested`, `data-tracking`                                                                   | `UITableOfContents`: `ui.base`, `ui.title`, `ui.list`, `ui.link`, `ui.collapsible`.                                                                       |
| `.meeko-ui-locale-switcher`; `.meeko-ui-locale-suggestion`, `-locale-suggestion-actions`                                                             | `UILocaleSwitcher`: `ui.base`, `ui.link`. `UILocaleSuggestion`: `ui.base`, `ui.message`, `ui.actions`.                                                    |
| `.meeko-ui-command`, `-command-trigger`, `-command-field`, `-command-icon`, `-command-close`, `-command-status`, `-command-list`, `-command-row`     | `UICommandPalette`: `ui.base` (el diálogo), `ui.trigger`, `ui.field`, `ui.icon`, `ui.input`, `ui.close`, `ui.status`, `ui.list`, `ui.row`.                |
| `.meeko-ui-command-excerpt`; `[data-active]` en una fila de la paleta                                                                                | Un `<small>` en tu snippet `item`; `[aria-selected='true']`.                                                                                              |
| `.meeko-ui-tooltip`, `-tooltip-trigger` y `data-placement`, `data-match-width`                                                                       | `class` y `triggerClass` de `UITooltip` o `UIPopover`; las props `placement` y `matchWidth`.                                                              |
| `data-clearable` de `UISelect` y `UICombobox`                                                                                                        | `UISelect` o `UICombobox`: `class` (la raíz), `ui.trigger`, `ui.clear` y el resto de sus slots.                                                           |

Los atributos que lee JavaScript siguen ahí y puedes seguir usándolos en un selector: `data-meeko-*` (`data-meeko-popover`, `data-meeko-select-trigger`…), el `data-open` del contenido de un popover, los estados de `UIModal` y `UIToast` y todos los atributos ARIA (`aria-current`, `aria-selected`, `aria-expanded`, `aria-invalid`…).

`MeekoSelect`, `MeekoPopover` y `MeekoThemeToggle`, obsoletos en el núcleo, ya no reciben aspecto de la hoja de UI: cámbialos por `UISelect` o `UICombobox`, `UIPopover` y `UIThemeToggle` ([Migración a 1.8](migration-1.8.md)).

`UICodeBlock`, `UIDiff`, los iconos y el marco de `UIMarkdownEditor` también dejan sus clases (`.meeko-ui-code-block` y las `.meeko-ui-code-*`, `.meeko-ui-diff*`, `.meeko-ui-icon` y las `ui-markdown-editor-*` del marco) y sus `data-*` de estilo: personalízalos con `class` y `ui`. Siguen siendo API pública la clase `meeko-ui-prose`, que viste Markdown en cualquier elemento, y la utilidad `meeko-ui-sr-only`, que no dependen de las clases de Tailwind; también `data-kind` en cada línea de `UIDiff` y la clase `ui-markdown-editor`, de la que cuelga el tema de Crepe.

## Color contextual

Un botón primario no tiene un color fijo: tiene el que pide la superficie donde está. Sobre la página es violeta; sobre una card `solid` es del color del texto de esa card; sobre una `soft`, de su propia escala. Cada superficie declara un conjunto de variables CSS con sus colores y lo que hay dentro las hereda, así que anidar no necesita una regla por cada combinación. La [guía interactiva](https://ui.meekojs.com/colors) las prueba y mide el contraste de cada muestra en tu navegador; [`DESIGN.md`](../packages/ui/DESIGN.md#color) es el contrato.

### Los cuatro niveles

Cada nivel consume el anterior y sólo el tercero cambia de una superficie a otra:

1. **Fuentes:** el fondo y el texto de la página (`--ui-color-surface-1` y `-12`) y el paso 9 de cada color semántico (`--ui-color-primary-9`, `secondary`, `info`, `success`, `warning`, `danger`; además `cyan` y `orange`, para el código y el editor), una vez por tema (`palette.css`), y los tonos de Radix opcionales (`@meekojs/ui/hues`).
2. **Semánticos:** `--ui-color-<color>-<1..12>`, `--ui-color-<color>-contrast(-hover)`, `--ui-color-bg`, `--ui-color-text`… El navegador los deriva de las fuentes (los pasos 1-8, 10, 11 y 12 y el contraste) y es lo que sobrescribe `ui.tokens`. Los componentes no los leen salvo para declarar un contexto.
3. **Contextuales:** los declara la página y cada superficie y los heredan sus descendientes. Son los que lees en tus reglas.
4. **De componente:** el _tono_ local de un control (`tone-*`) y las familias `--ui-<componente>-*`.

### Tokens contextuales

Los declaran `:root`, cualquier `[data-theme]` y cada superficie. Tailwind los expone con `@theme inline`, así que una utilidad lee el valor de la superficie más cercana y no el de la página.

| Token                                                   | Utilidad de Tailwind                                                      | Para                                              | Mínimo      |
| ------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------- | ----------- |
| `--ui-surface`                                          | `bg-ui-surface`                                                           | Fondo de la superficie actual                     | -           |
| `--ui-foreground`                                       | `text-ui-foreground`                                                      | Texto                                             | 4,5:1       |
| `--ui-foreground-muted`                                 | `text-ui-muted`                                                           | Texto secundario                                  | 4,5:1       |
| `--ui-foreground-subtle`                                | `text-ui-subtle`                                                          | Iconos y decoración                               | 3:1         |
| `--ui-placeholder`                                      | `placeholder:text-ui-placeholder`                                         | Placeholder, sobre `--ui-control`                 | 4,5:1       |
| `--ui-border`                                           | `border-ui-border`                                                        | Separadores y bordes decorativos                  | -           |
| `--ui-border-strong`                                    | `border-ui-border-strong`                                                 | Borde de un control de formulario                 | 3:1         |
| `--ui-control`, `-hover`, `-active`                     | `bg-ui-control`, `bg-ui-control-hover`, `bg-ui-control-active`            | Fondo de campos y controles neutros               | -           |
| `--ui-hover`, `--ui-active`, `--ui-selected`            | `bg-ui-hover`, `bg-ui-active`, `bg-ui-selected`                           | Fondo de filas, opciones e items neutros          | -           |
| `--ui-focus`                                            | `outline-ui-focus`, `ring-ui-focus/25`, `border-ui-focus`                 | Línea, halo y borde del foco                      | 3:1         |
| `--ui-accent-1` … `-12`, `--ui-accent-contrast(-hover)` | `bg-ui-accent` (9), `-hover` (10), `text-ui-accent-text` (11)             | La escala del acento: lo que pinta `color="auto"` | la de Radix |
| `--ui-accent-3`, `-4`, `-7`                             | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`, `border-ui-accent-border` | Fondo, hover y borde suaves del acento            | -           |
| `--ui-accent-contrast`                                  | `text-ui-accent-foreground`                                               | Texto sobre `bg-ui-accent`                        | 4,5:1       |
| `--ui-autofill`                                         | `bg-ui-autofill`                                                          | Tinte de un campo autorrellenado                  | -           |
| `--ui-invalid`                                          | `border-ui-invalid`                                                       | Borde de un control inválido (`danger`)           | 3:1         |

Una página sin superficies de color se ve exactamente como antes: en el contexto neutro, estos tokens valen los semánticos (`--ui-foreground` es `--ui-color-text`, `--ui-accent-9` es `--ui-color-primary-9`…) y `ui.tokens` sigue llegando a ella. No hay `--ui-inverse`: una caja invertida pinta su fondo con `--ui-foreground` y su texto con `--ui-surface`. Deshabilitado sigue siendo una opacidad (`--ui-opacity-disabled`), no un color.

Una propiedad personalizada que usa `var()` se resuelve en el elemento que la declara y sus descendientes heredan el valor ya calculado. Por eso cada superficie vuelve a declarar el conjunto completo, y por eso no debes derivar un color del contexto en `:root` de tu hoja: escríbelo en el punto de uso (`color-mix(in oklab, var(--ui-foreground) 10%, transparent)`) o declara la variable también en cada superficie.

### Tonos

Un _tono_ es una clase CSS que declara en el elemento la escala con la que pintan sus variantes: `--ui-tone-1` … `--ui-tone-12`, `--ui-tone-contrast` y `--ui-tone-contrast-hover`. Tailwind los expone como `bg-tone-9`, `text-tone-contrast`, `border-tone-7`…

| Clase                                                                                                        | Escala                                                        |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `tone-primary`, `tone-secondary`, `tone-neutral`, `tone-success`, `tone-info`, `tone-warning`, `tone-danger` | El color y su escala derivada de su paso 9, con el contexto   |
| `tone-auto`                                                                                                  | El acento de la superficie más cercana (`--ui-accent-<n>`)    |
| `tone-<nombre>`                                                                                              | Los 31 tonos de Radix, con `@meekojs/ui/hues`                 |
| `tone-custom`                                                                                                | Una escala sintetizada desde `--ui-tone-source`, un color CSS |

Un tono es **una sola fuente** (su paso 9) más el fondo y el texto de su contexto: el navegador deriva el resto con las mismas mezclas que la paleta (véase [Color de marca](#color-de-marca)). Por eso reacciona a la superficie donde está (véase [Colores explícitos sobre superficies de color](#colores-explícitos-sobre-superficies-de-color)).

Las props `color` y `variant` ya lo hacen por ti: `color` añade `tone-<color>` y `variant`, las clases de su tratamiento (`bg-tone-9 text-tone-contrast not-disabled:hover:bg-tone-10` en `solid`). Ninguna receta genera ya una combinación color × variante.

### Superficies y la prop `surface`

Una superficie pinta `background-color: var(--ui-surface)` y `color: var(--ui-foreground)` y vuelve a declarar todos los tokens contextuales para su contenido. Las familias derivan del tono que declara el mismo elemento (`ui-surface-*`) o, separadas en pintura y contexto, el elemento que las contiene (`ui-paint-*` y `ui-context-*`, más abajo):

| Clase                                                                 | Fondo                                             | Primer plano                                            |
| --------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| `ui-surface-solid` (`ui-context-solid`)                               | `tone-9`                                          | `tone-contrast`; el resto, mezclas de él sobre `tone-9` |
| `ui-surface-soft`, `ui-surface-subtle` (`ui-context-soft`, `-subtle`) | `tone-3`, `tone-2`                                | `tone-12` y `tone-11`; bordes `tone-6`                  |
| `ui-surface-neutral`, `ui-surface-raised`                             | `--ui-color-surface`, `--ui-color-surface-raised` | El contexto neutro; el acento es `primary`              |
| `ui-surface`                                                          | `--ui-surface-source`                             | Un sólido de cualquier color                            |

`UICard` y `UILinkCard` (según su `variant`), `UIAlert`, `UIToast`, `UIModal`, `UIDrawer`, `UICommandPalette`, `UIPopover` (y por tanto `UITooltip`, `UIMenu` y las listas de `UISelect` y `UICombobox`), `UILocaleSuggestion`, `UIHeader`, la barra del sidebar de `UIPage`, `UITable` y `UIEmpty` son superficies. Las variantes transparentes (`outline`, `ghost`, `plain`, `link` y `glass`) no crean una: consumen la de su alrededor.

Los componentes que pintan una superficie aceptan `surface`, un color CSS cualquiera. Se convierte en una superficie sólida de ese color, y el texto, los bordes y `color="auto"` de su contenido salen de él:

```html
<UICard surface="#7c3aed" title="Plan Pro">
	<UIButton color="auto">Elegir</UIButton>
</UICard>
```

Con `surface`, `color` y `variant` no pintan el fondo: `UICard`, `UILinkCard`, `UIAlert` y `UIToast` se pintan como su variante `solid` con el tono `tone-custom` de ese color. En un contenedor propio, usa la clase y la variable:

```html
<section
	class="ui-surface p-6"
	style="--ui-surface-source: #0f766e"
>
	<UIButton color="auto">Guardar</UIButton>
</section>
```

Para una superficie de un color de la paleta, declara su tono y su familia: `class="tone-warning ui-surface-solid"` (o `-soft`, `-subtle`). Con `tone-custom` y `--ui-tone-source` tienes la escala de un color propio sin la superficie.

**Pintura y contexto.** `UICard`, `UILinkCard`, `UIAlert` y `UIToast` son a la vez un tono (`color`) y una superficie, y con `color="auto"` su tono es el acento de su padre (`--ui-tone-9: var(--ui-accent-9)`). Un elemento no puede leer ese acento y declarar el de su contenido a partir de él (`--ui-accent-9: var(--ui-tone-contrast)`): las dos variables formarían un ciclo y la caja no pintaría nada. Por eso su raíz sólo se pinta con su tono (`ui-paint-solid`, `-soft` o `-subtle`, que no declaran ningún token, así que su borde y su anillo de foco son los de la superficie de alrededor) y sus elementos interiores (la cabecera, el cuerpo y el pie de una card; el contenido, el icono y el botón de cierre de un aviso) declaran el contexto con `ui-context-solid`, `-soft` o `-subtle`, las mismas declaraciones que `ui-surface-*`, a partir del `--ui-tone-*` que heredan. En un componente propio con `color`, haz lo mismo:

```html
<article bind:class="['tone-' + props.color, 'ui-paint-soft']">
	<div class="ui-context-soft p-4"><render snippet="snippets.default" /></div>
</article>
```

Los demás componentes con superficie no tienen `color` y siguen usando `ui-surface-*` en su raíz.

### `color="auto"`

`color="auto"` es el acento de la superficie actual, y lo aceptan todos los componentes que ya tienen `color` (`UIButton`, `UIIconButton`, `UICopyButton`, `UICard`, `UILinkCard`, `UIAlert`, `UIToast`, `UIBadge`, `UIAvatar`, `UIInput` y `UISparkline`). Su valor por defecto no cambia.

- En la página, en una superficie neutra o en un popover equivale a `primary`.
- Sobre una superficie sólida se invierte: el botón es del color de contraste de la superficie y su texto, del color de su fondo.
- Sobre una superficie suave usa la escala de esa superficie.

Se resuelve en el propio control (`tone-auto` lee el `--ui-accent-*` que hereda), así que cambiar el tema o mover el botón a otra superficie cambia su color sin remontar nada.

En una card, un enlace en card, un aviso o una notificación, `auto` pinta la caja con el acento de su padre y la convierte en una superficie de ese color: en la página, una card `primary`; dentro de una card `solid` primaria, una card invertida (blanca, con el texto del color de la de fuera oscurecido un cuarto para que sus campos y rellenos lo lean); dentro de una `soft`, la escala de esa card. Se puede anidar: una card `auto` dentro de otra invierte otra vez.

### Escribir un componente con contexto

Un _consumidor_ no declara colores: lee el contexto. Un _productor_ es una superficie: declara el suyo. La mayoría de los componentes son consumidores.

```html
<!-- app/components/Plan.meeko: un consumidor, funciona en cualquier superficie -->
<script lang="ts">
	const props = defineProps<{ name: string; price: string }>()
</script>

<template>
	<article class="rounded-lg border border-ui-border p-4">
		<h3 class="text-ui-foreground">{props.name}</h3>
		<p class="text-ui-muted">{props.price}</p>
		<button
			type="button"
			class="tone-auto rounded-md bg-tone-9 px-3 py-1.5 text-tone-contrast not-disabled:hover:bg-tone-10 focus-visible:outline-2 focus-visible:outline-ui-focus focus-visible:ring-4 focus-visible:ring-ui-focus/25"
		>
			Elegir
		</button>
	</article>
</template>
```

Sobre la página el botón es violeta con texto blanco; dentro de `<UICard variant="solid" color="danger">` es del color del texto de la card y su texto, rojo. No hay una sola clase por tema ni por superficie. Una recopilación de reglas:

- Texto: `text-ui-foreground`, `text-ui-muted` (4,5:1) y `text-ui-subtle` (3:1, sólo iconos y decoración).
- Un acento: `tone-auto` con `bg-tone-9 text-tone-contrast`, o `bg-ui-accent text-ui-accent-foreground` si no necesitas más pasos.
- Campos y controles neutros: `bg-ui-control`, `border-ui-border-strong`, `placeholder:text-ui-placeholder`.
- Filas y opciones: `hover:bg-ui-hover`, `bg-ui-active`, `bg-ui-selected`.
- Foco: la línea `focus-visible:outline-2 focus-visible:outline-ui-focus` (3:1) y el halo `focus-visible:ring-ui-focus/25` (la mezcla se calcula en el elemento); en un campo, además, `border-ui-focus`. En CSS, `outline: var(--ui-focus-ring)` y `box-shadow: var(--ui-focus-halo)`.
- Un control inválido: `aria-[invalid=true]:border-ui-invalid`.
- Un color con significado propio que no es acento ni superficie (el `danger` de un item de menú, el delta de un `UIStat`, el error de un campo): `tone-danger` y `text-tone-11`, `border-tone-7` o `bg-tone-3`, no `text-danger-11`. El tono se calcula con el fondo y el texto de su contexto (véase [Colores explícitos sobre superficies de color](#colores-explícitos-sobre-superficies-de-color)), así que sobre una card sólida toma el texto de esa card y llega a su contraste; `text-danger-11` es el paso de la página y no reacciona a la superficie. Acompáñalo de algo que no sea el color (un signo, una flecha, una palabra).

Un _productor_ es una clase de superficie con su tono, y si pinta un fondo opaco sobre el que pueden ir otros componentes, acepta `surface`:

```html
<!-- app/components/Notice.meeko -->
<script lang="ts">
	const props = defineProps<{ color?: 'info' | 'warning' | 'danger'; surface?: string }>({ color: 'info' })
	const snippets = defineSnippets<{ default: [] }>()
</script>

<template>
	<aside
		bind:class="props.surface ? 'ui-surface' : ['ui-surface-soft', 'tone-' + props.color]"
		bind:style="props.surface ? '--ui-surface-source: ' + props.surface : undefined"
	>
		<render snippet="snippets.default" />
	</aside>
</template>
```

Los componentes de UI mezclan sus clases con Tailwind Merge: un `tone-*` sustituye a otro, una familia `ui-surface-*`, `ui-paint-*` o `ui-context-*` a otra de la misma clase, y `ui-surface` y un tono, una familia o una pintura se sustituyen entre sí (gana la última), así que una `class` tuya con otro tono sustituye al de la receta.

### Colores explícitos sobre superficies de color

Un color explícito (`color="danger"` o `tone-danger` en un botón `outline`, un `UIStat` en verde o en rojo, el error de un `UIField`) se calcula con el fondo y el texto del contexto donde está: `tone-<color>` mezcla su fuente (el paso 9) con la superficie y deja el texto a una luminosidad fija, y la superficie declara sus propios fondo y texto. No hay nada precalculado.

- **En la página y en las superficies neutras** el tono es su escala de siempre.
- **Dentro de una superficie de color** (sólida, suave o sutil) el tono toma de esa superficie el texto, los rellenos y los bordes (`--ui-tone-on-*`): pierde el matiz (un error rojo dentro de una card morada es del color del texto de la card) pero conserva su contraste. Sólo su sólido (el paso 9) conserva el matiz, y en una superficie sólida se mezcla hacia el texto para que el borde se distinga del de la superficie.
- **Sobre su propia superficie** (una card `soft` `warning`) el tono se pinta con la paleta de la página: la card es del color que le diste y lo que hay dentro reacciona a ella.
- **`--ui-invalid`**, el borde de un control inválido, es `danger` en la página y, en una superficie de color, `danger` mezclado hacia el texto: un rojo más claro o más oscuro que se distingue de la superficie.
- **Los tonos de Radix** (`@meekojs/ui/hues`) conservan sus pasos fijos en cualquier superficie; no reaccionan a ella.

### Color de marca

Cada tema declara un color por rol (`palette.css`): el fondo y el texto de la página y el paso 9 de cada color semántico. El resto es del navegador, con `color-mix()` y color relativo:

- **Pasos 1-8 (rellenos y bordes):** la fuente mezclada en OKLCH con el fondo, con una parte distinta por paso y por tema y el croma realzado (`--ui-tint-chroma`) para que un tinte pálido conserve su color.
- **Paso 10 (el hover del sólido):** se aleja del texto del sólido, de modo que el texto no cambia al pasar el puntero (`-contrast-hover` es igual a `-contrast`).
- **Pasos 11 y 12 (texto):** la fuente a una luminosidad OKLCH fija por tema (`--ui-text-l-11`, `--ui-text-l-12`), que lleva el texto a 4,5:1 sobre los pasos claros de cualquier tono.
- **`-contrast`:** `contrast-color()`, blanco o negro.
- **Neutral:** mezcla el texto de la página en su fondo.

Cambiar una fuente cambia toda su escala. Por eso `ui.tokens` ya no genera nada al cargar la configuración: un color de marca (hex, `oklch()`, un `var(...)` o cualquier color CSS) es el paso 9 y toda la escala lo sigue en el navegador, en los dos temas:

```ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: { tokens: { primary: '#2563eb' } },
})
```

- `primary`, `secondary`, `success`, `info`, `warning` y `danger` sustituyen la fuente (`--ui-color-<color>-9`), igual en los dos temas; si necesitas un valor por tema, redefine `--ui-color-<color>-9` en `:root, [data-theme='light']` y en `:root[data-theme='dark'], [data-theme='dark']`.
- `primaryHover`, `onPrimary`, `accentSoft` y `accentText` sustituyen el paso derivado (10, el contraste, 3 y 11) y se escriben tal cual en todos los temas.
- Un `var(...)` sigue los temas de tu aplicación: la escala se deriva del valor que tenga en cada momento.
- Un color literal mal escrito o translúcido sigue siendo un error al cargar el módulo (`ui: tokens.primary: the color must be opaque: #2563eb80`).
- No hay escala `pink`: `secondary` tiene su propia fuente.

### Capas flotantes y portales

`::backdrop` y los nodos de la capa superior (`popover`, `<dialog>`) siguen siendo descendientes del DOM donde se escriben, así que heredan el contexto de ese sitio: un `UIPopover` dentro de una card `solid` abre con los colores de esa card. Hay dos excepciones, porque se pintan dentro de `UIApp` y no donde se llaman: `UIToast` (`useToast()`) y los modales programáticos (`useModal().confirm()`). Toman el contexto de la raíz de la aplicación, no el de la card desde donde se abren; si necesitas otro, pásales `color` o `surface`.

### Temas anidados

`data-theme="light"` y `data-theme="dark"` valen en cualquier elemento, no sólo en `<html>`: las paletas, los tokens semánticos y el contexto de la página se vuelven a declarar dentro, y `color-scheme` cambia con ellos. Una isla oscura dentro de una aplicación clara es un contenedor con el atributo y una superficie que pinte:

```html
<section
	data-theme="dark"
	class="bg-ui-surface text-ui-foreground p-6"
>
	<UIButton color="auto">Guardar</UIButton>
</section>
```

`[data-theme]` redeclara todo, así que una regla tuya que redefina un token para un tema debe escribirse `:root, [data-theme]` (y `:root[data-theme='dark'], [data-theme='dark']` para el oscuro): un `[data-theme]` interior vuelve a resolver los tokens de UI.

### Requisitos del navegador

La paleta y los tonos usan `contrast-color()`, color relativo (`oklch(from …)`) y `color-mix()`. `contrast-color()` está en Chrome 147, Firefox 146 y Safari 26 (Baseline desde abril de 2026). No hay alternativa para un navegador sin ellos: ya no existe la aproximación con `pow()` ni `--ui-surface-foreground`. Firefox no soporta `if()`, así que ninguna regla de UI lo usa.

### Accesibilidad: qué se garantiza y qué no

- **Garantizado:** `--ui-foreground`, `--ui-foreground-muted` y `--ui-placeholder` cumplen 4,5:1 sobre su superficie, y `--ui-foreground-subtle`, `--ui-border-strong` y `--ui-focus`, 3:1. El texto de un color (pasos 11 y 12) sale de la fuente a una luminosidad OKLCH fija por tema y llega a 4,5:1 sobre los fondos claros de la escala, y `-contrast` es `contrast-color()`, el blanco o el negro con más contraste.
- **Medido en un navegador real:** `tests/color-context.e2e.mjs` pinta cada familia de superficie (la página, `ui-surface-raised`, `ui-surface-neutral`, `solid`, `soft` y `subtle` de los colores semánticos y colores propios, del blanco al casi negro), superficies anidadas y hermanas y `color="auto"` en `UICard`, `UILinkCard`, `UIAlert` y `UIToast`, y mide en Chromium, Firefox y WebKit, en claro y en oscuro, el contraste efectivo después de mezclas y transparencias. La guía [`/colors`](https://ui.meekojs.com/colors) muestra el de cada muestra.
- **Cómo se consigue en una superficie sólida:** un sólido y su color de contraste son un par de 4,6:1 en el peor caso, así que su texto secundario es el mismo texto (no hay sitio para un paso más suave) y los iconos y bordes mezclan el contraste al 75 %. Los campos, las filas y los rellenos suaves del acento se apartan del texto cuando el par es justo y se acercan a él sólo en un sólido casi negro o casi blanco. El sólido de `color="auto"` escribe con el sólido un cuarto hacia el lado contrario a él (dos quintos bajo el puntero).
- **Colores explícitos:** dentro de una superficie de color, un color explícito toma el texto, los rellenos y los bordes de esa superficie (véase [Colores explícitos sobre superficies de color](#colores-explícitos-sobre-superficies-de-color)): pierde el matiz pero tiene el contraste de la superficie, y sólo su sólido lo conserva.
- **Compromisos aceptados:** la fuente `warning` en claro es un ámbar vivo (`#ffc53d`) con texto negro: sus tintes son amarillos, pero su sólido y un control marcado quedan a unos 1,6:1 sobre fondos claros (WCAG pide 3:1 a un control); un dorado oscuro cumplía, pero daba tintes beige. En oscuro, la fuente se mezcla a una luminosidad fija, así que los rellenos de todos los colores tienen la misma luminosidad, y el texto lleva sólo el croma que cabe en sRGB: ahí todo llega a su contraste.
- **El segmento elegido** de `UISegmentedControl` y `UIRadioGroup layout="segmented"` tiene un marco interior de `--ui-border-strong` (4,07:1 sobre la pista en el peor caso) además de su relleno y su peso, que no llegaban a 1,1:1 de la pista; es el único cambio de color de una página sin superficies de color. Con `forced-colors` lo sustituye un `outline`.
- **El foco** es una línea sólida de `--ui-focus` de 2px, medida a 3:1 sobre la superficie de alrededor en cada contexto y motor (4,54:1 en el peor caso), con un halo del mismo color al 25 % fuera de ella; en un campo el borde pasa además a `--ui-focus`. Una card, un enlace o un aviso `auto` no declaran contexto en su raíz, así que su propio anillo es el de la superficie en la que están.
- **Un control inválido** tiene el borde `--ui-invalid`: rojo en la página y en las superficies neutras, y sobre una de color `danger` mezclado hacia el texto de la superficie, un rojo más claro o más oscuro que se distingue de ella. `aria-invalid` y el mensaje lo dicen además del color.
- **Fuera de la garantía:** un fondo con transparencia, una imagen o un degradado detrás del contenido no establecen un contexto (el texto no sabe qué hay debajo), ni una utilidad de color de tu app (`bg-red-500`) dentro de una superficie. Ponles una superficie opaca debajo del texto. Un color explícito sobre una superficie de color pierde su tono (vuelve al texto de la superficie) salvo en su sólido. Los tonos de `@meekojs/ui/hues` no reaccionan a la superficie y sobre superficies `soft` no están medidos.
- **Preferencias:** con `prefers-contrast: more`, `--ui-border` pasa a `--ui-border-strong`. Con `forced-colors: active`, los bordes de los campos y botones `outline`, el `outline` del foco y el del segmento elegido siguen existiendo (el halo, una sombra, desaparece), y las casillas vuelven a las nativas del sistema.
- **Deshabilitado** es una opacidad (`--ui-opacity-disabled`): WCAG exime a los controles deshabilitados.

### Migración desde las utilidades y recetas anteriores

La migración es un cambio que rompe: hay una sola implementación. Las props de los componentes y sus valores por defecto no cambian, y una página sin superficies de color se ve igual.

| Antes                                                                                | Después                                                                                                                          |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `text-text`                                                                          | `text-ui-foreground`                                                                                                             |
| `text-text-soft`                                                                     | `text-ui-muted` (texto), `text-ui-subtle` (iconos y decoración), `placeholder:text-ui-placeholder`                               |
| `border-border`                                                                      | `border-ui-border`                                                                                                               |
| `border-border-strong`, `border-control-border`                                      | `border-ui-border-strong`                                                                                                        |
| `bg-control`, `bg-control-hover`, `bg-control-active` en campos y controles          | `bg-ui-control`, `bg-ui-control-hover`, `bg-ui-control-active`                                                                   |
| `hover:bg-control-hover` en filas, opciones e items                                  | `hover:bg-ui-hover`; activo o seleccionado, `bg-ui-active` o `bg-ui-selected`                                                    |
| `bg-surface`, `bg-surface-raised`, `bg-bg` en un componente que pinta una superficie | Una clase de superficie (`ui-surface-neutral`, `ui-surface-raised`…) con `bg-ui-surface text-ui-foreground`                      |
| `bg-primary`, `bg-primary-9`, `text-primary-contrast` como acento                    | `bg-ui-accent`, `text-ui-accent-foreground`                                                                                      |
| `text-primary-text`, `text-primary-11` como acento                                   | `text-ui-accent-text`                                                                                                            |
| `bg-primary-soft`, `bg-primary-3`, `bg-primary-soft-hover`                           | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`                                                                                   |
| `border-primary-border`, `border-primary-7`                                          | `border-ui-accent-border`                                                                                                        |
| `outline-ring`, `outline-(color:--ui-focus-ring-color)`, `border-ring`               | `outline-ui-focus` con el halo `ring-ui-focus/25`, `border-ui-focus`                                                             |
| `var(--ui-color-text)`, `var(--ui-color-border)`… en una regla de componente         | `var(--ui-foreground)`, `var(--ui-border)`…                                                                                      |
| `--ui-focus-ring`, `--ui-option-active-ring` en `:root`; `--ui-focus-ring-color`     | Son del contexto: se declaran en cada superficie y siguen su `--ui-focus`; `--ui-focus-ring-color` se elimina (usa `--ui-focus`) |
| `--ui-color-autofill` en los campos                                                  | `--ui-autofill` (`--ui-accent-2`); `--ui-color-autofill` se elimina                                                              |
| `bg-primary-9` con `color`/`variant` como compuestas color × variante                | `tone-primary bg-tone-9`: el color añade su clase de tono y la variante, sus clases                                              |
| `colorCompoundVariants`, `hueCompoundVariants`, `AppearanceCompound`                 | Se eliminan; `appearance()` ya no devuelve `compoundVariants`                                                                    |
| `hues` de `@meekojs/ui/theme/hues` con sus compuestas                                | `{ names }`; los tonos son las clases `tone-<nombre>` de `@meekojs/ui/hues`                                                      |
| `pressedSolid`, `pressedSoft` y `softBorders` como matrices                          | Una entrada por variante con `tone-*`                                                                                            |

Las utilidades antiguas siguen existiendo en `theme.css` para tu aplicación hasta que todos los componentes migren, y se retirarán después. Los valores concretos de cada cambio, en el [`CHANGELOG`](../packages/ui/CHANGELOG.md).

## Modales

El módulo instala un gestor independiente por aplicación (y por petición SSR). Monta un único `UIApp`, preferiblemente en `app/app.meeko`, para mantener el host durante las navegaciones. También puede ir en cada layout raíz: al navegar de uno a otro, el `UIApp` nuevo releva al anterior y los modales abiertos pasan a él, pero el contenido de los layouts se vuelve a crear. Dos `UIApp` a la vez son un error en SSR o anidados, y un `console.error` en el navegador:

```html
<template>
	<UIApp><MeekoOutlet /></UIApp>
</template>
```

Los componentes que se abren por nombre deben empezar por `Modal`, por ejemplo `app/components/Modal/UserCreate.meeko` se registra como `ModalUserCreate`.

```ts
const modal = useModal()

async function createUser() {
	const user = await modal.open<User>('ModalUserCreate', { organizationId: 1 })
	if (user !== undefined) users.value = [...users.value, user]
}
```

Dentro del componente modal, utiliza `UIModal` y el contexto de su instancia:

```html
<script lang="ts">
	const props = defineProps<{ organizationId: number }>()
	const modal = useModalInstance<boolean>()
</script>

<template>
	<UIModal
		title="Crear usuario"
		description="Confirma la creación en esta organización."
	>
		<p>Organización {props.organizationId}</p>
		<snippet name="footer">
			<UIButton
				variant="surface"
				color="neutral"
				on:click="() => modal.dismiss()"
			>
				Cancelar
			</UIButton>
			<UIButton on:click="() => modal.close(true)">Confirmar</UIButton>
		</snippet>
	</UIModal>
</template>
```

Este último ejemplo devuelve `boolean`; quien lo abre debe usar `open<boolean>`. Los nombres y props se infieren del registro generado. El resultado `R` es un contrato declarado por el consumidor, no se infiere del componente: debe coincidir con `useModalInstance<R>()`.

`open<R>()` devuelve `Promise<R | undefined>`. Cancelar, Escape, clic en el fondo o desmontar el host resuelven con `undefined`; los errores de carga rechazan la promesa. `undefined` queda reservado para cancelación. `useModal()` expone `instances` como señal de un mapa de sólo lectura, `dismiss(id)` y `dismissAll()`. Las cargas concurrentes conservan el orden de apertura; una carga cancelada no monta contenido al terminar. Los resolvers son privados.

Al apilar modales, sólo el superior pinta el fondo oscuro: la intensidad no se acumula al abrir más instancias. Al cerrar el superior, el anterior recupera el fondo; el foco, Escape y el bloqueo de interacción siguen siendo nativos. Este comportamiento también funciona al combinar modales declarativos y programáticos.

La apertura dura 220 ms y el cierre 160 ms, con opacidad, desplazamiento y escala. Los diálogos de atrás conservan su DOM y estado, se reducen ligeramente y no reciben interacción; al volver al frente recuperan tamaño y foco. El componente se desmonta y `open()` se resuelve al terminar la salida. El gestor mantiene el primer resultado si se repite el cierre. Desmontar el host o disponer el proveedor cancela inmediatamente los pendientes. Los modales declarativos pueden reabrirse durante la salida sin desmontarse. Con movimiento reducido no se ejecutan estas animaciones. El ejemplo de `/modals` abre una pila `lg → md → sm` para observar cada capa.

Sólo `useModal` y `useModalInstance` se autoimportan en componentes y código de aplicación. Para imports explícitos utiliza `@meekojs/ui/runtime`, que no carga las herramientas de configuración del módulo. Los tipos públicos `ModalContext`, `ModalInstanceContext` y `ModalDismissReason` requieren `import type` explícito; no se añaden a los globals. Llama a los composables durante el setup, antes de cualquier `await`. Abrir modales durante SSR o sin un `UIApp` montado produce un rechazo explícito.

`UIModal` también funciona sin el gestor con `model="opened"`, siendo `opened` una señal booleana. Admite:

| Prop                               | Comportamiento                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `title`                            | Obligatoria; proporciona el nombre accesible del diálogo.                                                |
| `description`                      | Descripción accesible opcional.                                                                          |
| `size`                             | `sm`, `md` (predeterminado) o `lg`.                                                                      |
| `closeOnEscape`, `closeOnBackdrop` | Permiten cancelar por teclado o fondo; ambos `true` por defecto.                                         |
| `closeButton`, `closeLabel`        | Botón de cierre visible por defecto, con `modal.close` de [los textos](#textos-e-idiomas) como etiqueta. |
| `class`                            | Clases adicionales del diálogo.                                                                          |

El snippet `default` es opcional desde 1.10.0 (sin él no hay cuerpo, y el título y la descripción quedan sobre el pie) y `footer` también. El evento `dismiss` recibe `escape`, `backdrop`, `button` o `native`; cambiar el modelo a `false` cierra sin emitir ese evento. Si desactivas las vías de cancelación, proporciona una acción explícita de cierre. La base usa `<dialog>` y `showModal()`, con nombre accesible, foco y capa modal nativos. `components/internal/ModalInstance.meeko` es infraestructura del host y sólo se importa explícitamente: no forma parte del registro ni genera nombres globales de componente o props.

### Confirmación

`useModal().confirm(options)` pide una decisión con un `UIModal` del paquete, sin registrar ningún componente `Modal…`, y devuelve `Promise<boolean>`:

```ts
const modal = useModal()

async function remove() {
	const confirmed = await modal.confirm({
		title: '¿Eliminar el proyecto?',
		description: 'Se borran sus archivos y no se puede deshacer.',
		confirmLabel: 'Eliminar',
		color: 'danger',
	})
	if (confirmed) await deleteProject()
}
```

| Opción         | Comportamiento                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`        | Obligatoria. Título y nombre accesible del diálogo.                                                                                         |
| `description`  | Explica la decisión; se asocia con `aria-describedby`.                                                                                      |
| `confirmLabel` | Texto del botón que acepta; por defecto, `modal.confirm` de [los textos](#textos-e-idiomas) («Confirmar»).                                  |
| `cancelLabel`  | Texto del botón que rechaza; por defecto, `modal.cancel` («Cancelar»).                                                                      |
| `color`        | Color del botón que acepta, uno de `UIButton` (`primary` por defecto). Con `danger`, el foco empieza en el que rechaza. Sustituye a `tone`. |
| `size`         | `sm` (por defecto), `md` o `lg`.                                                                                                            |
| `surface`      | Un color CSS (`#7c3aed`, `var(--marca)`): el diálogo es un sólido de ese color, como `<UIModal surface>`. Ver más abajo.                    |

Resuelve `true` sólo con el botón que acepta. Cancelar, Escape, el clic en el fondo, el botón de cierre y el relevo o desmontaje del host resuelven `false`; nunca `undefined`. Cada llamada decide una vez: un segundo clic durante la salida no cambia el resultado. El foco inicial es nativo (`autofocus` del `<dialog>`): el botón que acepta o, con `danger`, el que rechaza. Comparte el gestor con `open()`: se apila con los demás modales en orden de apertura, espera a un modal anterior que aún carga, y sigue el relevo del host entre layouts y durante la HMR. En SSR o sin un `UIApp` montado, la promesa se rechaza como la de `open()`. El tipo `UIConfirmOptions` se exporta desde `@meekojs/ui/runtime`.

El diálogo lo pinta `UIApp`, no el sitio donde llamas a `confirm()`, así que no sabe en qué superficie estabas: hereda el contexto de la aplicación (la página). Para llevar otro, pasa `surface` (`modal.confirm({ title: '¿Activar el plan?', surface: '#7c3aed' })`): el diálogo se pinta como un sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de él. Con `color: 'auto'`, el botón que acepta toma el acento de esa superficie.

`provideModal`, el gestor, los resolvers y los tipos auxiliares pertenecen a la implementación interna y no tienen una entrada pública de paquete. El plugin estático `app/plugins/modal.ts` los importa directamente. Los tipos auxiliares que describen retornos públicos siguen distribuyéndose en las declaraciones TypeScript, sin convertirse en exports nombrados de `runtime` ni autoimports.

## Tablas

`UITable` genera la cabecera, las filas y el pie a partir de `columns` y `rows`. El tipo de fila se infiere desde las props; `TableColumn<T>` comprueba las claves y el tipo del valor que recibe cada formateador. Sus tipos se importan explícitamente desde `@meekojs/ui/runtime`.

```html
<script lang="ts">
	import type { TableColumn } from '@meekojs/ui/runtime'

	interface User {
		id: number
		name: string
		age: number
	}

	const users = signal<User[]>([{ id: 1, name: 'Ana', age: 28 }])
	const columns = [
		{ key: 'name', label: 'Nombre', footer: 'Total' },
		{
			key: 'age',
			label: 'Edad',
			format: (value) => value.toFixed(0), // value: number
			footer: (rows) => rows.length + ' usuarios',
		},
	] satisfies TableColumn<User>[]
</script>

<template>
	<UITable
		caption="Usuarios"
		bind:columns="columns"
		bind:rows="users.value"
		rowKey="id"
		layout="grid"
		gridColumns="minmax(180px, 2fr) 120px"
	/>
</template>
```

| Prop          | Comportamiento                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rows`        | Array de filas, acepta arrays de sólo lectura. Obligatorio.                                                                                               |
| `columns`     | Array de `TableColumn<T>`, obligatorio. Cada columna define `key`, `label`, y opcionalmente `format(value, row)` y `footer`.                              |
| `rowKey`      | Propiedad de la fila cuyo valor sea `string` o `number`, o función `(row) => string \| number`. Obligatoria y única por fila para preservar su identidad. |
| `layout`      | `native` por defecto; `grid` usa CSS subgrid y conserva el modo nativo si no está disponible.                                                             |
| `gridColumns` | Definición CSS de columnas para grid; por defecto genera una columna `minmax(var(--ui-table-column-min), 1fr)` por cada entrada de `columns`.             |
| `caption`     | Título visible y nombre de la región desplazable, opcional.                                                                                               |
| `hideHeader`  | Oculta la cabecera; `false` por defecto.                                                                                                                  |
| `emptyText`   | Mensaje cuando `rows` está vacío; por defecto, `table.empty` de [los textos](#textos-e-idiomas).                                                          |
| `class`       | Clases adicionales sobre `<table>`.                                                                                                                       |

`format` devuelve texto, número, booleano o un valor vacío (`null`/`undefined`). Sin formateador, los valores se convierten a texto y los vacíos se muestran como una cadena vacía. El contenido se escapa como cualquier interpolación Meeko. Para objetos o fechas, proporciona un formateador. `footer` admite los mismos valores o una función que recibe todas las filas; el pie aparece cuando alguna columna lo define.

Los snippets son opcionales y personalizan el **contenido** de cada celda; la tabla conserva las etiquetas y sus roles accesibles:

| Snippet          | Parámetros                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `cell-<clave>`   | `row: T`, `value: T[clave]`: el valor con el tipo exacto de esa columna. Desde Meeko `1.8`. |
| `header-<clave>` | `column: TableColumn<T>`: la cabecera de esa columna. Desde Meeko `1.8`.                    |
| `header`         | `column: TableColumn<T>`                                                                    |
| `cell`           | `row: T`, `column: TableColumn<T>`, `value: T[keyof T]`, `index: number`                    |
| `footer`         | `column: TableColumn<T>`, `rows: readonly T[]`; fuerza la aparición del pie.                |
| `empty`          | Sin parámetros; reemplaza `emptyText`.                                                      |
| `caption`        | Sin parámetros; reemplaza `caption` y da también el nombre de la región desplazable.        |

Cada clave de la fila tiene sus propios snippets, `cell-<clave>` y `header-<clave>`. Una clave que la fila no tiene (`name="cell-email"` con filas sin `email`) es un error de tipos, igual que unos `params` de más. En cada celda gana `cell-<clave>`, después `cell` y por último el `format` de la columna; en la cabecera, `header-<clave>`, después `header` y por último `label`.

```html
<UITable
	bind:columns="columns"
	bind:rows="projects.value"
	rowKey="id"
>
	<!-- value es string: el tipo de Project['status']. -->
	<snippet
		name="cell-status"
		params="row, value"
	>
		<UIBadge bind:color="value === 'Publicado' ? 'success' : 'neutral'">{value}</UIBadge>
	</snippet>
	<snippet
		name="header-name"
		params="column"
	>
		<abbr title="Nombre del proyecto">{column.label}</abbr>
	</snippet>
</UITable>
```

El snippet genérico `cell` sigue sirviendo para todas las columnas a la vez:

```html
<UITable
	bind:columns="columns"
	bind:rows="users.value"
	rowKey="id"
>
	<snippet
		name="cell"
		params="row, column, value"
	>
		<strong if:when="column.key === 'name'">{row.name}</strong>
		<span if:when="column.key !== 'name'">{String(value)}</span>
	</snippet>
</UITable>
```

El snippet `cell` sustituye el formateador y recibe el valor original. Su valor es la unión de los tipos de campo de la fila; para un valor con el tipo de su columna usa `cell-<clave>`, `row.age` o el `format` de esa columna. Los snippets por columna requieren `@meekojs/meeko` `1.8` o posterior. No escribas `<tr>` ni `<td>` en estos snippets.

El contenedor admite foco y desplazamiento horizontal con teclado. `class` llega a la `<table>`; las demás partes se personalizan con la prop `ui`: `base` (el contenedor que desplaza), `table`, `caption`, `section`, `row`, `bodyRow`, `headerCell`, `cell`, `footerCell` y `empty` (véase [Clases por slot](#clases-por-slot)). Define las columnas con `gridColumns`. La guía `/tables` muestra ambos layouts, formateadores, pies calculados, celdas personalizadas y estado vacío.

## Cards

`UICard` compone cabecera, cuerpo y pie con el aspecto de la receta `cardTheme` de `@meekojs/ui/theme`. El cuerpo es el snippet `default`, obligatorio; `header` y `footer` son opcionales.

```html
<UICard
	title="Datos del proyecto"
	description="Información compartida con tu equipo."
	variant="soft"
	color="primary"
>
	<p>Contenido de la card.</p>
	<snippet name="footer">
		<UIButton on:click="save">Guardar</UIButton>
	</snippet>
</UICard>
```

| Prop                  | Comportamiento                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| `variant`             | `surface` por defecto, `outline`, `soft`, `subtle`, `solid`, `glass` o `plain`.                         |
| `color`               | `neutral` por defecto, `primary`, `secondary`, `success`, `info`, `warning` o `danger`.                 |
| `radius`              | De `none` a `full`; `lg` por defecto.                                                                   |
| `elevation`           | Sombra, de `none` a `2xl`; sin ella, ninguna.                                                           |
| `padding` / `density` | `none`, `sm`, `md` (por defecto) o `lg`; `density` (`compact`, `normal`, `comfortable`) lo da si falta. |
| `title`               | Título opcional, renderizado como `<h2>` y nombre accesible de la sección.                              |
| `description`         | Texto opcional bajo el título.                                                                          |
| `headingId`           | `id` del título, que recibe `tabindex="-1"` para llevarle el foco por código.                           |
| `actionsWrap`         | Dónde van las acciones: `inline` por defecto, `below` o `auto`.                                         |
| `class`               | Clases adicionales sobre la sección, fusionadas con Tailwind Merge: ganan a la utilidad de la receta.   |

Los demás atributos, como `id` o `aria-label`, llegan a la `<section>`. El snippet `actions` va junto al título, y una `UITable` sola en el cuerpo llega hasta el borde de la card, que le sirve de marco.

`actionsWrap` decide dónde van esas acciones. Con `inline`, el valor por defecto, ocupan una columna junto al título y la descripción; con `below` van siempre debajo, en una fila propia; con `auto` van al lado mientras quepan y bajan bajo el título cuando la cabecera de la card mide menos de `24rem`, el tamaño de contenedor `card-narrow` del tema. `auto` mira el ancho de la card con una container query sobre su cabecera, no el de la ventana, así que una card estrecha en una pantalla ancha también las baja. Es CSS puro: el HTML del servidor ya tiene su forma final y no hay saltos al hidratar. El orden del DOM no cambia (título, descripción y acciones), y con él el del foco y el de lectura. Con `auto`, la cabecera no aporta ancho intrínseco a la card, que toma su ancho del contenedor o del cuerpo. `ui.defaults.card.actionsWrap` fija el valor de toda la aplicación, y la prop de la instancia gana sobre él.

```html
<UICard
	title="Pedidos"
	description="Los últimos 30 días."
	actionsWrap="auto"
>
	<snippet name="actions">
		<UIButton variant="surface" color="neutral">Exportar</UIButton>
		<UIButton>Nuevo pedido</UIButton>
	</snippet>
	<p>Contenido de la card.</p>
</UICard>
```

- **Aspecto.** `variant` es el tratamiento y `color`, el color semántico; cada pareja pinta la `<section>` con los pasos de su escala, del catálogo compartido, como en `UIButton`, pero sin los estados del puntero: una card no es un control. `surface` es una superficie con borde; `outline`, sólo el borde; `soft` y `subtle`, un fondo tenue sin borde visible; `solid`, el color lleno y su texto de contraste; `glass`, el gris alfa (`bg-gray-a3`, `border-gray-a6`) con desenfoque del fondo, y `plain` no pinta fondo, borde ni color. Todas tienen el mismo borde, transparente donde no se ve, así que no cambian de tamaño. Una card `neutral` lee los tokens semánticos (`--ui-color-surface`, `--ui-color-border`, `--ui-color-text`, `--ui-color-text-soft` y, en `soft`, `--ui-color-control-hover`), así que sigue a `ui.tokens`. `radius` va de `none` a `full` (`lg` por defecto) y `elevation` añade una sombra del tema (`shadow-md` lee `--ui-shadow-md`). `class` se fusiona con Tailwind Merge: `class="rounded-none shadow-xl"` gana a la receta. `--card-padding` permite ajustar el espacio interno mediante una clase. `ui.defaults.card` admite `variant`, `color`, `radius`, `elevation`, `padding`, `density` y `actionsWrap`.
- **Desde la API anterior.** Sin `variant` ni `color` la card se ve como antes. Los valores retirados son errores de tipos y de `ui.defaults`:

| Antes                                                     | Ahora                                                                                                                      |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `variant="outline"` (el aspecto por defecto)              | Sin `variant` (`surface`). `outline` es ahora sólo el borde, sin fondo.                                                    |
| `variant="soft"`                                          | `variant="soft"`, igual.                                                                                                   |
| `variant="solid"`                                         | `variant="solid" color="primary"`; sin `color` es `neutral`.                                                               |
| `variant="elevated"`                                      | `elevation="md"`; el fondo es `--ui-color-surface` en lugar de `--ui-color-surface-raised`.                                |
| `bind:appearance="{ variant, color, radius, elevation }"` | Las mismas claves como props: `variant="glass" color="primary" radius="xl"`.                                               |
| `cardAppearance`, `CardAppearance` de `@meekojs/ui/theme` | `cardTheme` y `CardThemeProps`.                                                                                            |
| —                                                         | Tipos nuevos `UICardVariant`, `UICardColor`, `UICardRadius`, `UICardElevation` y `UICardPadding` en `@meekojs/ui/runtime`. |
| `--ui-card-shadow`                                        | `elevation` o una clase `shadow-*`.                                                                                        |
| `ui.defaults.card.variant: 'elevated'`                    | `ui.defaults.card.elevation: 'md'`.                                                                                        |

El snippet `header` sustituye por completo `title` y `description`; proporciona un encabezado con el nivel adecuado para tu página si lo usas. El pie aparece sólo al suministrar `footer`. Sin título, descripción ni snippet de cabecera, no se genera el `<header>`. El contenedor conserva su semántica de sección y no añade comportamiento de botón: utiliza enlaces y botones en su contenido para las acciones. La guía `/cards` muestra las variantes y la composición.

## Editor de Markdown

`<UIMarkdownEditor>` edita Markdown con [Crepe](https://milkdown.dev) y un modo código. Va en su propio módulo, `@meekojs/ui/editor`, porque Crepe pesa 347 KB de JS en gzip: el registro de componentes de Meeko genera un `import()` por cada componente, y dentro del módulo principal sería un chunk de cualquier web.

```sh
pnpm add @milkdown/crepe @milkdown/kit @codemirror/language @codemirror/view @codemirror/lang-javascript @codemirror/lang-html @codemirror/lang-css @codemirror/lang-json @lezer/highlight
```

```ts
// meeko.config.ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/ui/editor'],
})
```

```html
<UIMarkdownEditor
	label="Contenido"
	model="markdown"
	model:mode="mode"
/>
```

Son dependencias opcionales de `@meekojs/ui`: una aplicación sin el módulo no las instala. El JavaScript de Crepe se carga con `import()` en el navegador, al montar el componente, y nunca entra en el bundle del servidor. Hasta entonces, el HTML del servidor pinta un marcador con la altura definitiva.

| Prop          | Tipo      | Para qué                                                        |
| ------------- | --------- | --------------------------------------------------------------- |
| `label`       | `string`  | Etiqueta visible y nombre accesible. Obligatoria.               |
| `id`          | `string`  | `id` del área de texto del modo código.                         |
| `readonly`    | `boolean` | Se puede leer y seleccionar, pero no cambiar.                   |
| `disabled`    | `boolean` | Como `readonly`, y además se ve deshabilitado.                  |
| `describedBy` | `string`  | `id` del texto que lo describe.                                 |
| `placeholder` | `string`  | Texto del documento vacío, si no se quiere el de `ui.messages`. |
| `class`       | `string`  | Clase de la raíz.                                               |

- **Modelos:** `model` es el texto y `model:mode`, `'visual'` o `'code'`. Si el padre escribe otro texto, el editor vuelve a empezar con él.
- **Snippet:** `tools` va en la barra, entre la etiqueta y el conmutador.
- **Altura:** `--ui-markdown-editor-height`. El contenido se desplaza dentro.
- **Textos:** `ui.messages.<idioma>.markdownEditor`, también los de los menús de Crepe.

### Guardado por bloques

Crepe serializa un documento en su propio formato, así que guardar su salida reescribiría tablas y líneas en blanco que nadie tocó. Por eso el modelo sólo cambia con una edición real, y entonces conserva los bytes del original fuera de los bloques editados:

- Sin editar, `model` sigue siendo el texto recibido, byte a byte. Escribir y deshacer, o pulsar Intro sin escribir, también.
- Un bloque editado sale de Crepe. Una lista es un solo bloque: cambiar una palabra en una lista larga la reescribe entera.
- Los saltos CRLF pasan a LF sólo si se edita el documento.
- El frontmatter nunca llega a Crepe: se conserva tal cual.
- El evento espera a una pausa al escribir, y se adelanta al salir del editor, antes de que un clic en «guardar» lea el modelo.
- Si un documento no casa bloque a bloque con su serialización, se abre en modo código con un aviso. Ningún documento de `docs/` lo necesita.

Los bloques de código conservan su `meta` (` ```ts bad `), también al copiarlos. Las imágenes pegadas se ignoran: sin destino, se guardarían como una dirección `blob:` de la pestaña. No hay LaTeX ni bloque de imagen.

`splitMarkdownSource` y `createMarkdownSplicer` se exportan de `@meekojs/ui/editor`, sin Crepe, para quien los necesite aparte.

## Desarrollo

Desde la raíz del monorepo:

```sh
pnpm build
pnpm -F @meekojs/ui run check
pnpm dev:ui
```

Las fuentes de la aplicación del módulo se organizan así:

```text
src/
  app/
    components/
      App/
        Index.meeko
        internal/
          ModalInstance.meeko
      Modal/
        Index.meeko
        theme.ts
        types.ts
    composables/
      useModal.ts
    plugins/
      modal.ts
    utils/
      modal-dialog.ts
    styles/
      main.css
      tokens.css
  index.ts
  module.ts
  runtime.ts
```

El build de UI genera ESM, declaraciones TypeScript y los componentes con sus declaraciones adyacentes en `dist/app/components`. El módulo registra el plugin estático `dist/app/plugins/modal.js` y enlaza su alias privado `virtual:meeko-ui-components` con el registro de componentes que genera Meeko para el consumidor; UI no escribe un plugin en `.meeko/generated`. UI no publica una hoja precompilada: exporta su entrada CSS, `src/app/styles/main.css`, que la aplicación compila con su Tailwind 4 al importarla tras `@import 'tailwindcss'`. Sus `@source` toman las clases de los componentes, las variantes y las recetas, de `src/` en el workspace y de `dist/` en el paquete publicado. El módulo registra `@tailwindcss/vite`, que se aparta si la aplicación ya registra otro, y en desarrollo cada edición recompila la hoja por HMR. Los consumidores no necesitan generar archivos dentro de `node_modules`.

Más información en la [guía de UI](ui.md) y en la [web pública de Meeko UI](https://ui.meekojs.com), con instalación, personalización, API y ejemplos interactivos. En el monorepo se inicia mediante `pnpm dev:ui`.

## UIPopover

Un contenido en la capa superior del navegador (la API `popover`), anclado a su disparador con _CSS anchor positioning_:

```html
<script lang="ts">
	const open = signal(false)
</script>
<template>
	<UIPopover
		placement="bottom-start"
		bind:offset="8"
		model="open"
		role="menu"
		on:toggle="(event) => console.log(event.open)"
	>
		<snippet name="trigger">Opciones ▾</snippet>
		<button
			role="menuitem"
			on:click="rename"
		>
			Renombrar
		</button>
		<button
			role="menuitem"
			on:click="duplicate"
		>
			Duplicar
		</button>
		<button
			role="menuitem"
			on:click="remove"
		>
			Eliminar
		</button>
	</UIPopover>
</template>
```

Meeko pinta un `<button>` con `popovertarget`, `aria-expanded`, `aria-controls` y `aria-haspopup` (según `role`), cuyo contenido es el snippet `trigger`, y el contenido suelto dentro de un elemento con `popover` y `data-meeko-popover`. El botón tiene aspecto de control y los elementos con `role="menuitem"`, de opción de menú: `triggerClass`, `class` o cualquier regla de tu CSS los sustituyen. Con `popovertarget`, el botón abre y cierra el contenido incluso antes de hidratar.

| Prop                    | Por defecto      | Qué hace                                                                                                                                |
| ----------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                  | `"auto"`         | `"auto"` se cierra al pulsar fuera y con `Esc`; `"manual"` sólo desde el disparador, `Esc` o el modelo; `"hint"` es un tooltip (abajo). |
| `placement`             | `"bottom-start"` | `top`, `bottom`, `left` o `right`, con `-start` o `-end` para alinearlo con un borde del disparador.                                    |
| `offset`                | `0`              | Separación en píxeles con el disparador.                                                                                                |
| `role`                  | —                | `"menu"`, `"dialog"` o `"tooltip"` (por defecto con `mode="hint"`): el patrón ARIA del contenido.                                       |
| `label`                 | —                | `aria-label` del contenido; sin ella, un menú o un diálogo se nombran con el disparador (`aria-labelledby`).                            |
| `class`, `triggerClass` | —                | Clases del contenido y del botón.                                                                                                       |
| `triggerId`             | `useId`          | `id` del disparador; con un disparador propio, el `id` que lleva.                                                                       |
| `matchWidth`            | `false`          | El contenido mide al menos lo que el disparador (`anchor-size(width)`).                                                                 |
| `delay`, `closeDelay`   | `300`, `150`     | Con `mode="hint"`, milisegundos antes de abrir y de cerrar con el puntero.                                                              |

`model` (el modelo por defecto) es la señal de apertura: asignarla abre o cierra el contenido, y el usuario la cambia al abrirlo o cerrarlo. `on:toggle` emite `{ open }` (tipo `PopoverToggleEvent`) con cada cambio. Una `ref:` recibe `show()`, `hide()` y `toggle()`.

**Teclado y foco.**

- `Esc` cierra y devuelve el foco al disparador. Pulsar fuera cierra un `mode="auto"` sin mover el foco.
- Con `role="menu"`, el contenido sigue el patrón de menú: `Intro`, `Espacio` o `↓` en el disparador abren el menú con el foco en el primer `menuitem` (`↑`, en el último); las flechas lo mueven (dando la vuelta), `Inicio` y `Fin` van a los extremos y las primeras letras buscan un elemento. Los elementos con `disabled` o `aria-disabled="true"` se saltan. Elegir un `role="menuitem"` cierra el menú y devuelve el foco; un `menuitemcheckbox` o `menuitemradio` lo deja abierto. `Tab` cierra el menú. Marque los elementos con `role="menuitem"`: Meeko no cambia el rol de su contenido.
- Con `role="dialog"`, el foco entra en el primer control (o en el elemento con `autofocus`) al abrirse.

**Tooltip.** `mode="hint"` usa `popover="hint"`: se abre al pasar el puntero (tras `delay`) o al enfocar el disparador, se queda abierto mientras el puntero está sobre él o sobre el contenido, se cierra con `Esc` o al perder el foco y nunca toma el foco. El disparador lleva `aria-describedby` con el contenido, que es `role="tooltip"`. En táctil no es fiable: según el navegador, aparece al tocar, sólo mientras se mantiene pulsado o no aparece, así que no pongas en él nada imprescindible.

Un `<button>` activo o un enlace con `href` llevan además `interestfor`: donde el navegador tiene Interest Invokers (Chromium 142 o posterior; Firefox y Safari aún no, en noviembre de 2026), es él quien abre y cierra el tooltip, sin temporizadores de JavaScript y también antes de hidratar. En cualquier otro caso lo hace `<UIPopover>`. `delay`, `closeDelay`, el modelo, `Esc`, el toque y `aria-describedby` funcionan igual en los dos caminos, con dos diferencias en el nativo: al perder el foco se cierra tras `closeDelay`, no al instante, y un clic antes de `delay` no adelanta la apertura.

```html
<UIPopover mode="hint">
	<snippet name="trigger">?</snippet>
	El código está en el reverso de la tarjeta.
</UIPopover>
```

**Posición.** El contenido usa `position-anchor: auto`, `position-area` y `position-try-fallbacks: flip-block, flip-inline`, así que se coloca al otro lado si no cabe, sin JavaScript. Esas reglas son utilidades Tailwind de la capa `utilities`, así que cualquier regla sin capa de tu CSS gana. Un navegador sin anchor positioning lo abre sin anclar. El contenido abierto lleva `data-open`.

**Disparador propio.** El snippet `anchor` sustituye el botón: recibe en `trigger` (tipo `PopoverTrigger`) los atributos que el disparador debe llevar, con el nombre de cada atributo como clave, así que basta con [`bind="trigger"`](api.md). `<UIPopover>` encuentra el elemento por su `id` al montarse y le añade el teclado y el anclaje:

```html
<UIPopover role="menu">
	<snippet
		name="anchor"
		params="trigger"
	>
		<button
			type="button"
			class="avatar"
			bind="trigger"
		>
			<img
				src="/me.png"
				alt="Mi cuenta"
			/>
		</button>
	</snippet>
	<a
		role="menuitem"
		href="/perfil"
	>
		Perfil
	</a>
</UIPopover>
```

Con un componente propio, `<AppButton bind="trigger">` le pasa esas claves como props: el componente debe declararlas (por ejemplo, `defineProps<Partial<PopoverTrigger> & { variant?: "ghost" }>()`) y ponerlas en su `<button>`, que es el elemento que lleva el `id`.

Con `mode="hint"`, un disparador sin `interestfor`, como un `<span>` o un componente que no lo reenvía, sigue funcionando con el JavaScript de `<UIPopover>`. Un `<a>` de SVG no sirve como disparador de un tooltip: `showPopover` no lo admite como origen, y no se abre.

Un disparador que no es un `<button>` (sin `popovertarget`) abre el contenido con el modelo: `on:click="() => open.value = !open.value"`.

Las props de `UIPopover`, con sus tipos, sus valores por defecto, sus snippets y sus eventos, están en [Props de UIPopover](#props-de-uipopover), en la referencia generada al final de esta guía. Sus tipos públicos se exportan desde `@meekojs/ui/runtime`.

## UIMenu

`<UIMenu>` es un menú de acciones con el patrón _Menu Button_ del APG, sobre `<UIPopover role="menu">`: el disparador lleva `aria-haspopup="menu"`, `aria-expanded` y `popovertarget`, así que abre la lista sin JavaScript, y la lista (`role="menu"`) se ancla con CSS en la capa superior. Las flechas recorren los ítems y saltan los desactivados, `Inicio` y `Fin` van a los extremos, una letra salta al ítem que empieza por ella, `Esc` cierra, `Tab` sale y el foco vuelve al disparador al cerrar o al elegir.

```html
<UIMenu
	triggerLabel="Acciones"
	bind:items="[
		{ label: 'Renombrar', shortcut: 'F2', onSelect: rename },
		{ label: 'Ajustes', to: '/settings' },
		{ separator: true },
		{ label: 'Eliminar', color: 'danger', onSelect: remove },
	]"
	on:select="(item) => log(item.label)"
/>
```

**Un panel que no es un menú.** Las notificaciones, la cuenta de usuario o unos filtros contienen controles, enlaces o texto, no una lista de acciones: no van en `UIMenu`, cuyo `role="menu"` obliga a que cada elemento sea un `menuitem` y quita la navegación con `Tab`. Usa `<UIPopover role="dialog" label="Notificaciones">` con el disparador que quieras (por ejemplo un `UIIconButton` en el snippet `anchor`): el foco entra en el panel, `Tab` recorre sus controles y `Esc` lo cierra y devuelve el foco.

Cada entrada de `items` (`UIMenuEntry`) es una acción (`UIMenuAction`: un `<button role="menuitem">` con `onSelect`), un enlace (`UIMenuLink`: un `<a role="menuitem">` con `href`, o con `to`, `params` y `search` tipados, que navega con `<MeekoLink>`) o un separador (`{ separator: true }`, con `role="separator"`). Un ítem admite además `value`, `color` (`neutral` por defecto o `danger`, que sustituye a `tone: 'danger'`), `disabled` (sigue visible, con `aria-disabled`, y no se puede elegir), `icon` (trazo SVG de 16 por 16) y `shortcut` (un recordatorio tras el texto; el atajo lo implementa la aplicación). El evento `select` recibe el ítem elegido, después de su `onSelect`.

Sin `triggerLabel` ni snippet `trigger`, el disparador es un botón de sólo icono con tres puntos, para el menú de una fila, nombrado con `menu.trigger` de los mensajes («Más acciones», «More actions») salvo que se pase `ariaLabel`. Los snippets son `trigger` (contenido del botón), `anchor` (un disparador propio, como en `UIPopover`), `item` (interior de cada ítem de `items`) y `default` (ítems propios con `role="menuitem"` tras los de `items`). La lista sólo pinta contenido de frase, así que el componente es válido dentro de un `<p>`.

| Prop           | Tipo                     | Descripción                                                                                           |
| -------------- | ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `items`        | `readonly UIMenuEntry[]` | Ítems y separadores, en orden.                                                                        |
| `triggerLabel` | `string`                 | Texto del disparador, seguido de un chevron.                                                          |
| `ariaLabel`    | `string`                 | Nombre accesible del disparador; en el de sólo icono, «Más acciones» por defecto.                     |
| `label`        | `string`                 | `aria-label` de la lista. Sin ella, el menú se nombra con su disparador.                              |
| `variant`      | `UIButtonVariant`        | Tratamiento del disparador, el de `UIButton`: `"surface"` por defecto, `"ghost"` en el de sólo icono. |
| `color`        | `UIButtonColor`          | Color del disparador; `"neutral"` por defecto.                                                        |
| `size`         | `UIButtonSize`           | Tamaño del disparador; `"md"` por defecto.                                                            |
| `disabled`     | `boolean`                | Desactiva el disparador.                                                                              |
| `placement`    | `PopoverPlacement`       | Dónde se abre; `"bottom-start"` por defecto.                                                          |
| `offset`       | `number`                 | Separación en píxeles con el disparador; `4` por defecto.                                             |
| `triggerId`    | `string`                 | `id` del disparador; por defecto, uno de `useId`.                                                     |
| `class`        | `string`                 | Clases de la lista; equivale a `ui.base`.                                                             |
| `ui`           | objeto                   | Clases por slot: `base`, `trigger`, `chevron`, `item`, `icon`, `label`, `shortcut` y `separator`.     |

El modelo por defecto (`model="open"`) es la apertura. `ui.defaults.menu` acepta `class` y `ui`. Los tipos `UIMenuProps`, `UIMenuEntry`, `UIMenuItem`, `UIMenuAction`, `UIMenuLink`, `UIMenuSeparator` y `MenuSnippets` se exportan desde `@meekojs/ui/runtime`.

## UISelect

Un botón que abre una lista propia (`role="listbox"`) sobre `<UIPopover>`, con el patrón de combobox de sólo selección: se ve y se maneja igual en todos los navegadores, con los tokens de UI, y un `<input type="hidden">` envía su valor con el `<form>`. Comparte la lista, el teclado y el marcado `data-meeko-select-*` con [`UICombobox`](#uicombobox), que añade la búsqueda, el filtro en un servidor y la selección múltiple; `multiple`, `searchable`, `filter` y `max` en `UISelect` son un error de tipos que lo indica.

```html
<UISelect
	id="owner"
	name="owner"
	by="id"
	labelBy="name"
	groupBy="team"
	placeholder="Asigna una persona"
	clearable
	model="owner"
	bind:options="members"
>
	<snippet
		name="option"
		params="member, state"
	>
		{member.name}
		<small if:when="state.disabled">No disponible</small>
	</snippet>
	<snippet
		name="value"
		params="member"
	>
		{member.name} · {member.team}
	</snippet>
	<snippet
		name="group"
		params="team"
	>
		Equipo de {team}
	</snippet>
</UISelect>
```

Acepta `options`, `by`, `labelBy`, `disabledBy`, `groupBy`, `placeholder`, `name`, `required`, `disabled`, `clearable`, `clearLabel`, `field`, `id`, `label`, `describedBy`, `invalid`, `class`, `listClass`, `placement`, `offset` y `ui`; emite `change`. Los snippets son `option` (`[option, state]`, con `selected` y `disabled`), `value` (`[option]`, cómo se ve el valor en el disparador) y `group` (`[name]`, el encabezado de un grupo), y pintan lo mismo en todos los navegadores. El modelo es la opción entera o `null` (`SelectModel<T>`).

- **Disparador.** Un `<button role="combobox">` con `aria-haspopup="listbox"`, `aria-expanded`, `aria-controls` y `aria-activedescendant`, con el aspecto de un campo y una flecha que gira mientras la lista está abierta. Muestra el snippet `value`, o la etiqueta de la opción elegida, o el `placeholder`. Un `<label for>` lo nombra por su `id`; un clic en esa etiqueta activa el botón y abre la lista.
- **Lista.** Un `role="listbox"` de `role="option"` con `aria-selected` y `aria-disabled`, agrupadas en `role="group"` con `groupBy`. La opción elegida va en negrita y lleva una marca al final. Se abre donde diga `placement` (`bottom-start` por defecto, y al otro lado si no cabe), separada `offset` píxeles (4 por defecto), mide al menos lo que el disparador y entra con una animación que respeta `prefers-reduced-motion`.
- **Teclado.** El de [`UICombobox`](#uicombobox) sin búsqueda, con el foco siempre en el disparador. `↓`, `↑`, `Intro` o `Espacio` abren la lista sobre la opción elegida (o la primera); `Inicio` y `Fin` abren en un extremo, y una letra abre y busca. Con la lista abierta, las flechas, `Inicio`, `Fin`, `RePág` y `AvPág` mueven la opción activa, sin dar la vuelta y saltando las deshabilitadas; escribir salta a la opción que empieza por ese texto, sin distinguir acentos; `Intro` o `Espacio` eligen y cierran; `Esc` y `Tab` cierran sin elegir. Elegir con el ratón devuelve el foco al disparador.
- **Opciones al abrir.** Una lista cerrada no tiene opciones en el DOM ni en el HTML del servidor: se crean la primera vez que se abre y se conservan al cerrarla. El disparador abre su popover con `popovertarget` antes de que llegue el JavaScript, y una lista abierta así sigue abierta al hidratar, ya con sus opciones; mientras no las tiene no pinta su caja. Sin JavaScript no se puede elegir, pero el formulario envía el valor con el que se sirvió la página. Las pruebas que busquen un `role="option"` deben abrir antes la lista.
- **Sin elegir y valores ajenos.** Sin valor se muestra el `placeholder`. Un valor que ya no está en `options` sigue en el modelo, en el disparador y en el formulario. El valor inicial `""` de un campo cuenta como «sin valor», salvo que una opción sea `""`.
- **Formulario.** Con `name` (o `field`), un `<input type="hidden">` envía la clave de `by` de la opción, el propio primitivo o su etiqueta, y un texto vacío sin elegir; con `disabled` no envía nada. Con `required`, un formulario sin valor no se envía: el disparador recibe el foco y `aria-invalid="true"` hasta que se elige una opción, sin el aviso del navegador. Un `reset` del formulario devuelve el select al valor con el que se montó y emite `change`.
- **Aspecto.** El disparador toma el aspecto de campo de `inputControlTheme`, y el resto es la receta `selectTheme` de `@meekojs/ui/theme`. `ui` añade clases a cada parte: `base` (la raíz), `trigger`, `value`, `placeholder`, `chevron` (la flecha), `list` (el `role="listbox"`), `group`, `groupLabel`, `option`, `indicator` (la marca de la opción elegida) y `clear`. `listClass` va en la caja flotante de la lista, el contenido del `<UIPopover>`. Las opciones llevan `data-active`, `data-selected` y `data-disabled`, y la raíz (`data-meeko-select`), `data-disabled`.

## UICombobox

Lo que [`UISelect`](#uiselect) no cubre: buscar, filtrar en un servidor y elegir varias opciones. Es la misma lista sobre `<UIPopover>`, con un campo de búsqueda como disparador: úsalo si necesitas `searchable`, `filter`, `multiple` o `max`. `model` es el valor y su tipo sale de `options`:

```html
<script lang="ts">
	interface User {
		id: number
		name: string
		team: string
	}
	const colors = ['Rojo', 'Verde', 'Azul']
	const color = signal<string | null>(null)
	const users = signal<User[]>([])
	const user = signal<User | null>(null)
	const tags = signal<string[]>([])
</script>
<template>
	<label for="color">Color</label>
	<UICombobox
		id="color"
		model="color"
		bind:options="colors"
		placeholder="Elige un color"
		name="color"
	/>

	<UICombobox
		model="user"
		bind:options="users.value"
		by="id"
		label="Responsable"
	>
		<snippet
			name="option"
			params="user, state"
		>
			{user.name}
			<span if:when="state.selected">✓</span>
		</snippet>
		<snippet
			name="value"
			params="user"
		>
			{user.name}
		</snippet>
	</UICombobox>

	<UICombobox
		model="tags"
		multiple
		searchable
		bind:options="colors"
		bind:max="2"
		name="tags"
	/>
</template>
```

| Prop                                        | Qué hace                                                                                                                                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `options`                                   | Las opciones, primitivos u objetos. Es reactiva.                                                                                                                                         |
| `multiple`                                  | El modelo es un array y cada opción se alterna.                                                                                                                                          |
| `by`                                        | Cómo se compara una opción con el valor: una clave (`by="id"`) o una función `(a, b) => boolean`. Por defecto, `Object.is`.                                                              |
| `labelBy`, `disabledBy`, `groupBy`          | La etiqueta (por defecto, el texto del primitivo o `label`/`name` del objeto), si está deshabilitada (por defecto, `disabled: true`) y el grupo de cada opción: una clave o una función. |
| `placeholder`                               | Texto sin valor elegido.                                                                                                                                                                 |
| `name`                                      | `name` de los `<input type="hidden">` que se envían con el `<form>`.                                                                                                                     |
| `required`, `disabled`                      | Como en un control nativo.                                                                                                                                                               |
| `searchable`                                | El disparador es un `<input>` que filtra las opciones.                                                                                                                                   |
| `clearable`, `clearLabel`                   | Botón junto al disparador que quita la selección (`null`, o `[]` con `multiple`); `clearLabel` es su `aria-label` (por defecto, `select.clear` de [los textos](#textos-e-idiomas)).      |
| `filter`                                    | Búsqueda propia, síncrona o asíncrona.                                                                                                                                                   |
| `max`                                       | Con `multiple`, cuántas opciones se pueden elegir como mucho.                                                                                                                            |
| `field`                                     | El campo de `useForm`: `bind:field="form.field('color')"`.                                                                                                                               |
| `id`, `label`, `describedBy`, `invalid`     | `id` del disparador (para `<label for>`), su `aria-label`, `aria-describedby` y `aria-invalid`.                                                                                          |
| `class`, `listClass`, `placement`, `offset` | Clases de la raíz y de la lista, y la posición de la lista.                                                                                                                              |

`on:change` emite el valor nuevo con cada elección del usuario. Los snippets son `option` (`[option, state]`, con `state.selected`, `state.active` y `state.disabled`), `value` (cómo se ve cada valor elegido en el disparador; sin él, las etiquetas separadas por comas), `group` (el encabezado de un grupo), `empty` (sin opciones; por defecto, `select.empty` de [los textos](#textos-e-idiomas)) y `loading` (mientras carga una búsqueda asíncrona).

**Tipos.** `meeko check` y el editor infieren de la etiqueta el tipo de las opciones (`T`) y si es múltiple: el modelo de un select simple es una `Signal<T | null>` y el de uno múltiple, `Signal<T[]>`; `by`, `labelBy` y `groupBy` sólo admiten claves de `T`, y los parámetros de los snippets tienen el tipo `T`. El tipo `ComboboxModel<T, Multiple>` describe el valor.

**ARIA y teclado.** El disparador es un `role="combobox"` (un `<button>` o, con `searchable`, un `<input>` con `aria-autocomplete="list"`) con `aria-expanded`, `aria-controls`, `aria-haspopup="listbox"` y `aria-activedescendant`: el foco nunca sale de él. La lista es un `role="listbox"` (con `aria-multiselectable` en un select múltiple) de `role="option"` con `aria-selected` y `aria-disabled`, agrupadas en `role="group"` con `groupBy`. Un `<label for>` externo nombra el disparador por su `id`. El patrón ARIA del combobox no define cómo vaciar la selección, así que `clearable` añade, fuera del combobox, un `<button type="button">` con `aria-label` («Quitar selección»): entra en el orden de tabulación justo después del disparador, sólo existe mientras hay algo elegido y al activarlo cierra la lista, emite `change` con `null` (o `[]`) y devuelve el foco al disparador.

**Opciones al abrir.** Una lista cerrada no tiene opciones en el DOM, tampoco en el HTML del servidor: se crean la primera vez que se abre y se conservan al cerrarla. El disparador, los `<input type="hidden">` del formulario, el typeahead y `aria-controls` no las necesitan, así que una página con muchas listas largas ya no envía ni hidrata cada opción de cada lista cerrada. Sin JavaScript la lista de `UICombobox` no se abre, de modo que no se pierde nada. Las pruebas que busquen un `role="option"` deben abrir antes la lista.

- `↓`, `↑`, `Intro` o `Espacio` abren la lista sobre la opción elegida (o la primera); `Inicio` y `Fin` abren en un extremo; las letras abren y buscan.
- Con la lista abierta, las flechas, `Inicio`, `Fin`, `RePág` y `AvPág` mueven la opción activa (sin dar la vuelta, saltando las deshabilitadas) y la desplazan hasta verla; las letras buscan por el principio de la etiqueta, sin distinguir acentos.
- `Intro` elige la opción activa; `Espacio` también, salvo con `searchable`, donde escribe un espacio. En un select simple, elegir cierra la lista; en uno múltiple, alterna la opción y la lista sigue abierta. `Alt+↑` elige y cierra.
- `Esc` cierra sin cambiar el valor y `Tab` cierra. Pulsar fuera o mover el foco fuera también cierran.
- Con el ratón, un clic en una opción la elige; pasar el puntero la activa. Pulsar en la lista no quita el foco al disparador.

Con `max`, en cuanto hay `max` opciones elegidas las demás quedan `aria-disabled="true"` y `data-disabled` hasta que se quite una.

**Atributos de estado.** Las opciones llevan `data-active`, `data-selected` y `data-disabled`, y la raíz (`data-meeko-select`) `data-open`, `data-multiple`, `data-disabled` y `data-loading`. La lista mide al menos lo que el disparador (`anchor-size(width)`), tiene una altura máxima y se desplaza; su CSS las sustituye:

```css
[data-meeko-select] [role='option'][data-active] {
	background: var(--hover);
}
[data-meeko-select] [role='option'][data-selected]::after {
	content: ' ✓';
}
[data-meeko-select] [data-meeko-popover] {
	max-height: 16rem;
}
```

**Búsqueda.** Con `searchable`, escribir filtra las opciones cuya etiqueta contiene el texto, sin distinguir mayúsculas ni acentos («amb» encuentra «Ámbar»). `filter(query, { options, signal })` sustituye ese filtro: devuelve las opciones que se muestran o una promesa de ellas para buscar en el servidor. Mientras la promesa no resuelve, la raíz lleva `data-loading`, la lista `aria-busy="true"` y se muestra el snippet `loading`; una búsqueda nueva aborta la anterior (`signal`) y descarta su respuesta. Con la búsqueda vacía se muestran `options`, sin llamar a `filter`, así que la búsqueda nunca se ejecuta en el servidor.

```html
<script lang="ts">
	interface City {
		code: string
		name: string
	}
	const city = signal<City | null>(null)
	const search = (query: string, { signal }: { signal: AbortSignal }): Promise<City[]> => fetch(`/api/cities?q=${encodeURIComponent(query)}`, { signal }).then((response) => response.json())
</script>
<template>
	<UICombobox
		model="city"
		bind:options="[]"
		by="code"
		searchable
		bind:filter="search"
		placeholder="Busca una ciudad"
	>
		<snippet name="loading">Buscando…</snippet>
		<snippet name="empty">Ninguna ciudad con ese nombre</snippet>
	</UICombobox>
</template>
```

**Formularios.** Con `name`, un `<input type="hidden">` por valor envía la selección: uno vacío en un select simple sin elegir y ninguno en uno múltiple vacío; con `disabled` no envía nada. El valor de cada opción es su clave de `by`, el propio primitivo o su etiqueta. `required` impide enviar el `<form>` sin valor: el disparador recibe el foco y `aria-invalid="true"` hasta que se elige una opción. Con `useForm`, `model="form.fields.color"` funciona como en cualquier control, y `bind:field="form.field('color')"` da además el valor, el `id` del campo (para su `<label for>`), el `name`, `aria-invalid` y `aria-describedby` con el mensaje de error; `focusInvalid` lleva el foco al select cuando falla la validación. El valor inicial `""` de un campo cuenta como «sin valor» (salvo que una opción sea `""`).

```html
<form
	on:submit="form.submit"
	novalidate
>
	<label bind:for="form.field('country').id">País</label>
	<UICombobox
		bind:field="form.field('country')"
		bind:options="countries"
		placeholder="Elige un país"
	/>
	<p
		if:when="form.errors.value.country"
		bind:id="form.field('country').errorId"
	>
		{form.errors.value.country}
	</p>
	<button>Guardar</button>
</form>
```

**Listas largas.** `<UICombobox>` pinta todas las opciones (en el HTML del servidor también). Para miles de opciones, use `searchable` con un `filter` que devuelva sólo las primeras coincidencias; una lista virtual que sólo pinte las visibles (`virtual`) no está disponible en UI `1.8`.

**Alternativa nativa.** Para un caso simple, sin búsqueda ni opciones con contenido propio, un `<select>` de HTML con `model` sigue siendo la opción más ligera, sin `UISelect`. En los navegadores que lo admiten, `appearance: base-select` permite estilizarlo por completo y conserva el teclado, la accesibilidad y el envío del formulario del navegador:

```css
select,
::picker(select) {
	appearance: base-select;
}
```

Las props de `UICombobox`, con sus tipos, sus valores por defecto, sus snippets y sus eventos, están en [Props de UICombobox](#props-de-uicombobox), en la referencia generada al final de esta guía. Sus tipos públicos se exportan desde `@meekojs/ui/runtime`.

## UIThemeToggle

Desde UI `1.8`, con el módulo UI activo y `theme` en `meeko.config.ts`, `UIThemeToggle` permite cambiar el tema. Requiere core `1.8` y usa su API pública `useThemeToggle()`.

Con `icons`, el botón pinta un icono de `light`, `dark` y `system` en lugar de su nombre, que sigue en el `aria-label`: `<UIThemeToggle icons />`. Un snippet con el nombre de la elección gana sobre el icono, y otro tema muestra su nombre. Es lo que usan las cabeceras de las webs de Meeko.

```html
<UIThemeToggle>
	<snippet name="light"><IconSun /></snippet>
	<snippet name="dark"><IconMoon /></snippet>
	<snippet name="system"><IconMonitor /></snippet>
</UIThemeToggle>
<UIThemeToggle mode="select" />
<UIThemeToggle
	bind:themes="['light', 'dark']"
	bind:labels="{ light: 'Claro', dark: 'Oscuro', system: 'Sistema' }"
	class="toggle"
/>
```

| Prop          | Por defecto            | Qué hace                                                                                                                                                           |
| ------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mode`        | `"cycle"`              | `"cycle"`: un botón que pasa a la elección siguiente de la lista. `"select"`: un grupo de radios.                                                                  |
| `themes`      | los temas y `"system"` | Las elecciones y su orden (`bind:themes="['light', 'dark']"`).                                                                                                     |
| `labels`      | los de `ui.messages`   | El nombre de cada elección; un tema propio, sin etiqueta, se llama como el tema.                                                                                   |
| `messages`    | los de `ui.messages`   | Los textos accesibles: `cycle(current, next)` (el `aria-label` del botón), `unknown` y `group`, sobre [los textos](#textos-e-idiomas). Tipo `ThemeToggleMessages`. |
| `class`, `id` | —                      | Del `<form>` raíz. Otros atributos no pasan: envuelva la etiqueta si los necesita.                                                                                 |

Cada snippet (`light`, `dark`, `system` o el nombre de un tema propio) es el icono de esa elección; sin snippet se pinta su etiqueta. `meeko check` y el editor tipan los snippets, `themes` y `labels` con los temas de `meeko.config.ts` (`system` sólo si está activo) y `mode` como `"cycle" | "select"`; el editor completa la etiqueta, sus props y sus snippets, y su hover muestra la ficha de la etiqueta. El tipo de sus props es `UIThemeToggleProps`, exportado desde `@meekojs/ui/runtime`. No tiene estilos visuales propios: el botón y los radios son elementos nativos que estiliza la aplicación (`.toggle button`, `[role="radio"][aria-checked="true"]`, `[data-meeko-theme-option="dark"]`). Para marcar el radio elegido también antes de hidratar, cuando la elección no se conoce y no hay `aria-checked`, use `data-theme-choice`, como los iconos: `[data-theme-choice="dark"] [data-meeko-theme-option="dark"]`.

**Iconos que nunca saltan.** El componente pinta todos los iconos, cada uno en `<span data-meeko-theme-icon="light|dark|system|…">`, y no elige ninguno: con `theme` activo, Meeko añade a `<head>` una regla CSS mínima, sólo `display: none`, que oculta todos salvo el de `data-theme-choice`. Como el script de `<head>` escribe ese atributo antes del primer pintado, el icono sale bien desde el primer frame en todos los casos (con cookie, en `"system"` sin cookie ni client hint, en una página prerenderizada o en `static`), sin JavaScript en el componente, y hidratar no cambia ningún nodo del componente. Una lista sin `system` (`bind:themes="['light', 'dark']"`) muestra en modo sistema el icono del tema efectivo, según `prefers-color-scheme`, como el script. En `mode="select"` cada radio lleva su icono y todos se ven.

**Accesibilidad.** En `mode="cycle"` es un `<button>` cuyo `aria-label` dice la elección y la siguiente, «Tema: oscuro. Cambiar a sistema», y se actualiza con cada cambio. Cuando el HTML se genera sin conocer la elección (sin la cookie, una página prerenderizada), el `aria-label` es neutro, «Cambiar tema», hasta que termina la hidratación: así no anuncia algo falso ni provoca un desajuste de hidratación, porque la hidratación pinta lo mismo que el servidor. En `mode="select"` es un `role="radiogroup"` con un `aria-label` («Tema») y un botón `role="radio"` por elección con `aria-checked` y el nombre de la elección. Cuando el HTML no conoce la elección, ningún radio lleva `aria-checked`, ni `"true"` ni `"false"`: un grupo con todos en `"false"` diría que no hay ninguno marcado, y marcar el de `default` diría algo falso a quien eligió otro tema, porque la página prerenderizada es la misma para todos. Al terminar la hidratación cada radio recibe su `aria-checked` una sola vez, y el estado visual lo da antes el CSS con `data-theme-choice`; con JavaScript, las flechas, `Inicio` y `Fin` mueven el foco y la elección, con un `tabindex` itinerante, como un grupo de radios nativo. Sin JavaScript cada radio es un botón que se alcanza con el tabulador.

**Sin JavaScript (mejora progresiva).** El componente es un `<form method="post" action="/_meeko/theme">`: el botón de `"cycle"` envía la elección siguiente y cada radio, la suya, junto con la URL de la página (`return`). Con JavaScript, el envío se intercepta y el cambio es inmediato, con `useTheme().set()`, sin navegar. Sin él, el servidor atiende el formulario:

- `POST /_meeko/theme` existe sólo con `theme` activo (en los demás métodos responde `405`).
- Acepta sólo `application/x-www-form-urlencoded` de hasta 2 KB; `theme` debe ser un tema de `themes` o `"system"` (con el modo sistema activo); si no, `400 INVALID_THEME`, sin escribir nada.
- Escribe la cookie como el runtime del navegador (`Path=/`, un año, `SameSite=Lax`, `Secure` en HTTPS) y responde `303` a `return`, que debe ser una ruta de este origen (`/docs?tab=a`). Una URL absoluta, `//otro.sitio`, una barra invertida o caracteres de control vuelven a `/`: nunca hay una redirección abierta. El siguiente documento SSR ya trae el tema nuevo.
- **CSRF.** No usa la sesión ni el token CSRF (`x-meeko-csrf`, que sólo existe con JavaScript): sólo cambia la cookie del tema. Como `origin: "required"` de una ruta de API, exige un `Origin` igual al de la petición, que tras `createServerApp` es el `publicOrigin` configurado; un `Origin` ausente, `null` o de otro sitio responde `403 INVALID_ORIGIN` antes de leer el cuerpo. Los navegadores envían `Origin` en todo `POST`; una página con `Referrer-Policy: no-referrer` lo envía como `null`, así que ahí el formulario sin JavaScript no funciona (con JavaScript sí). Detrás de un proxy, configure el origen público, como para las mutaciones con sesión.
- **Prerender con Node.** El endpoint existe también en el servidor de una aplicación cuyas páginas son prerenderizadas, y escribe la cookie; pero el HTML prerenderizado es el mismo para todos y, sin JavaScript, no aplica la cookie (lo hace el script de `<head>`), así que la página sigue mostrando el tema por defecto. Sin JavaScript, el cambio sólo se ve en las páginas SSR.
- **Adaptador `static`.** No hay servidor: el formulario se renderiza igual (el HTML es el que generó el prerender, común a todos los adaptadores) y con JavaScript funciona, pero sin él el `POST` llega al hosting, que lo rechaza. Es una limitación documentada; en un sitio estático, el selector necesita JavaScript.

Usar `<UIThemeToggle>` sin `theme` produce `MEEK111` al renderizarse, a través de `useThemeToggle()`. Los conflictos con componentes propios llamados `UIThemeToggle` se resuelven como los de los demás componentes registrados por módulos.

**Eventos.** No declara eventos de componente; el cambio actualiza el estado compartido de `useTheme()`. Los snippets se nombran por elección (`light`, `dark`, `system` o un tema propio). `ThemeToggleMessages` y `ThemeToggleSnippets` permanecen en `@meekojs/meeko/framework`.

## Estructura y navegación

Componentes para el armazón de una web y su navegación, con HTML nativo y CSS: los enlaces, los menús, el panel lateral y el índice funcionan sin hidratar. Sus textos por defecto están en `ui.messages`, en español e inglés. Los tipos se importan de `@meekojs/ui/runtime`.

Todo enlace de una lista acepta `href` (cualquier URL) o `to` (una ruta con `params` y `search` tipados), además de `target`, `rel`, `download`, `hreflang`, `lang` y `title`. Con `to` navega con `<MeekoLink>`, pasa por los resolvedores de enlaces (con `@meekojs/i18n` apunta al idioma del documento o al de `hreflang`) y `aria-current` lo decide la ruta activa; `match: 'prefix'` marca también sus rutas hijas y `resolve: false` deja el `href` tal cual. Con `href`, el enlace es el actual si coincide con la prop `current` del componente. En los dos casos manda el `current` del propio enlace: `true` lo marca y `false` lo desmarca.

```html
<UIPage layout="docs">
	<snippet name="header">
		<UIHeader
			bind:brand="brand"
			bind:items="items"
		>
			<snippet name="actions"><UILocaleSwitcher bind:items="locales" /></snippet>
		</UIHeader>
	</snippet>
	<snippet name="bar">
		<UIDrawer
			title="Contenidos"
			triggerLabel="Contenidos"
		>
			<UINavigationTree bind:groups="groups" />
		</UIDrawer>
	</snippet>
	<snippet name="sidebar"><UINavigationTree bind:groups="groups" /></snippet>
	<snippet name="aside"><UITableOfContents bind:entries="toc" /></snippet>
	<UITableOfContents
		bind:entries="toc"
		layout="collapsible"
	/>
	<UIPageHeader
		title="Instalación"
		description="Añade el paquete a tu aplicación."
	/>
	<UIProse
		as="article"
		bind:html="doc.html"
	/>
	<UIPageNavigation bind:next="{ label: 'Rutas', to: '/routes' }" />
	<snippet name="footer"><UIFooter bind:brand="brand" /></snippet>
</UIPage>
```

Las props, los modelos, los snippets y los eventos de cada uno están en la [Referencia de props](#referencia-de-props), generada desde su JSDoc.

- **`UIPage`** pinta un único `<main>` enfocable y el enlace para saltar a él, y coloca `sidebar` y `aside` en columnas fijas al desplazarse. Por debajo de 75rem oculta `aside`, y por debajo de 54rem oculta `sidebar` y muestra `bar`, donde va el `UIDrawer`. Con un `UIHeader` fijo, los anclajes dejan libre su altura.
- **`notices`** de `UIPage` va bajo la cabecera, con el ancho de la página, y no ocupa sitio si su contenido no pinta nada.
- **`UILayoutDefault`** (desde `1.15`) es el armazón de una aplicación a todo el ancho de la ventana: `header`, un único `<main>` enfocable con su enlace para saltar y `footer`, que queda abajo aunque la página sea corta. A diferencia de `UIPage`, no tiene columnas ni ancho máximo: cada página decide el de su contenido, con `UIContainer` por ejemplo. Las zonas `header` y `footer` son `<div>`, sin landmark propio: pon dentro un `UIHeader` y un `UIFooter`, o tu propio `<header>` y `<footer>`. En un layout de la aplicación, el contenido es `<MeekoOutlet />`. `ui` añade clases a `base`, `skip`, `header`, `main` y `footer`, y `ui.defaults.layoutDefault` las da a todas sus instancias.
- **`UILayoutDashboard`** (desde `1.16`) es el armazón de un panel de administración: la zona `sidebar` (una `UISidebar`, hija directa de la fila) a toda la altura de la ventana, una barra superior sobre la columna de contenido y un único `<main>` enfocable. El snippet `header` es el contenido de la barra, y el `<header>` lo pinta el layout. `scroll` elige qué se desplaza: `page` (por defecto) es el documento, con la barra superior `sticky` y la lateral fija por sí misma, así que el router conserva la restauración del scroll; `main` hace el armazón del alto de la ventana y sólo se desplaza `<main>`, para tablas o chats (el router no devuelve entonces el scroll arriba al navegar). `width` y `gutter` son los de `UIContainer` y `flush` deja el contenido a sangre y a toda la altura. `sidebarId` (el `id` de `<UISidebar id="…" bind:bar="false">`) pinta en la barra superior, sólo en una pantalla estrecha, el botón que abre su panel. `ui.defaults.layoutDashboard` da clases a todas sus instancias.
- **`UILayoutAuth`** (desde `1.16`) es el armazón de las pantallas de acceso (iniciar sesión, registro, recuperar la contraseña, verificación): una página de la altura de la ventana con un único `<main>` enfocable, con su enlace para saltar, que centra el formulario en una columna estrecha (`--ui-layout-auth-width`, 26rem por defecto, o `width`, el de `UIContainer`). Los snippets son `brand`, `heading`, el formulario por defecto, `footer` y `header` (una franja arriba, sin landmark propio). `variant="card"` pone marca, encabezado y formulario sobre la receta de `UICard` y la página sobre la superficie tenue, con el pie fuera de la tarjeta. Con `layout="split"` y el snippet `aside`, desde `desktop` hay dos mitades a toda la altura, el panel a `asideSide` (`end` por defecto) y fijo a la altura de la ventana; por debajo se oculta. `align` alinea la marca, el encabezado y el pie. `ui.defaults.layoutAuth` da clases a todas sus instancias.
- **`UILayoutBlog`** (desde `1.16`) es el armazón de las páginas de un blog o de cualquier contenido editorial, una entrada y también su listado: un `UILayoutLanding` sin `overlay` (`header`, un único `<main>` enfocable con su enlace para saltar y `footer`) cuyo `<main>` lleva una columna de lectura centrada (`width`, `md` por defecto, y `gutter`, los de `UIContainer`). `heading` es el encabezado del contenido (título, fecha, autor, portada), el snippet por defecto es el cuerpo (un `UIProse`, o la lista de entradas) y `after` va tras el cuerpo, fuera del `<article>` (anterior y siguiente, relacionados, comentarios). `as` elige el elemento que envuelve `heading` y el cuerpo: `article` (por defecto) para una entrada, `div` para un listado. Con el snippet `aside` (un `UITableOfContents`, el autor) hay una columna lateral del ancho `--ui-page-aside-width`, pegada bajo la cabecera, a `asideSide` (`end` por defecto) desde el punto de ruptura `desktop`; por debajo se oculta, y el índice se enseña con un `UITableOfContents layout="collapsible"` dentro de `heading`. `headingSpan="full"` extiende el encabezado sobre las dos columnas. El orden del documento no cambia con `asideSide`. `ui.defaults.layoutBlog` da clases a todas sus instancias.
- **`UILayoutChat`** (desde `1.16`) es el armazón de una pantalla de conversación: mide exactamente la altura de la ventana y no se desplaza por sí mismo. La zona `sidebar` (una `UISidebar` con las conversaciones, hija directa de la fila), la barra superior (`header`, que pinta el layout), la zona de mensajes (el snippet por defecto, que llena el resto: dentro va un `UIMessageScroller` o un estado vacío) y `composer`, la caja de envío anclada abajo con un relleno que respeta `env(safe-area-inset-bottom)`. Sin `embedded`, la zona es el único `<main>` con su enlace para saltar; con `embedded` llena a su padre y es una `<section>` (nombrada por `label`), para ponerlo dentro de un `UILayoutDashboard scroll="main" flush` o de un panel. `width` (`md` por defecto) y `gutter` dan el ancho de lectura de los mensajes y de la caja de envío sin envolver el desplazador, así que su barra queda en el borde de la columna: el layout calcula `--ui-layout-chat-margin` y la lista de `UIMessageScroller` lo lee a través de `--ui-message-scroller-padding-inline`. `sidebarId` pinta bajo el punto de ruptura `sidebar` el botón que abre la barra lateral, como en `UILayoutDashboard`. `ui.defaults.layoutChat` da clases a todas sus instancias.
- **`UILayoutLanding`** (desde `1.16`) es el armazón de una landing o un sitio de marketing a todo el ancho de la ventana: `header`, un único `<main>` enfocable a sangre con su enlace para saltar y `footer`, que queda abajo aunque la página sea corta. El `<main>` no tiene ancho máximo ni relleno: cada sección pone el suyo con `UISection`. Las zonas son `<div>` sin landmark propio: pon dentro un `UIHeader` y un `UIFooter`, o tu propio `<header>` y `<footer>`. `sticky` (por defecto) deja la zona `header` arriba al desplazarse, y la fija el propio layout, así que sirve con cualquier cabecera. `overlay` quita la cabecera del flujo y la pone, transparente y sin borde, sobre el principio del contenido: sin `sticky` es `absolute` y se va con la página; con `sticky` es `fixed` y recupera su fondo y borde al desplazarse (atributo `data-scrolled` de la raíz, que se pone al hidratar; sin JavaScript queda transparente). Con `overlay`, la primera sección reserva el alto de la cabecera con `offsetHeader` de `UISection`, y sobre un hero oscuro `<UIHeader data-theme="dark">` da el texto claro. `ui.defaults.layoutLanding` da clases a todas sus instancias.
- **`UISection`** (desde `1.16`) es la banda de una página a sangre (landing, marketing): el fondo va de lado a lado, el relleno vertical (`padding`: `none`, `sm`, `md` por defecto, `lg`, `xl`) crece con la pantalla y el contenido se centra dentro con el ancho y el margen de `UIContainer` (`width`, `gutter`). Es una `<section>` (`as` elige otra etiqueta), que sólo es un landmark `region` si tiene nombre accesible: usa `aria-labelledby` con el `headingId` de un `UISectionHeader`. `variant` pinta el fondo (`plain`, `muted` o `accent`) y `surface` acepta un color CSS cualquiera, como `UIHeader`; `data-theme="dark"` la hace una isla oscura. `divided` dibuja una línea superior y `offsetHeader` suma `--ui-header-height` al relleno superior de la primera banda bajo un `UILayoutLanding` con `overlay`. `ui.defaults.section` da clases a todas sus instancias.
- **`UISectionHeader`** (desde `1.16`) es el encabezado de un bloque de la página, y `UIPageHeader`, el de la página: el primero se repite, con `h2` por defecto (`headingLevel`), antetítulo, cinco tamaños (`size`) y tres disposiciones (`layout`); el segundo es el único `<h1>`. En `split`, la descripción, los metadatos y las acciones forman la columna derecha desde `lg`, pero el orden del documento sigue siendo el de lectura.
- **`UIItem`** con `type="button"` (desde `1.16`) es una fila que se elige: el título es un botón extendido sobre la fila que emite `click`, y `selected` (con `color`, opcional) la marca con `aria-pressed`. Con `href` o `to`, `selected` pone `aria-current="true"`. Las acciones, el pie y el contenido libre quedan por encima del enlace o del botón, así que no se anidan interactivos.
- **`UIHeader`** tiene una altura fija, `--ui-header-height`. En pantallas estrechas sus enlaces pasan a un menú con `popover`, que flota y no mueve la página. Una imagen de `brand` declara `width` y `height` para reservar su espacio. Desde `1.16`, un enlace admite `icon` (o el snippet `icon(item, menu)`, que sabe si se pinta en el menú), `gutter` elige el margen lateral y los demás atributos llegan al `<header>`: `data-theme="dark"` hace de la barra una isla del tema oscuro.
- **`UIFooter`** reúne la marca, columnas de enlaces (`groups`), una fila de enlaces (`items`) y la línea legal. Desde `1.16`, una columna admite `description`; un enlace, `icon` (tras el texto, o el snippet `icon(item)`) y `strong`; `ui.legalText` da clases al contenido del snippet `legal`, y `gutter` y los atributos funcionan como en `UIHeader`.
- **`UIDrawer`** es un `<dialog>` modal con `command`, `commandfor` y `closedby`: abre, cierra y devuelve el foco sin JavaScript en los navegadores que los admiten; donde no, lo hace al hidratar. Ya hidratado, sale con la misma View Transition que `UIModal`, por su propio lado; al seguir un enlace se cierra al instante, porque la navegación ya es la transición.
- **`UISidebar`** se pliega a un carril de iconos y, por debajo de 54rem, pasa a un `UIDrawer`. Desde `1.16`, un ítem con `children` es un submenú: un `<details>` nativo con la barra desplegada, abierto con `open` o si contiene la página actual, y en el carril un botón que abre sus hijos en un `UIPopover` lateral. El snippet `icon(item)` pinta el icono de cada ítem (un `<UIIcon>` por nombre, por ejemplo), y `bar: false` quita la franja de las pantallas estrechas para abrir el panel desde una cabecera propia con `model:open`.
- **`UISplitView`** (desde `1.16`) es una lista y el detalle de lo elegido en ella, sobre una `UICard`. Desde `lg` van uno junto al otro; por debajo se ve uno solo, el que dice el modelo `detail`, y el botón «Volver» del detalle devuelve a la lista. El foco sigue al panel que aparece. Dale altura con `class`: las cabeceras y el pie quedan fijos y los cuerpos se desplazan.
- **`UINavigationTabs`** son enlaces, no un `tablist`. El indicador sigue al actual con posicionamiento por ancla; sin él, el enlace se marca solo. Para paneles en la misma página, no sirve este componente. `layout="segmented"` da a la fila la forma de un `UIRadioGroup` segmentado, para filtros en la URL y sin indicador, así que varias filas conviven en una página. `badge` añade un contador junto al texto, y el evento `select` recibe el clic y la pestaña: con `event.preventDefault()`, la página filtra sin navegar.
- **`UIPagination`** tiene dos modos. Por defecto cuenta lo mostrado y carga más (`loadMore`, o `moreLink` sin JavaScript). Con `pageCount` o `pageSize` pasa al modo numerado, descrito en [Paginación numerada](#paginación-numerada).
- **`UITableOfContents`** pinta la entrada activa con `scroll-target-group`, sin script, donde existe. Un `IntersectionObserver` mínimo mantiene `aria-current="location"` en todos los navegadores, y es lo que se pinta donde no existe esa propiedad. `active` entrega el control a la aplicación. Usa `layout="aside"` en la columna y `layout="collapsible"` en el contenido: `UIPage` muestra cada uno sólo cuando corresponde.
- **`UILocaleSwitcher` y `UILocaleSuggestion`** son presentación: reciben los destinos ya calculados y no leen rutas ni cookies. Con menos de dos idiomas, el selector no pinta nada. La sugerencia va escrita en el idioma que ofrece y el botón `stay`, en el actual; la aplicación decide cuándo mostrarla, tras montar, y qué guarda.
- **`UICodeBlock`** recibe en `html` un `<pre>` ya resaltado (Shiki con `--shiki-light` y `--shiki-dark`) y en `code` lo que se copia. El botón de copiar es el único script y queda oculto hasta hidratar. `mode="log"` usa `role="log"`, parte las líneas y no muestra el botón salvo con `copy`.
- **`UIProse`** viste Markdown renderizado. La clase `meeko-ui-prose` también sirve en cualquier elemento, y dentro de ella se visten `.heading-anchor`, `.table-wrap`, `.callout`, `.code-block` y `.shiki`, las clases de un snapshot. El componente atiende los botones `button[data-copy]` de ese HTML. Un componente de UI dentro del texto conserva su aspecto: los estilos de lectura terminan en él (`@scope`).
- **Hojas sueltas.** `@meekojs/ui/styles/prose.css` y `@meekojs/ui/styles/code.css` son esas mismas reglas como archivos, para un documento que no recibe las de la página, como un `<iframe sandbox srcdoc>`. Leen `var(--ui-*)`: ese documento tiene que declarar sus valores.
- **`UIDiff`** recibe un diff unificado y marca cada línea con `data-kind` (`add`, `remove`, `hunk`, `file`, `context`) y un texto para lectores de pantalla.

### Barra de progreso de navegación

Mientras el router navega en el cliente, `<html>` lleva `data-navigating`, y la hoja de UI pinta una barra fina arriba de la página, sólo con CSS (`:root::before`, en la capa `components`). Espera `--ui-navigation-progress-delay` (`--ui-duration-fast`, 120 ms), así que una navegación rápida nunca la muestra; avanza hacia el final durante `--ui-navigation-progress-duration` (8 s) y, al quitarse el atributo, se completa y se desvanece. Con `prefers-reduced-motion` aparece entera tras la misma espera, sin moverse ni desvanecerse. `--ui-navigation-progress-color` es su color, `--ui-navigation-progress-height` (0,125rem) su alto y `--ui-z-progress` su capa. Viene con el módulo; para quitarla:

```css
:root {
	--ui-navigation-progress-height: 0;
}
```

### Paneles propios y el canal de la barra

La base reserva el canal de la barra de desplazamiento con `scrollbar-gutter: stable`, así que la página no se mueve al cambiar de largo. En esa franja Chromium sólo pinta el color de fondo de `<html>`: un panel `position: fixed`, un `<dialog>` modal y su `::backdrop` se recortan antes de ella aunque se extiendan con un `inset` negativo, y `100vw` ya la descuenta. Por eso el módulo mide su ancho y lo escribe en `<html>` como `--ui-scrollbar-gutter` (`0px` sin barra, con barras superpuestas, en el servidor o sin JavaScript), y lo actualiza al redimensionar, al cambiar el zoom y al aparecer o desaparecer la barra. `data-meeko-ui-scrollbar-gutter` dice en qué lado está (`right`, o `left` en un navegador que la pasa a la izquierda en una página de derecha a izquierda).

Al bloquear el desplazamiento, `UIDrawer` y `useScrollLock()` devuelven el canal a la ventana y dan a `<html>` ese ancho como relleno en su lado: la página no se mueve, y el panel y el fondo llegan hasta el borde de la ventana. Mientras dura el bloqueo, la variable conserva el ancho de antes. Sin el ancho medido, como antes de hidratar, el canal sigue reservado y `UIDrawer`, `UIModal` y `UICommandPalette` dan a `<html>` el color de lo que lo toca. `UIModal` y `UICommandPalette` no bloquean la página: su barra sigue ahí y lleva ese color.

Un panel propio sólo necesita `useScrollLock()` mientras está abierto: con `right: 0` o `inset-inline-end: 0` cubre la franja.

```html
<script lang="ts">
	import { useScrollLock } from '@meekojs/ui/runtime'

	const open = defineModel<boolean>({ default: false })
	const snippets = defineSnippets<{ default: [] }>()
	useScrollLock(() => open.value)
</script>

<template>
	<aside
		if:when="open.value"
		class="sheet"
	>
		<render snippet="snippets.default" />
	</aside>
</template>

<style scoped>
	.sheet {
		position: fixed;
		inset-block: 0;
		inset-inline-end: 0;
		inline-size: min(24rem, 100%);
		background: var(--ui-color-surface-raised);
	}
</style>
```

Un elemento fijo que no deba moverse durante el bloqueo, como una barra con `right: 0` y contenido alineado al final, puede apartar ese contenido con `padding-inline-end: var(--ui-scrollbar-gutter)` mientras el panel está abierto. Fuera de un bloqueo, el canal sigue reservado y la ventana de un elemento fijo ya lo descuenta: no le sumes la variable.

### Paginación numerada

Con `pageCount` (o `pageSize` y `total`), `UIPagination` pinta la página anterior y la siguiente, los números con elipsis y, con `edges`, la primera y la última. La página actual va en el modelo `page`.

```html
<UIPagination
	model:page="page"
	bind:total="total"
	bind:pageSize="20"
	edges
/>
<UIPagination
	bind:page="query.page"
	bind:pageCount="pages"
	bind:pageLink="(page) => ({ to: '/orders', search: { page: String(page) } })"
/>
```

- **Páginas.** La primera y la última, la actual con `siblings` vecinas a cada lado (`1` por defecto) y una elipsis donde se salta un tramo; una elipsis nunca oculta una sola página. Con más páginas que `2 * siblings + 5`, la lista tiene siempre esa longitud, así que los botones no cambian de sitio al avanzar. Con una sola página no se pinta la lista. Un `page` fuera de rango se muestra como la página más cercana.
- **Recuento.** Con `total` y `pageSize`, el `role="status"` dice «11–20 de 57» (mensaje `pagination.range`); `countText` lo sustituye y, sin `total` ni `countText`, no se pinta.
- **Botones o enlaces.** Sin `pageLink`, las páginas son `<button type="button">` que cambian el modelo y emiten `change` con la página; la actual no emite. Con `pageLink`, cada página es un enlace (`href`, o `to` con `params` y `search`, por `<MeekoLink>`) que funciona sin JavaScript: la URL manda, así que pasa la página con `bind:page`. La anterior y la siguiente llevan `rel="prev"` y `rel="next"`.
- **Accesible.** La actual lleva `aria-current="page"`. Cada página se nombra «Página 3» y los controles «Página anterior», «Página siguiente», «Primera página» y «Última página» (mensajes `pagination.page`, `previous`, `next`, `first` y `last`, en español e inglés). La elipsis es `aria-hidden`. En los extremos, los controles se deshabilitan con `disabled`.
- **Teclado.** Es una lista de botones o enlaces dentro de un `<nav>`: `Tab` los recorre y `Enter` o `Espacio` eligen, sin un foco propio con flechas.
- **Estado.** `busy` marca la navegación con `aria-busy` y cada página con `aria-disabled`: conservan el foco e ignoran los clics. `disabled` deshabilita todas las páginas y los controles.
- **Aspecto.** Botones `size="sm"`: la actual `solid` y `primary`, y el resto `ghost` y `neutral`. Slots nuevos `list`, `item`, `page`, `control`, `icon` y `ellipsis`; las flechas se invierten en RTL.

## Plataforma y View Transitions

`UIModal`, `UIDrawer`, `UIPopover`, `UITabs`, `UIThemeToggle`, `UISelect` y `UICombobox` usan `<dialog>`, `popover`, anclaje CSS, `@starting-style` y View Transitions. Los navegadores antiguos funcionan sin animación, y sin anclaje CSS un popover, como la lista de `UISelect`, se abre sin anclar.

Para tus propias transiciones, usa `withViewTransition()`:

```ts
import { withViewTransition } from '@meekojs/ui/runtime'

withViewTransition(() => (section.value = 'team'), { types: ['app-section'] })
```

Por encima de 4.000 elementos en el documento, antes o después del cambio, ni estos componentes ni `withViewTransition()` animan: el cambio se aplica sin transición, porque en una página así, con una pantalla de alta densidad o en un teléfono, cada frame bloquea la página durante segundos.

Las reglas y los nombres reservados están en [`DESIGN.md`](../packages/ui/DESIGN.md#movimiento).

## Pestañas, tooltips y paleta

```html
<UITabs
	model="tab"
	label="Ajustes"
	bind:items="[{ value: 'account', label: 'Cuenta' }, { value: 'team', label: 'Equipo' }]"
>
	<snippet name="panel-account">Tu cuenta</snippet>
	<snippet name="panel-team">Tu equipo</snippet>
</UITabs>

<UITooltip text="Se publica al guardar"><snippet name="trigger">?</snippet></UITooltip>

<UICommandPalette
	model:query="query"
	bind:results="results.value"
	bind:status="status.value"
	hrefBy="url"
	labelBy="title"
	childrenBy="sections"
	on:open="preload"
/>
```

`UICommandPalette` no busca: lee `query` en tu código, busca donde quieras (Pagefind, un servidor o una lista local) y pásale `results` y `status`.

Para abrirla o cerrarla desde el padre, asigna su `model` o llama a `show()` y `hide()` con una referencia: `<UICommandPalette ref:palette … />` y `palette.value?.show()`.

## Formularios y estados

Los controles nuevos conservan el HTML nativo, el teclado y el envío de formularios. Todos los modelos se enlazan con una señal (`model="field"`), no con `bind:model`.

Sus props, modelos, snippets y eventos están en la [Referencia de props](#referencia-de-props). Lo que no dicen sus tipos:

- **`UIRadioGroup`** usa las flechas y la selección nativas; `layout="segmented"` da a las opciones forma de control segmentado.
- **`UISwitch`** tiene el contrato de `UICheckbox`, con `role="switch"`.
- **`UIAlert`** con `color="danger"` usa `role="alert"`; con los demás colores, `note`, y puede elegirse `status`. `variant` y `color` sustituyen a `tone`.
- **`UIDisclosure`** es un `<details>` nativo: abre con el teclado y sin JavaScript.
- **`UISkeleton`** anuncia la carga una vez y respeta el movimiento reducido.
- **`UIStat`** pinta `dl/dt/dd`; sus snippets `value` y `detail` admiten marcado, como un enlace. Con `change`, `period`, `trend`, `href` o `to`, es una [cifra clave](#uistat-como-cifra-clave-y-uisparkline).
- **`UIDescriptionList`** pasa a una columna en móvil; `code` pinta el valor en `<code>`.
- **`UIToast`** es un popover nativo manual, que no toma el foco; `variant` y `color` sustituyen a `tone`.
- **`UIProgress`** (desde `1.16`) es un `role="progressbar"` con `aria-valuemin`, `aria-valuemax` y `aria-valuenow`; sin `value` es indeterminada, con `aria-busy`. Con `prefers-reduced-motion` la barra indeterminada llena la pista sin moverse.
- **`UIStatusDot`** (desde `1.16`) es decorativo (`aria-hidden`) salvo que lleve `label`, un texto sólo para lectores de pantalla; `pulse` sólo se anima con `motion-safe`.
- **`UISteps`** (desde `1.16`) es un `<ol>`: el paso actual lleva `aria-current="step"` y el estado de cada paso es también texto oculto tras su título (los mensajes `steps` de `ui.messages`); los indicadores y conectores son decorativos.

`UISegmentedControl` es una selección única compacta con radios nativos, que funciona sin JavaScript: modelo string; `options`, `legend` con `hideLegend` (sólo para lectores de pantalla) o `ariaLabel`, `size="sm"` o `"md"` (la altura de un control de ese tamaño), `name`, `required` y `disabled`. Si las opciones no caben, se desplaza en horizontal sin partirlas ni ensanchar la página. `ui.defaults.segmentedControl` admite `size`, y `ui`, sus slots `base`, `legend`, `options`, `option` e `input`. Para un conmutador compacto, prefiérelo a `UIRadioGroup layout="segmented"`, que se parte en varias líneas.

Los tipos de props, `UIDensity`, `UIMessageVariant`, `UIMessageColor` (los valores de `variant` y `color` de `UIAlert` y `UIToast`) y `UIToastContext` se exportan desde `@meekojs/ui/runtime`; `UITone` desaparece. Los textos predeterminados se configuran en `ui.messages.<locale>.feedback` (`close`, `empty`, `loading`); hay español e inglés.

`UIButton` añade `color="danger"` para una acción destructiva, `loading`, `iconOnly` y `ariaLabel`. Al usar sólo un icono, proporciona siempre `ariaLabel` o `aria-label`. `loading` conserva el texto y añade el spinner; anuncia `aria-busy` y `aria-disabled`, e impide activar la acción sin quitarle el foco. Con `iconOnly`, el icono mide `--ui-icon-size`. El botón de envío conserva `name`, `value` y `form`.

`UIBadge` añade los colores `info`, `success` y `warning`, y `dot`. `UIInput` admite `number`, `date`, `datetime-local`, `time` y `month`, con el modelo siempre de texto, y atributos nativos como `inputmode`, `autocomplete`, `autocapitalize`, `spellcheck`, `min`, `max` y `step`. `UIField` añade `hint` y `counter` (string o número); los IDs de ambos se incluyen en el `describedBy` que recibe su snippet.

`UICard` y `UITable` aceptan `density="compact" | "normal" | "comfortable"`. Card añade `padding="none" | "sm" | "md" | "lg"`, que gana sobre density. Las columnas de Table admiten `numeric` (alineación al final) y `rowHeader` (`th scope="row"`), también en el layout grid. `hideCaption` oculta el título de una tabla a la vista, cuando un encabezado ya lo dice, y sigue nombrándola.

### UIFieldGroup y UINumberInput

Desde `1.16`.

**`UIFieldGroup`** agrupa los campos de un formulario. Con `legend` (o el snippet `legend`) o con `disabled`, la raíz es un `<fieldset>`: la `<legend>` nombra el grupo para los lectores de pantalla, `description` se enlaza con `aria-describedby` y `disabled` desactiva todos los controles nativos de dentro, también los de un `UIField`. Sin leyenda es un `<div>` que sólo maqueta. Los campos son el contenido por defecto (cada hijo es una celda de la rejilla), `columns="2"` los reparte en dos columnas desde `sm` (un hijo ocupa las dos con `class="sm:col-span-2"`), `gap` (`sm`, `md`, `lg`) fija la separación, y el snippet `footer` es la fila final de acciones. `divided` convierte los hijos en filas con una línea entre ellas que llegan a los bordes de la `UICard` que las contiene: úsalo como cuerpo de una card con relleno, con filas de `UISwitch`. No pinta superficie propia y no sabe nada de los controles de dentro, así que funciona igual con `UIField` y `useForm`; para bloquearlo mientras se envía, `bind:disabled="form.pending.value"`. `ui.defaults.fieldGroup` admite `class`, `ui` (`base`, `legend`, `description`, `items`, `footer`) y `gap`.

**`UINumberInput`** es un `<input type="number">` nativo con un botón para disminuir y otro para aumentar. A diferencia del `model` de `UIInput type="number"`, que es el texto del control, el suyo es un `number`, o `null` si el campo está vacío o a medio escribir («-», «1e»); `min`, `max` y `step` son números. Los botones llaman a `stepUp()` y `stepDown()` (que respetan `min`, `max` y `step`) y disparan `input` y `change` como las flechas del teclado, así que un formulario y `on:change` ven lo mismo; no están en el orden del tabulador, no quitan el foco al campo con un puntero preciso, se desactivan al llegar a su límite y con `readonly` y `disabled`, y esperan invisibles hasta hidratar. Su aspecto es el de `UIInput` (`variant`, `color`, `size` y `radius`; sus valores por defecto salen de `ui.defaults.input`) y funciona dentro de `UIInputGroup`. `class` llega al `<input>` y `ui` a sus slots (`base`, `input`, `stepper`, `button`). Acepta `bind:field` (un campo `number | null`), `describedBy` e `invalid`, como `UIInput`; sus textos son `numberInput.decrease` y `numberInput.increase` en `ui.messages`, o `decreaseLabel` e `increaseLabel`.

**`UIComposer`** (desde `1.16`) es la caja de envío de una conversación, la zona `composer` de `UILayoutChat`: un `<form>` con aspecto de un solo campo (la caja de `UIInputGroup`, con su borde y su anillo de foco, que sólo aparece cuando escribe el campo y no un botón) que contiene los adjuntos (`attachments`), un `<textarea>` nativo con `model` (un `string`) y una fila inferior con las `actions` y el botón de enviar. El campo crece de `rows` (`1`) a `maxRows` (`8`) líneas y después se desplaza, sin redimensionado manual: con `field-sizing: content` donde el navegador lo conoce y, en los demás, con la altura que fija el componente al escribir. `submitOn="enter"` (por defecto) envía con `Enter` y salta de línea con `Mayús`+`Enter`; `"mod-enter"` envía con `Ctrl`/`Cmd`+`Enter`. Nunca envía mientras un IME compone, con un puntero grueso (`pointer: coarse`) `Enter` salta de línea y el botón envía, y no envía un texto vacío (salvo `allowEmpty`, para enviar sólo adjuntos) ni con `disabled` o `loading`. Al enviar emite `submit` con el texto recortado, vacía el campo (`clearOnSubmit`) y le deja el foco; con `loading` el botón pasa a «Detener» y emite `stop`, y el campo sigue editable. Con `action` el formulario es nativo: emite `submit` y lo deja enviarse, y antes de hidratar el botón está siempre activo. El snippet `submit` sustituye al botón y recibe `{ loading, canSubmit }`; `footer` es un texto tenue fuera del borde, que el campo toma como descripción. `size` (`sm`, `md`, `lg`) y `radius` (`lg` por defecto) tienen su valor de base en `ui.defaults.composer`; `focus()` y `clear()` se llaman por `ref:`; sus textos son `composer.label`, `composer.send` y `composer.stop`, o `label`, `sendLabel` y `stopLabel`.

### Campos de `useForm`: `bind:field`

Desde `1.15`, `UIInput`, `UITextarea`, `UICheckbox`, `UISwitch`, `UIRadioGroup`, `UISegmentedControl`, `UISlider` y `UIField` (y desde `1.16`, `UINumberInput`) aceptan `bind:field="form.field('x')"`, como ya hacían `UISelect` y `UICombobox`. El campo de [`useForm`](framework-api.md#componentes-de-campo-formfield) sustituye al modelo y da al control lo que no recibe por sus props:

| Componente                                                                     | Lo que toma del campo                                                                                                                                                 |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UIInput`, `UINumberInput`, `UITextarea`, `UICheckbox`, `UISwitch`, `UISlider` | Su señal como valor, `id`, `name`, `aria-invalid` mientras hay error y `aria-describedby` con el mensaje.                                                             |
| `UIRadioGroup`, `UISegmentedControl`                                           | Su señal como valor, el `name` de los radios, su `aria-invalid` y el `aria-describedby` del `<fieldset>`.                                                             |
| `UIField`                                                                      | El `id` del control, para su `<label for>`, y el mensaje de error, con el mismo `${id}-error` que `form.field(x).errorId`. Con `field`, `id` deja de ser obligatorio. |

Las props explícitas ganan al campo: `id`, `name`, `invalid`, `describedBy` y `error`. Dentro de un `UIField`, pasa al control el `describedBy` de su snippet, que junta el error con `hint` y `counter`; sin él, el control sólo nombra el mensaje de error:

```html
<form
	on:submit="form.submit"
	novalidate
>
	<UIField
		bind:field="form.field('email')"
		label="Correo"
		hint="Lo usamos para entrar."
	>
		<snippet
			name="default"
			params="id, describedBy"
		>
			<UIInput
				type="email"
				bind:field="form.field('email')"
				bind:describedBy="describedBy"
			/>
		</snippet>
	</UIField>
	<UICheckbox
		label="Acepto las condiciones"
		bind:field="form.field('terms')"
	/>
	<UIButton type="submit">Crear cuenta</UIButton>
</form>
```

El tipo del campo se comprueba: `UIInput` y `UITextarea` piden un campo de texto, `UISlider` uno numérico, `UINumberInput` uno de `number | null`, los radios uno de texto (también una unión de literales) y `UICheckbox` y `UISwitch` uno booleano, también `boolean | undefined` de una clave opcional, que se pinta desmarcada. `meeko check` marca un campo de otro tipo y un `UIField` sin `id` ni `field`. Cualquier objeto con la forma de `UIFormField` (exportado desde `@meekojs/ui/runtime`) vale; `form.field` la cumple.

### Progreso, medidor y archivos nativos

La base (`base.css`, en la capa `ui-base`) da estilo a tres elementos nativos con selectores `:where()`, de especificidad cero: cualquier regla de la aplicación gana. Con `ui: { base: false }` no se aplican.

- **`<progress>`.** Pista `--ui-progress-track` y barra `--ui-progress-color`, con `--ui-progress-height` y `--ui-progress-radius`. Sin `value` es indeterminado: una barra de `--ui-progress-indeterminate-width` (hasta el 50 % de la pista) la cruza cada `--ui-progress-duration`; con `prefers-reduced-motion` llena la pista, más suave, sin moverse. Para una barra con color, tamaño o tratamiento propios, o con slots, usa `UIProgress`: un `role="progressbar"` con `value`, `max`, `color`, `size` y `variant`.
- **`<meter>`.** Pista `--ui-meter-track`, con `--ui-meter-height` y `--ui-meter-radius`. La barra toma el color de la región de su valor, según `low`, `high` y `optimum`: `--ui-meter-optimum-color` (éxito), `--ui-meter-suboptimum-color` (aviso) y `--ui-meter-even-less-good-color` (peligro).
- **`<input type="file">`.** Los nombres en `--ui-file-color` y un `::file-selector-button` con el aspecto de un `UIButton` secundario de tamaño `sm`: `--ui-file-button-height`, `-padding`, `-radius`, `-bg`, `-bg-hover`, `-border` y `-color`, separado por `--ui-file-gap`. Deshabilitado, con `--ui-opacity-disabled`.

```html
<progress
	value="0.6"
	aria-label="Subida"
></progress>
<meter
	min="0"
	max="100"
	low="25"
	high="75"
	optimum="100"
	value="50"
>
	50 %
</meter>
<input
	type="file"
	multiple
/>
```

### UIStat como cifra clave y UISparkline

Con `change`, `period`, `trend`, `href` o `to`, `UIStat` es una cifra clave («KPI»). Sin esas props pinta el mismo marcado y las mismas clases que antes.

```html
<UIStat
	label="Ingresos"
	value="12 400 €"
	bind:change="12.5"
	period="frente a los 30 días anteriores"
	bind:trend="[8.2, 9.1, 8.7, 10.4, 11.2, 10.9, 12.4]"
	to="/ingresos"
/>
<UIStat
	label="Tiempo de respuesta"
	value="180 ms"
	bind:change="-8"
	good="down"
/>
<UIStat
	label="Pedidos"
	bind:value="320"
	change="−8 pedidos"
	period="este mes"
/>
```

- **Variación.** `change` es un número, que se formatea con `Intl.NumberFormat` en el idioma del documento y con signo: con `changeFormat="percent"` (por defecto) `12.5` es «+12,5 %»; con `"number"`, el número tal cual. También puede ser un texto ya formateado: se pinta tal cual, y su signo inicial da la dirección (`-` o `−` baja; `+` o cualquier cifra distinta de cero sube; si no, no cambia). `changeDirection` (`up`, `down` o `flat`) gana sobre el signo. Un número que se redondea a cero no cambia.
- **Tono.** `good` dice qué dirección es buena: `up` por defecto, `down` para un tiempo de respuesta o una tasa de error. La dirección buena tiene el tono de éxito, la otra el de peligro y una variación nula es neutra. La flecha (↑, ↓ o →) es un icono decorativo; la cifra con signo se oculta a los lectores de pantalla, que leen en su lugar «Sube 12,5 %», «Baja 3 %» o «Sin cambios» (mensajes `stat.up`, `stat.down` y `stat.flat`, con `{change}` sin signo). El tono no se anuncia: la etiqueta ya dice qué se mide. Sobre una superficie de color (una card `solid`, `soft` o `subtle`) la variación toma el texto de esa superficie (pierde el verde o el rojo, pero llega a su contraste; véase [Colores explícitos sobre superficies de color](#colores-explícitos-sobre-superficies-de-color)); lo mismo sobre un `surface` propio. La flecha y el signo dicen además la dirección.
- **Periodo.** `period` va tras la variación, en texto suave: «frente a los 30 días anteriores».
- **Tendencia.** `trend` dibuja un `UISparkline` con área junto al valor, del color de la variación (sin ella, `primary`). Su nombre accesible resume la serie; `trendLabel` lo sustituye.
- **Enlace.** `href` (cualquier URL) o `to` (una ruta con `params`, `search` y `resolve`, con `<MeekoLink>`), con `target` y `rel`, pintan un enlace propio, «Ver detalle» (mensaje `stat.link`) o `linkLabel`. Con el texto por defecto, su nombre accesible añade la etiqueta del dato (`stat.linkName`: «Ver detalle: Ingresos»), porque una página con varias cifras tendría varios «Ver detalle» iguales en la lista de enlaces; un `linkLabel` es el nombre tal cual. No es toda la tarjeta: su nombre sería todo su contenido, los snippets `value` y `detail` no podrían llevar enlaces propios y el texto dejaría de seleccionarse.
- **Modo compacto.** La `<dl>` de una cifra clave es un contenedor (`container-type: inline-size`): por debajo del tamaño de contenedor `stat-narrow` del tema (`--container-stat-narrow`, 20rem) el sparkline deja la columna junto al valor y baja bajo la variación, a todo el ancho, y el valor pasa de `2xl` a `xl`. Sigue el ancho de la cifra, no el de la ventana, y es CSS puro: sin saltos al hidratar. Como un contenedor no aporta el ancho de su contenido, la cifra toma `--ui-stat-intrinsic-width` (12rem) donde nada le da ancho, como una fila flex sin `flex-basis`; en un grid o un bloque ocupa su espacio. El ancho del sparkline junto al valor es `--ui-stat-trend-width` (7rem).
- **Slots.** `ui` admite, además de `base`, `label`, `value` y `detail`, `change` (el `<dd>` de la variación), `delta` (flecha y cifra), `icon`, `period`, `trend` (el `<dd>` del sparkline), `action` (el `<dd>` del enlace) y `link`. `color`, `direction`, `kpi` y `chart` no son props: el componente los decide.

`UISparkline` dibuja una serie (`values`) como línea, con `area` opcional, en un `<svg>` sin dependencias. Ocupa el ancho de su contenedor y la altura de `--ui-sparkline-height` (2rem) con un `viewBox` de 100 por 32 y `preserveAspectRatio="none"`; el trazo no se deforma (`vector-effect: non-scaling-stroke`, de `--ui-sparkline-stroke-width`). El tamaño no depende de JavaScript, así que el SSR no salta. Es `role="img"` y su `aria-label` resume la serie con el formato del idioma: «Tendencia: mínimo 8,2, máximo 12,4, último 12,4» (mensaje `sparkline.label`, o `sparkline.empty` sin valores); `label` lo sustituye y `format` (opciones de `Intl.NumberFormat`) da formato a esos números. `color` (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`) colorea la línea con el paso 11 de su escala (`neutral`, el texto suave); sin él, `currentColor`. Sustituye a `tone`: `tone="accent"` es `color="primary"`. `min` y `max` fijan el eje vertical, como `bind:min="0"`. Los valores que no son números finitos se omiten. Al aparecer, la serie se descubre de izquierda a derecha una vez, salvo con `prefers-reduced-motion`. Es un `<svg>` con `display: block`: dentro de una frase, dale tu propio ancho y `display: inline-block`.

```html
<UISparkline
	bind:values="visits"
	area
	color="primary"
	bind:min="0"
/>
```

- **Defaults.** `ui.defaults.stat` admite los slots nuevos, y `ui.defaults.sparkline`, `class` y los slots `base`, `area` y `line`; el sparkline de `UIStat trend` también los recibe.
- **Ayuda junto a la etiqueta.** `hint` pinta un `UIHint` (ⓘ) tras la etiqueta, con su clase extra en `ui.hint`: `<UIStat label="Ingresos" hint="Ventas cobradas, sin impuestos" … />`. El snippet `label` sustituye el texto de la etiqueta en pantalla; `label` sigue nombrando el enlace y el sparkline.
- **Tipos.** `UISparklineProps`, `UISparklineColor` y `UIStatDirection` se importan desde `@meekojs/ui/runtime`, como `UIStatProps`.

### Notificaciones desde una página

El módulo instala un proveedor por aplicación; `<UIApp>` aloja las notificaciones. Llámalo durante el setup y añade avisos desde una acción del cliente. No se pueden añadir durante SSR. No hay estado compartido entre peticiones.

```html
<script lang="ts">
	import { useToast } from '@meekojs/ui/runtime'
	const toast = useToast()
</script>
<template>
	<UIButton on:click="() => toast.add({ text: 'Cambios guardados', color: 'success', duration: 5000 })">Guardar</UIButton>
</template>
```

`useToast` se autoimporta como `useModal`. `add` devuelve un ID para `remove(id)`; `clear()` cierra todos. `duration: 0` conserva el aviso hasta cerrarlo. La cuenta se pausa con el cursor o el foco dentro del aviso; los temporizadores se liberan al desmontar. El host apila avisos sin solaparlos y desaparecen al desmontar UIApp. También puede usarse `UIToast` declarativamente con el snippet `actions`.

`add` acepta las props de `UIToast`: `variant` (`soft` por defecto, `surface`, `outline` o `solid`), `color` (los siete semánticos o `auto`; `neutral` por defecto), `surface`, `duration`, `closeLabel` y `ui`. El host de `UIApp` pinta el aviso, no el sitio donde llamas a `add()`: `color: 'auto'` se resuelve con el contexto de `UIApp` (la página, es decir `primary`), no con la superficie desde la que se llamó. Para llevar un contexto, pasa `surface`, un color CSS (`toast.add({ text: 'Plan activado', surface: '#7c3aed' })`): el aviso es un sólido de ese color, con el texto que más contraste le da, y gana a `variant` y `color`. Un `<UIToast>` declarativo sí está donde lo escribes y lee el contexto de su sitio.

Entra con `@starting-style` y sale con una View Transition de tipo `ui-toast-close`. Si se añade con un `UIModal` o un `UIDrawer` abierto, el host vuelve a la cima de la capa superior para que se vea, pero sigue inerte como el resto de la página: no recibe clics hasta cerrar el modal, y un aviso con `duration` se cierra solo.

## Referencia de props

Las props, los modelos, los snippets y los eventos de cada componente, generados desde su JSDoc y sus tipos: la misma fuente que el editor. Los atributos HTML que reciben la raíz o el control (`id`, `lang`, `aria-*`…) no se listan uno a uno.

<!-- ui-props:start -->
<!-- Generado por `pnpm -F meeko-docs-content ui-props` desde el JSDoc de @meekojs/ui: no lo edites a mano. -->

### Props de UIAccordion

| Prop           | Tipo                                               | Por defecto | Descripción                                                                                                                                                                                                                              |
| -------------- | -------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`        | `readonly UIAccordionItem[]`                       |             | Obligatoria. Las secciones, en orden.                                                                                                                                                                                                    |
| `multiple`     | `Multiple`                                         |             | Varias secciones abiertas a la vez; el modelo `open` pasa a ser la lista de las abiertas. Exclusivo por defecto.                                                                                                                         |
| `layout`       | `divided \| card`                                  |             | Disposición: `divided`, filas separadas por líneas, o `card`, dentro de una caja con borde; `"divided"` por defecto.                                                                                                                     |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6`                            |             | Nivel del encabezado (`2` a `6`) que envuelve el título dentro del `<summary>`, para que cada sección aparezca en la lista de encabezados. Sin él, el título es texto: elige el nivel que sigue al de la sección donde está el acordeón. |
| `class`        | `string`                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                              |
| `model:open`   | `AccordionModel<Multiple>`                         | `null`      | Modelo: enlaza una señal con `model:open`.                                                                                                                                                                                               |
| `ui`           | `{ base?, item?, summary?, title?, icon?, body? }` |             | Clases adicionales de cada slot: `base`, `item`, `summary`, `title`, `icon`, `body`.                                                                                                                                                     |
| `atributos`    | `HTML`                                             |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                              |

Snippets: `item(item)`, `title(item)`.

### Props de UIAlert

| Prop          | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant`     | `soft \| surface \| outline \| solid`                                             |             | Tratamiento visual: `soft`, `surface`, `outline` o `solid`; `"soft"` por defecto.                                                                                                                                                                                                                                       |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está; `"neutral"` por defecto.                                                                                                                                                          |
| `surface`     | `string`                                                                          |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el aviso es un sólido de ese color, con el texto que más contraste le da. Gana a `variant` y `color`, que no pintan el fondo. Va en `--ui-surface-source`: el aviso se pinta como `variant="solid"` con el tono `tone-custom`. |
| `title`       | `string`                                                                          |             | Título visible.                                                                                                                                                                                                                                                                                                         |
| `description` | `string`                                                                          |             | Contenido breve del aviso.                                                                                                                                                                                                                                                                                              |
| `icon`        | `Snippet<[]>`                                                                     |             | Snippet de icono decorativo, sin depender de una biblioteca.                                                                                                                                                                                                                                                            |
| `dismiss`     | `boolean`                                                                         |             | Permite cerrar el aviso y emite `dismiss`.                                                                                                                                                                                                                                                                              |
| `closeLabel`  | `string`                                                                          |             | Nombre accesible del cierre; usa los mensajes de UI por defecto.                                                                                                                                                                                                                                                        |
| `role`        | `alert \| status \| note \| none`                                                 |             | Semántica; el color `danger` usa alert y los demás note por defecto. `none`, dentro de una región viva que ya existía.                                                                                                                                                                                                  |
| `class`       | `string`                                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                             |
| `ui`          | `{ base?, icon?, content?, title?, description?, actions?, dismiss? }`            |             | Clases adicionales de cada slot: `base`, `icon`, `content`, `title`, `description`, `actions`, `dismiss`.                                                                                                                                                                                                               |
| `atributos`   | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                             |

Snippets: `default`, `icon`, `actions`. Eventos: `dismiss`.

### Props de UIAspectRatio

| Prop     | Tipo                                                       | Por defecto | Descripción                                                                                  |
| -------- | ---------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| `ratio`  | `` number \| `${number}/${number}` ``                      |             | Proporción ancho/alto, como número (`1.5`) o como fracción (`"16/9"`); `"16/9"` por defecto. |
| `radius` | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full` |             | Radio de la caja, de `none` a `full`; `"none"` por defecto.                                  |
| `class`  | `string`                                                   |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                  |
| `ui`     | `{ base? }`                                                |             | Clases adicionales de cada slot: `base`.                                                     |

Snippets: `default`.

### Props de UIAttachment

| Prop            | Tipo                                                                                                                 | Por defecto | Descripción                                                                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`          | `string`                                                                                                             |             | URL de destino.                                                                                                                                                                                                                           |
| `to`            | `never`                                                                                                              |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                             |
| `params`        | `never`                                                                                                              |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                            |
| `search`        | `never`                                                                                                              |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                        |
| `resolve`       | `boolean`                                                                                                            |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`. |
| `rel`           | `string`                                                                                                             |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                            |
| `target`        | `_self \| _blank \| _parent \| _top`                                                                                 |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                   |
| `name`          | `string`                                                                                                             |             | Obligatoria. Nombre del archivo, con su extensión. Es el nombre accesible del adjunto y de sus acciones.                                                                                                                                  |
| `type`          | `string`                                                                                                             |             | Tipo MIME (`application/pdf`, `image/png`…): elige el icono y, sin extensión en el nombre, la etiqueta del tipo.                                                                                                                          |
| `bytes`         | `number`                                                                                                             |             | Tamaño del archivo en bytes; se muestra con el formato del idioma del documento (`482 kB`).                                                                                                                                               |
| `src`           | `string`                                                                                                             |             | URL de la miniatura: una imagen en lugar del icono.                                                                                                                                                                                       |
| `alt`           | `string`                                                                                                             |             | Texto alternativo de la miniatura; vacío por defecto, porque el nombre ya está en el adjunto.                                                                                                                                             |
| `state`         | `done \| idle \| uploading \| processing \| error`                                                                   |             | Estado del archivo: `idle`, `uploading`, `processing`, `error` o `done`; `"idle"` por defecto.                                                                                                                                            |
| `progress`      | `number`                                                                                                             |             | Avance de la subida, de 0 a 1, en `uploading`. Sin él, la barra es indeterminada.                                                                                                                                                         |
| `error`         | `string`                                                                                                             |             | Mensaje de un fallo, en `error`; por defecto, el texto `attachment.failed` de los mensajes de UI.                                                                                                                                         |
| `orientation`   | `card \| row`                                                                                                        |             | Disposición: `row`, una fila con el medio a un lado, o `card`, una tarjeta con la miniatura arriba; `"row"` por defecto.                                                                                                                  |
| `size`          | `sm \| md`                                                                                                           |             | Tamaño: `sm` (compacto) o `md`; `"md"` por defecto.                                                                                                                                                                                       |
| `as`            | `div \| li`                                                                                                          |             | Elemento de la raíz: `div` o `li`; `"div"` por defecto. Dentro de un `<UIAttachmentGroup>`, `li`.                                                                                                                                         |
| `openable`      | `boolean`                                                                                                            |             | El nombre es un botón que se extiende sobre el adjunto y emite `open`. Con `href` o `to`, el nombre es un enlace.                                                                                                                         |
| `removable`     | `boolean`                                                                                                            |             | Añade el botón de quitar, con el nombre accesible «Quitar nombre», que emite `remove`.                                                                                                                                                    |
| `retryable`     | `boolean`                                                                                                            |             | En `error`, muestra el botón de reintentar, que emite `retry`; `true` por defecto.                                                                                                                                                        |
| `downloadHref`  | `string`                                                                                                             |             | URL de descarga del archivo: añade un enlace de descarga (`download`), salvo mientras se sube o se procesa.                                                                                                                               |
| `removeLabel`   | `string`                                                                                                             |             | Nombre accesible del botón de quitar; por defecto, el texto `attachment.remove`, con el nombre.                                                                                                                                           |
| `retryLabel`    | `string`                                                                                                             |             | Nombre accesible del botón de reintentar; por defecto, el texto `attachment.retry`, con el nombre.                                                                                                                                        |
| `downloadLabel` | `string`                                                                                                             |             | Nombre accesible del enlace de descarga; por defecto, el texto `attachment.download`, con el nombre.                                                                                                                                      |
| `class`         | `string`                                                                                                             |             | Clases adicionales de la raíz; equivale a `ui.base`.                                                                                                                                                                                      |
| `ui`            | `{ base?, media?, icon?, content?, name?, nameStart?, nameEnd?, link?, meta?, status?, progress?, actions?, live? }` |             | Clases adicionales de cada slot: `base`, `media`, `icon`, `content`, `name`, `nameStart`, `nameEnd`, `link`, `meta`, `status`, `progress`, `actions`, `live`.                                                                             |
| `atributos`     | `HTML`                                                                                                               |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                               |

Snippets: `media`, `actions`. Eventos: `open`, `remove`, `retry`.

### Props de UIAttachmentGroup

| Prop        | Tipo                     | Por defecto | Descripción                                                                                                     |
| ----------- | ------------------------ | ----------- | --------------------------------------------------------------------------------------------------------------- |
| `layout`    | `list \| grid \| scroll` |             | Disposición: `list`, una columna, `grid`, una rejilla, o `scroll`, una fila que desplaza; `"list"` por defecto. |
| `class`     | `string`                 |             | Clases adicionales del `<ul>`.                                                                                  |
| `ui`        | `{ base?, scroller? }`   |             | Clases adicionales de cada slot: `base`, `scroller`.                                                            |
| `atributos` | `HTML`                   |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                     |

Snippets: `default`.

### Props de UIAvatar

| Prop         | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                     |
| ------------ | --------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | `string`                                                                          |             | Nombre de la persona: da las iniciales y el nombre accesible.                                                                                                   |
| `src`        | `string`                                                                          |             | URL de la imagen; su `alt` es el nombre accesible.                                                                                                              |
| `size`       | `sm \| md \| lg`                                                                  |             | Lado, de `--ui-avatar-size-sm`, `-md` o `-lg`; `"md"` por defecto.                                                                                              |
| `variant`    | `soft \| surface \| outline \| solid`                                             |             | Tratamiento visual: `soft`, `solid`, `surface` u `outline`; `"soft"` por defecto.                                                                               |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está); `"primary"` por defecto. |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio de la caja, de `none` a `full`; `"full"` (un círculo) por defecto.                                                                                        |
| `label`      | `string`                                                                          |             | Nombre accesible en lugar de `name`, por ejemplo «Tu cuenta».                                                                                                   |
| `decorative` | `boolean`                                                                         |             | Lo oculta a los lectores de pantalla (`aria-hidden`), dentro de un control que ya tiene nombre.                                                                 |
| `class`      | `string`                                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                     |
| `ui`         | `{ base?, image?, glyph? }`                                                       |             | Clases adicionales de cada slot: `base`, `image`, `glyph`.                                                                                                      |

Snippets: `fallback`.

### Props de UIBadge

| Prop      | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                     |
| --------- | --------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant` | `soft \| surface \| outline \| solid`                                             |             | Tratamiento visual: `soft`, `solid`, `surface` u `outline`; `"soft"` por defecto.                                                                               |
| `color`   | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está); `"neutral"` por defecto. |
| `radius`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"full"` por defecto.                                                                                                   |
| `dot`     | `boolean`                                                                         |             | Indicador circular decorativo.                                                                                                                                  |
| `class`   | `string`                                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                     |
| `ui`      | `{ base?, dot? }`                                                                 |             | Clases adicionales de cada slot: `base`, `dot`.                                                                                                                 |

Snippets: `default`.

### Props de UIBreadcrumb

| Prop    | Tipo                                       | Por defecto | Descripción                                                                 |
| ------- | ------------------------------------------ | ----------- | --------------------------------------------------------------------------- |
| `items` | `readonly UIBreadcrumbItem[]`              |             | Obligatoria. Pasos, del más general al actual.                              |
| `label` | `string`                                   |             | `aria-label` de la navegación.                                              |
| `class` | `string`                                   |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                 |
| `ui`    | `{ base?, list?, item?, link?, current? }` |             | Clases adicionales de cada slot: `base`, `list`, `item`, `link`, `current`. |

### Props de UIBubble

| Prop          | Tipo                                                       | Por defecto | Descripción                                                                                               |
| ------------- | ---------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| `variant`     | `default \| soft \| outline \| primary \| danger \| ghost` |             | Tratamiento visual: `default`, `primary`, `soft`, `outline`, `ghost` o `danger`; `"default"` por defecto. |
| `align`       | `start \| end`                                             |             | Lado del autor, cuya esquina inferior queda cuadrada: `start` o `end`; `"start"` por defecto.             |
| `collapsible` | `boolean`                                                  |             | Pliega un contenido más largo que `maxLines` líneas, con un botón para desplegarlo.                       |
| `maxLines`    | `number`                                                   |             | Líneas visibles con `collapsible`; por defecto, las de `--ui-bubble-lines` (6).                           |
| `moreLabel`   | `string`                                                   |             | Texto del botón que despliega; por defecto, `bubble.more`.                                                |
| `lessLabel`   | `string`                                                   |             | Texto del botón que pliega; por defecto, `bubble.less`.                                                   |
| `class`       | `string`                                                   |             | Clases adicionales de la raíz; equivale a `ui.base`.                                                      |
| `ui`          | `{ base?, content?, toggle?, reactions? }`                 |             | Clases adicionales de cada slot: `base`, `content`, `toggle`, `reactions`.                                |
| `atributos`   | `HTML`                                                     |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                               |

Snippets: `default`, `reactions`. Eventos: `toggle(expanded)`.

### Props de UIBubbleGroup

| Prop        | Tipo           | Por defecto | Descripción                                                 |
| ----------- | -------------- | ----------- | ----------------------------------------------------------- |
| `align`     | `start \| end` |             | Lado del autor: `start` o `end`; `"start"` por defecto.     |
| `class`     | `string`       |             | Clases adicionales del `<div>`.                             |
| `atributos` | `HTML`         |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz. |

Snippets: `default`.

### Props de UIButton

| Prop         | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `href`       | `string`                                                                          |             | URL de destino; pinta un `<a>`.                                                                                                                                                                                                                                                                                                            |
| `to`         | `never`                                                                           |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                                                                                                                              |
| `params`     | `never`                                                                           |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                                                                                                                             |
| `search`     | `never`                                                                           |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                                                                                                                         |
| `resolve`    | `boolean`                                                                         |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`.                                                                                                  |
| `type`       | `button \| submit \| reset`                                                       | `button`    | Comportamiento en un formulario; `"button"` por defecto, así que nunca envía sin pedirlo.                                                                                                                                                                                                                                                  |
| `disabled`   | `boolean`                                                                         | `false`     | Desactiva el botón nativo: no recibe foco ni clics.                                                                                                                                                                                                                                                                                        |
| `target`     | `_self \| _blank \| _parent \| _top`                                              |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                                                                                                                    |
| `rel`        | `string`                                                                          |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                                                                                                                             |
| `download`   | `string \| boolean`                                                               |             | Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`.                                                                                                                                                                                                                                                       |
| `pressed`    | `boolean`                                                                         |             | Estado de un conmutador: pinta `aria-pressed` (`"true"` o `"false"`) y el aspecto de activo. Sin ella, el botón no es un conmutador y no lleva `aria-pressed`.                                                                                                                                                                             |
| `variant`    | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |             | Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`; `"solid"` por defecto.                                                                                                                                                                                                                              |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"primary"` por defecto. `auto` es el acento de la superficie en la que está: el primario en la página y en una card neutra, el color de contraste sobre una card sólida (un botón claro sobre una card violeta) y la escala de una card suave. |
| `size`       | `xs \| sm \| md \| lg \| xl`                                                      |             | Tamaño del control, de `xs` a `xl`; `"md"` por defecto.                                                                                                                                                                                                                                                                                    |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                                                                                                                                                                                |
| `width`      | `auto \| full`                                                                    |             | Ancho: `auto` (el de su contenido) o `full` (el de su contenedor).                                                                                                                                                                                                                                                                         |
| `elevation`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |             | Sombra, de `none` a `2xl`.                                                                                                                                                                                                                                                                                                                 |
| `class`      | `string`                                                                          |             | Clases adicionales, fusionadas tras las de la receta: ganan en un conflicto.                                                                                                                                                                                                                                                               |
| `loading`    | `boolean`                                                                         |             | Ocupado: anuncia el estado y bloquea la activación. Conserva el texto visible.                                                                                                                                                                                                                                                             |
| `iconOnly`   | `boolean`                                                                         |             | Contenido sólo de icono: requiere un nombre accesible.                                                                                                                                                                                                                                                                                     |
| `ariaLabel`  | `string`                                                                          |             | Nombre accesible, necesario para iconOnly.                                                                                                                                                                                                                                                                                                 |
| `aria-label` | `string`                                                                          |             | Nombre accesible, alternativa a `ariaLabel`.                                                                                                                                                                                                                                                                                               |
| `atributos`  | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                                                |

Snippets: `default`. Eventos: `click(event)`.

### Props de UIButtonGroup

| Prop          | Tipo                     | Por defecto | Descripción                                                                                       |
| ------------- | ------------------------ | ----------- | ------------------------------------------------------------------------------------------------- |
| `label`       | `string`                 |             | Nombre accesible del grupo: su `aria-label`.                                                      |
| `labelledBy`  | `string`                 |             | `id` de un título visible que nombra al grupo: su `aria-labelledby`.                              |
| `orientation` | `horizontal \| vertical` |             | Dirección: `horizontal` (por defecto) o `vertical`.                                               |
| `divided`     | `boolean`                |             | Dibuja una línea entre los hijos que no tienen borde propio (`solid`, `soft`, `subtle`, `ghost`). |
| `class`       | `string`                 |             | Clases adicionales del elemento raíz, fusionadas tras las de la receta: ganan en un conflicto.    |
| `atributos`   | `HTML`                   |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                       |

Snippets: `default`.

### Props de UICalendar

| Prop             | Tipo                                                                                                            | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`           | `Mode`                                                                                                          |             | `single` (una fecha, por defecto), `range` (inicio y final) o `multiple` (cualquier número). Decide el tipo del modelo `value`.                                                                                                                                                                                                        |
| `required`       | `boolean`                                                                                                       |             | Con `single` o `multiple`, elegir de nuevo una fecha elegida no la suelta: siempre queda una.                                                                                                                                                                                                                                          |
| `min`            | `string`                                                                                                        |             | Primera fecha que se puede elegir (`YYYY-MM-DD`); las anteriores quedan con `aria-disabled` y el botón del mes anterior se detiene.                                                                                                                                                                                                    |
| `max`            | `string`                                                                                                        |             | Última fecha que se puede elegir (`YYYY-MM-DD`).                                                                                                                                                                                                                                                                                       |
| `maxDays`        | `number`                                                                                                        |             | Con `range`, los días que puede tener el rango, contando el primero y el último; un segundo clic que lo supere empieza un rango nuevo.                                                                                                                                                                                                 |
| `isDisabled`     | `(date: string) => boolean`                                                                                     |             | Fechas que no se pueden elegir además de las de `min` y `max`: recibe `YYYY-MM-DD`. Siguen siendo parada del teclado, con `aria-disabled`.                                                                                                                                                                                             |
| `today`          | `string`                                                                                                        |             | «Hoy» (`YYYY-MM-DD`): la fecha que lleva `aria-current="date"` y el mes inicial cuando no hay otro. Pásalo desde el servidor para que el HTML ya traiga el mes. Sin él, el componente nunca lee el reloj al pintar: sin mes ni fecha elegida pinta la rejilla sin fechas (`aria-busy`) y, al montar, usa la fecha local del navegador. |
| `numberOfMonths` | `1 \| 2`                                                                                                        |             | Meses que se ven a la vez, uno o dos; `1` por defecto.                                                                                                                                                                                                                                                                                 |
| `firstDay`       | `FirstWeekday`                                                                                                  |             | Primer día de la semana, de `1` (lunes) a `7` (domingo). Por defecto, el del idioma del documento (`Intl.Locale#getWeekInfo`).                                                                                                                                                                                                         |
| `outsideDays`    | `boolean`                                                                                                       |             | Muestra las fechas de los meses vecinos en las semanas de los bordes. Por defecto sí con un mes y no con dos.                                                                                                                                                                                                                          |
| `fixedWeeks`     | `boolean`                                                                                                       |             | Siempre seis semanas por mes, para que el alto no cambie al pasar de mes; `true` por defecto.                                                                                                                                                                                                                                          |
| `disabled`       | `boolean`                                                                                                       |             | Desactiva el calendario: no se elige nada ni se cambia de mes.                                                                                                                                                                                                                                                                         |
| `label`          | `string`                                                                                                        |             | Nombre accesible del calendario (`aria-label` del grupo); por defecto, el mensaje `calendar.label`.                                                                                                                                                                                                                                    |
| `labelledBy`     | `string`                                                                                                        |             | `id` de un título visible que nombra al calendario (`aria-labelledby`), en lugar de `label`.                                                                                                                                                                                                                                           |
| `id`             | `string`                                                                                                        |             | `id` del elemento raíz.                                                                                                                                                                                                                                                                                                                |
| `autofocus`      | `boolean`                                                                                                       |             | Marca la fecha que es parada de `Tab` con `autofocus`: el foco entra en ella cuando el calendario se muestra en un popover o un diálogo, como hace `<UIDatePicker>`.                                                                                                                                                                   |
| `class`          | `string`                                                                                                        |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                            |
| `model:value`    | `CalendarModel<Type>`                                                                                           | `undefined` | Modelo: enlaza una señal con `model:value`.                                                                                                                                                                                                                                                                                            |
| `model:month`    | `string`                                                                                                        | ``          | Modelo: enlaza una señal con `model:month`.                                                                                                                                                                                                                                                                                            |
| `ui`             | `{ base?, months?, month?, header?, title?, nav?, navSpacer?, navIcon?, grid?, weekday?, cell?, day?, empty? }` |             | Clases adicionales de cada slot: `base`, `months`, `month`, `header`, `title`, `nav`, `navSpacer`, `navIcon`, `grid`, `weekday`, `cell`, `day`, `empty`.                                                                                                                                                                               |

Eventos: `change(value)`.

### Props de UICard

| Prop          | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------- | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `title`       | `string`                                                                          |             | Título de la sección.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `class`       | `string`                                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `description` | `string`                                                                          |             | Descripción de la sección.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está; `"neutral"` por defecto.                                                                                                                                                                                                                                                                                                                                   |
| `ui`          | `{ base?, header?, title?, description?, actions?, body?, footer? }`              |             | Clases adicionales de cada slot: `base`, `header`, `title`, `description`, `actions`, `body`, `footer`.                                                                                                                                                                                                                                                                                                                                                                                          |
| `variant`     | `soft \| surface \| outline \| solid \| subtle \| plain \| glass`                 |             | Tratamiento visual: `surface`, `outline`, `soft`, `subtle`, `solid`, `glass` o `plain`; `"surface"` por defecto. `plain` no pinta fondo, borde ni color.                                                                                                                                                                                                                                                                                                                                         |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"lg"` por defecto.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `elevation`   | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |             | Sombra, de `none` a `2xl`; sin ella, ninguna.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `density`     | `compact \| normal \| comfortable`                                                |             | Espacio predeterminado entre el contenido y el borde.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `surface`     | `string`                                                                          |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la card es un sólido de ese color, con el texto que más contraste le da, y su contenido toma colores derivados de él. Gana a `variant` y `color`, que no pintan el fondo. Va en `--ui-surface-source`: la card se pinta como `variant="solid"` con el tono `tone-custom`. En un contenedor propio, la clase `ui-surface` con la misma variable.                                                         |
| `padding`     | `none \| sm \| md \| lg`                                                          |             | Padding explícito; gana sobre density.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `actionsWrap` | `auto \| inline \| below`                                                         |             | Dónde van las acciones del snippet `actions` respecto al título: `inline` (por defecto) a su lado, `below` siempre debajo y `auto` debajo cuando la cabecera es más estrecha que el tamaño de contenedor `card-narrow` del tema (24rem). Es CSS puro, con una container query sobre la cabecera, así que no salta al hidratar, y el orden del DOM no cambia: título, descripción y acciones. Con `auto` la cabecera no aporta ancho intrínseco a la card. Admite `ui.defaults.card.actionsWrap`. |
| `headingId`   | `string`                                                                          |             | `id` del título, que también recibe `tabindex="-1"`: sirve para llevarle el foco desde código.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `atributos`   | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Snippets: `header`, `actions`, `default`, `footer`.

### Props de UICarousel

| Prop          | Tipo                                                                        | Por defecto | Descripción                                                                                                                            |
| ------------- | --------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                                                    |             | Nombre accesible de la región (`aria-label`); por defecto, el mensaje `carousel.label`.                                                |
| `class`       | `string`                                                                    |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                            |
| `orientation` | `horizontal \| vertical`                                                    |             | Disposición: `horizontal` (por defecto) o `vertical`, con los botones al lado.                                                         |
| `loop`        | `boolean`                                                                   |             | Los botones llevan de un extremo al otro: al final, el de siguiente vuelve a la primera diapositiva. Sin duplicar nodos.               |
| `items`       | `readonly Item[]`                                                           |             | Los elementos del carrusel, uno por diapositiva, que pinta el snippet `item`. Sin ellos, los hijos son las diapositivas.               |
| `ui`          | `{ base?, viewport?, slide?, controls?, button?, indicators?, indicator? }` |             | Clases adicionales de cada slot: `base`, `viewport`, `slide`, `controls`, `button`, `indicators`, `indicator`.                         |
| `labelledBy`  | `string`                                                                    |             | `aria-labelledby` de la región, si un título visible ya la nombra; sustituye a `label`.                                                |
| `indicators`  | `boolean`                                                                   |             | Dibuja un indicador por cada posición del carrusel, que lleva a ella; el activo lleva `aria-current`.                                  |
| `buttons`     | `boolean`                                                                   | `true`      | `false` quita los botones anterior y siguiente; `true` por defecto.                                                                    |
| `perView`     | `UICarouselPerView`                                                         |             | Cuántas diapositivas caben a la vez: `1` (por defecto), `2` o `3`. Con `2` y `3`, una pantalla estrecha muestra una, y una media, dos. |
| `atributos`   | `HTML`                                                                      |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                            |

Snippets: `item(item, index)`, `default`.

### Props de UIChart

| Prop          | Tipo                                                                                                                                                                                                        | Por defecto | Descripción                                                                                                                                                                                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data`        | `readonly T[]`                                                                                                                                                                                              |             | Obligatoria. Filas de datos, una por categoría, en el orden en que se dibujan.                                                                                                                                                                                 |
| `x`           | `keyof T`                                                                                                                                                                                                   |             | Obligatoria. Propiedad de cada fila con su categoría: un texto, un número o una `Date` (que se escribe con `xFormat`, en UTC).                                                                                                                                 |
| `series`      | `readonly UIChartSeries<T>[]`                                                                                                                                                                               |             | Obligatoria. Series que se dibujan, cada una con su clave numérica, su nombre y su color opcional. Un gráfico circular usa la primera.                                                                                                                         |
| `type`        | `area \| line \| bar \| pie`                                                                                                                                                                                |             | Tipo de gráfico: `bar` (por defecto), `line`, `area` o `pie`.                                                                                                                                                                                                  |
| `stacked`     | `boolean`                                                                                                                                                                                                   |             | Apila las series de barras o áreas: las positivas hacia arriba y las negativas hacia abajo.                                                                                                                                                                    |
| `orientation` | `horizontal \| vertical`                                                                                                                                                                                    |             | Barras verticales (`vertical`, por defecto) u horizontales, con las categorías en el eje izquierdo.                                                                                                                                                            |
| `donut`       | `boolean`                                                                                                                                                                                                   |             | Con `type="pie"`, un anillo en lugar de un círculo lleno.                                                                                                                                                                                                      |
| `size`        | `sm \| md \| lg`                                                                                                                                                                                            |             | Altura del área del gráfico, de los tokens `--ui-chart-height-*`: `sm`, `md` (por defecto) o `lg`.                                                                                                                                                             |
| `min`         | `number`                                                                                                                                                                                                    |             | Mínimo del eje de valores; por defecto, el menor valor redondeado (y 0 en barras y áreas).                                                                                                                                                                     |
| `max`         | `number`                                                                                                                                                                                                    |             | Máximo del eje de valores; por defecto, el mayor valor redondeado.                                                                                                                                                                                             |
| `ticks`       | `number`                                                                                                                                                                                                    |             | Número aproximado de intervalos del eje de valores; 5 por defecto.                                                                                                                                                                                             |
| `valueFormat` | `Intl.NumberFormatOptions`                                                                                                                                                                                  |             | Formato de los valores, opciones de `Intl.NumberFormat`, como `{ style: 'currency', currency: 'EUR' }`.                                                                                                                                                        |
| `xFormat`     | `Intl.DateTimeFormatOptions \| Intl.NumberFormatOptions`                                                                                                                                                    |             | Formato de las categorías: opciones de `Intl.DateTimeFormat` si son fechas (`{ month: 'short' }`) o de `Intl.NumberFormat` si son números.                                                                                                                     |
| `legend`      | `boolean`                                                                                                                                                                                                   |             | Muestra la leyenda; por defecto, con dos series o más, y siempre en un gráfico circular.                                                                                                                                                                       |
| `grid`        | `boolean`                                                                                                                                                                                                   |             | Dibuja la rejilla de los valores; `true` por defecto.                                                                                                                                                                                                          |
| `markers`     | `boolean`                                                                                                                                                                                                   |             | Marca cada punto de las líneas; por defecto, con varias series o hasta 16 puntos.                                                                                                                                                                              |
| `table`       | `boolean`                                                                                                                                                                                                   |             | Ofrece la tabla de los datos en un `<UIDisclosure>` bajo el gráfico; `true` por defecto.                                                                                                                                                                       |
| `xLabel`      | `string`                                                                                                                                                                                                    |             | Cabecera de la columna de las categorías en la tabla; por defecto, el mensaje `chart.category`.                                                                                                                                                                |
| `label`       | `string`                                                                                                                                                                                                    |             | Nombre accesible; por defecto, un resumen con el tipo, las series, las categorías y el rango de valores.                                                                                                                                                       |
| `class`       | `string`                                                                                                                                                                                                    |             | Clases adicionales del `<figure>`; equivale a `ui.base`.                                                                                                                                                                                                       |
| `ui`          | `{ base?, frame?, yAxis?, xAxis?, tick?, plot?, svg?, grid?, baseline?, band?, bar?, area?, line?, marker?, cursor?, slice?, tooltip?, tooltipTitle?, tooltipRow?, swatch?, legend?, legendItem?, table? }` |             | Clases adicionales de cada slot: `base`, `frame`, `yAxis`, `xAxis`, `tick`, `plot`, `svg`, `grid`, `baseline`, `band`, `bar`, `area`, `line`, `marker`, `cursor`, `slice`, `tooltip`, `tooltipTitle`, `tooltipRow`, `swatch`, `legend`, `legendItem`, `table`. |

### Props de UICheckbox

| Prop          | Tipo                                        | Por defecto | Descripción                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                    |             | Obligatoria. Etiqueta visible y accesible.                                                                                                                                                                                                                                         |
| `description` | `string`                                    |             | Ayuda asociada al control.                                                                                                                                                                                                                                                         |
| `invalid`     | `boolean`                                   |             | Estado de validación.                                                                                                                                                                                                                                                              |
| `describedBy` | `string`                                    |             | Identificadores de ayuda adicionales.                                                                                                                                                                                                                                              |
| `field`       | `UIFormField<boolean \| undefined>`         |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. Admite el campo de una clave opcional (`boolean \| undefined`), que se pinta desmarcado mientras vale `undefined`. |
| `class`       | `string`                                    |             | Clases adicionales del elemento raíz (`<label>`); equivale a `ui.base`.                                                                                                                                                                                                            |
| `model`       | `boolean`                                   | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                              |
| `ui`          | `{ content?, description?, base?, input? }` |             | Clases adicionales de cada slot: `content`, `description`, `base`, `input`.                                                                                                                                                                                                        |
| `atributos`   | `HTML`                                      |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                        |

### Props de UICode

| Prop        | Tipo                                                                                      | Por defecto | Descripción                                                                                                                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant`   | `soft \| outline \| plain`                                                                |             | Tratamiento: `soft` (fondo), `outline` (borde) o `plain` (sólo la familia monoespaciada); `"soft"` por defecto.                                                                                                  |
| `color`     | `code \| primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `code` (los colores del código de UI, por defecto) o un tono del catálogo (`primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`). En `neutral` el texto es el del contexto. |
| `size`      | `xs \| sm \| md \| inherit`                                                               |             | Tamaño: `inherit` (`--ui-prose-code-size` del texto que lo rodea, por defecto), `xs`, `sm` o `md`.                                                                                                               |
| `class`     | `string`                                                                                  |             | Clases adicionales, fusionadas con Tailwind Merge: ganan a las de la receta.                                                                                                                                     |
| `atributos` | `HTML`                                                                                    |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                      |

Snippets: `default`.

### Props de UICodeBlock

| Prop              | Tipo                                                                | Por defecto | Descripción                                                                                             |
| ----------------- | ------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| `code`            | `string`                                                            |             | Texto del bloque y lo que se copia. Sin él, se copia el texto pintado.                                  |
| `html`            | `TrustedHtml`                                                       |             | Un `<pre>` ya resaltado, en lugar de pintar `code`.                                                     |
| `label`           | `string`                                                            |             | Título del bloque.                                                                                      |
| `lang`            | `string`                                                            |             | Lenguaje, junto al título.                                                                              |
| `verdict`         | `bad \| good`                                                       |             | Veredicto del ejemplo.                                                                                  |
| `verdictLabel`    | `string`                                                            |             | Texto del veredicto.                                                                                    |
| `mode`            | `code \| log`                                                       | `code`      | Presentación; `"code"` por defecto.                                                                     |
| `copy`            | `boolean`                                                           |             | Muestra el botón de copiar; por defecto, salvo en `mode="log"`.                                         |
| `copyLabel`       | `string`                                                            |             | Texto del botón de copiar.                                                                              |
| `copyAriaLabel`   | `string`                                                            |             | Nombre accesible del botón de copiar, si el texto visible no basta.                                     |
| `copiedLabel`     | `string`                                                            |             | Texto tras copiar.                                                                                      |
| `copyFailedLabel` | `string`                                                            |             | Texto si la copia falla.                                                                                |
| `uiLang`          | `string`                                                            |             | Idioma del botón de copiar y de su aviso, si no es el del documento.                                    |
| `labelLang`       | `string`                                                            |             | Idioma del título, si no es el del documento.                                                           |
| `textLang`        | `string`                                                            |             | Idioma del texto de `code`, si es lenguaje natural, como un log o un Markdown.                          |
| `class`           | `string`                                                            |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                             |
| `ui`              | `{ base?, head?, verdict?, label?, lang?, copy?, code?, content? }` |             | Clases adicionales de cada slot: `base`, `head`, `verdict`, `label`, `lang`, `copy`, `code`, `content`. |

Snippets: `default`.

### Props de UICombobox

| Prop          | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `multiple`    | `Multiple`                                                                                                                                   |             | Con `true`, el modelo es un array y cada opción se alterna.                                                                                                                                                    |
| `searchable`  | `boolean`                                                                                                                                    |             | Convierte el disparador en un campo de texto que filtra las opciones.                                                                                                                                          |
| `filter`      | `ComboboxFilter<T>`                                                                                                                          |             | Búsqueda propia, síncrona o asíncrona; por defecto, la etiqueta contiene el texto, sin distinguir acentos ni mayúsculas.                                                                                       |
| `max`         | `number`                                                                                                                                     |             | Con `multiple`, cuántas opciones se pueden elegir como mucho.                                                                                                                                                  |
| `field`       | `SelectField<ComboboxModel<T, Multiple>>`                                                                                                    |             | El campo de `useForm` (`form.field('x')`): su `id`, su `name`, su valor, `aria-invalid` y `aria-describedby`.                                                                                                  |
| `options`     | `readonly T[]`                                                                                                                               |             | Obligatoria. Las opciones, primitivos u objetos. Es reactiva: una lista nueva actualiza la lista abierta.                                                                                                      |
| `by`          | `SelectKey<T> \| ((a: T, b: T) => boolean)`                                                                                                  |             | Cómo se comparan las opciones con el valor: una clave (`by="id"`) o una función; por defecto, `Object.is`.                                                                                                     |
| `labelBy`     | `SelectKey<T> \| ((option: T) => string)`                                                                                                    |             | Etiqueta de cada opción: una clave o una función; por defecto, el texto del primitivo o `label`/`name` del objeto.                                                                                             |
| `disabledBy`  | `SelectKey<T> \| ((option: T) => boolean)`                                                                                                   |             | Qué opciones están deshabilitadas: una clave o una función; por defecto, las que tienen `disabled: true`.                                                                                                      |
| `groupBy`     | `SelectKey<T> \| ((option: T) => string \| undefined)`                                                                                       |             | Grupo de cada opción, con un encabezado por grupo: una clave (`groupBy="category"`) o una función.                                                                                                             |
| `placeholder` | `string`                                                                                                                                     |             | Texto del disparador sin valor elegido.                                                                                                                                                                        |
| `name`        | `string`                                                                                                                                     |             | `name` con el que se envía al `<form>`.                                                                                                                                                                        |
| `required`    | `boolean`                                                                                                                                    |             | Exige un valor al enviar el `<form>`.                                                                                                                                                                          |
| `disabled`    | `boolean`                                                                                                                                    |             | Deshabilita el control; no se envía con el `<form>`.                                                                                                                                                           |
| `clearable`   | `boolean`                                                                                                                                    |             | Añade un botón junto al disparador que quita la selección y devuelve el foco al disparador. Sólo se muestra mientras hay algo elegido.                                                                         |
| `clearLabel`  | `string`                                                                                                                                     |             | `aria-label` del botón de `clearable`; por defecto, `select.clear` de `ui.messages` («Quitar selección» en español).                                                                                           |
| `id`          | `string`                                                                                                                                     |             | `id` del disparador, para un `<label for>`; por defecto, el del campo o uno de `useId`.                                                                                                                        |
| `label`       | `string`                                                                                                                                     |             | `aria-label` del disparador y de la lista, sin `<label>`.                                                                                                                                                      |
| `describedBy` | `string`                                                                                                                                     |             | `aria-describedby` del disparador.                                                                                                                                                                             |
| `invalid`     | `boolean`                                                                                                                                    |             | Marca el disparador con `aria-invalid="true"`.                                                                                                                                                                 |
| `class`       | `string`                                                                                                                                     |             | Clases del elemento raíz.                                                                                                                                                                                      |
| `listClass`   | `string`                                                                                                                                     |             | Clases de la caja flotante de la lista, el contenido del `<UIPopover>`.                                                                                                                                        |
| `surface`     | `string`                                                                                                                                     |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada de la caja de la lista, el contenido del `<UIPopover>`. Va en `--ui-surface-source`. |
| `placement`   | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre la lista; `"bottom-start"` por defecto.                                                                                                                                                          |
| `offset`      | `number`                                                                                                                                     |             | Separación en píxeles entre el disparador y la lista; por defecto, 4 en `<UISelect>` y 0 en `<UICombobox>`.                                                                                                    |
| `model`       | `ComboboxModel<T, Multiple>`                                                                                                                 | `null`      | Modelo: enlaza una señal con `model`.                                                                                                                                                                          |
| `ui`          | `{ values?, chips?, chip?, loading?, empty?, base?, trigger?, value?, placeholder?, list?, group?, groupLabel?, option?, clear? }`           |             | Clases adicionales de cada slot: `values`, `chips`, `chip`, `loading`, `empty`, `base`, `trigger`, `value`, `placeholder`, `list`, `group`, `groupLabel`, `option`, `clear`.                                   |

Snippets: `option(option, state)`, `value(option)`, `group(name)`, `empty`, `loading`. Eventos: `change(value)`.

### Props de UICommandPalette

| Prop           | Tipo                                                                       | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results`      | `readonly T[]`                                                             |             | Obligatoria. Las filas de primer nivel, en orden.                                                                                                                                                                                                                                                                          |
| `status`       | `loading \| idle \| empty \| ready \| unavailable`                         |             | Estado de la búsqueda; sin él, `ready` con resultados e `idle` sin ellos.                                                                                                                                                                                                                                                  |
| `labelBy`      | `CommandPaletteKey<T> \| ((item: T) => string)`                            |             | Texto de cada fila: una clave o una función; por defecto, el primitivo o `label`/`name` del objeto.                                                                                                                                                                                                                        |
| `hrefBy`       | `CommandPaletteKey<T> \| ((item: T) => string \| undefined)`               |             | Enlace de una fila: una clave o una función. Sin él, la fila es un botón y sólo emite `choose`.                                                                                                                                                                                                                            |
| `childrenBy`   | `CommandPaletteKey<T> \| ((item: T) => readonly T[] \| undefined)`         |             | Filas anidadas bajo cada una, como las secciones de una página: una clave o una función.                                                                                                                                                                                                                                   |
| `label`        | `string`                                                                   |             | `aria-label` del diálogo y del botón que lo abre; por defecto, `commandPalette.label` de `ui.messages`.                                                                                                                                                                                                                    |
| `inputLabel`   | `string`                                                                   |             | `aria-label` del campo; por defecto, `commandPalette.input` de `ui.messages`.                                                                                                                                                                                                                                              |
| `placeholder`  | `string`                                                                   |             | Texto de ejemplo del campo; por defecto, `commandPalette.placeholder` de `ui.messages`.                                                                                                                                                                                                                                    |
| `closeLabel`   | `string`                                                                   |             | `aria-label` del botón de cierre; por defecto, `commandPalette.close` de `ui.messages`.                                                                                                                                                                                                                                    |
| `inputId`      | `string`                                                                   |             | `id` del campo.                                                                                                                                                                                                                                                                                                            |
| `inputName`    | `string`                                                                   |             | `name` del campo.                                                                                                                                                                                                                                                                                                          |
| `trigger`      | `boolean`                                                                  |             | Con `false`, no pinta el botón que abre la paleta: se abre con el modelo o con el teclado.                                                                                                                                                                                                                                 |
| `shortcut`     | `boolean`                                                                  |             | Con `false`, ni `Ctrl` o `⌘` + `K` ni `/` abren la paleta.                                                                                                                                                                                                                                                                 |
| `surface`      | `string`                                                                   |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el diálogo es un sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `class`        | `string`                                                                   |             | Clases del diálogo.                                                                                                                                                                                                                                                                                                        |
| `triggerClass` | `string`                                                                   |             | Clases del botón que abre la paleta.                                                                                                                                                                                                                                                                                       |
| `model`        | `boolean`                                                                  | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                                                                      |
| `model:query`  | `string`                                                                   | ``          | Modelo: enlaza una señal con `model:query`.                                                                                                                                                                                                                                                                                |
| `model:active` | `number`                                                                   | `0`         | Modelo: enlaza una señal con `model:active`.                                                                                                                                                                                                                                                                               |
| `ui`           | `{ trigger?, base?, field?, icon?, input?, close?, status?, list?, row? }` |             | Clases adicionales de cada slot: `trigger`, `base`, `field`, `icon`, `input`, `close`, `status`, `list`, `row`.                                                                                                                                                                                                            |

Snippets: `item(item, state)`, `trigger(modifier)`, `status(status, query)`. Eventos: `open`, `close`, `choose(item)`.

### Props de UIComposer

| Prop            | Tipo                                                                            | Por defecto | Descripción                                                                                                         |
| --------------- | ------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------- |
| `autofocus`     | `boolean`                                                                       |             | Pone el foco en el campo al cargar.                                                                                 |
| `spellcheck`    | `boolean`                                                                       |             | Corrección ortográfica del navegador; la del documento por defecto.                                                 |
| `name`          | `string`                                                                        |             | Nombre del campo en el envío del formulario.                                                                        |
| `size`          | `sm \| md \| lg`                                                                |             | Tamaño de la caja: `sm`, `md` (por defecto) o `lg`.                                                                 |
| `radius`        | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                      |             | Radio del contorno, de `none` a `full`; `"lg"` por defecto.                                                         |
| `rows`          | `number`                                                                        |             | Líneas con las que empieza el campo; `1` por defecto.                                                               |
| `maxRows`       | `number`                                                                        |             | Líneas a las que deja de crecer; a partir de ahí se desplaza. `8` por defecto.                                      |
| `submitOn`      | `enter \| mod-enter`                                                            | `enter`     | Qué tecla envía: `enter` (por defecto; `Mayús`+`Enter` salta de línea) o `mod-enter` (`Ctrl`/`Cmd`+`Enter`).        |
| `allowEmpty`    | `boolean`                                                                       | `false`     | Envía aunque no haya texto, para mensajes de sólo adjuntos; `false` por defecto.                                    |
| `clearOnSubmit` | `boolean`                                                                       | `true`      | Vacía el campo al enviar, si el formulario no es nativo (sin `action`); `true` por defecto.                         |
| `loading`       | `boolean`                                                                       | `false`     | Llega una respuesta: el botón pasa a «Detener» y no se envía hasta que acabe.                                       |
| `disabled`      | `boolean`                                                                       | `false`     | Desactiva el campo y los botones.                                                                                   |
| `placeholder`   | `string`                                                                        |             | Texto de ayuda del campo vacío.                                                                                     |
| `maxlength`     | `number`                                                                        |             | Máximo de caracteres del texto.                                                                                     |
| `minlength`     | `number`                                                                        |             | Mínimo de caracteres del texto, para el envío nativo.                                                               |
| `required`      | `boolean`                                                                       |             | El campo es obligatorio en el envío nativo.                                                                         |
| `readonly`      | `boolean`                                                                       |             | El campo se puede leer y seleccionar, pero no cambiar.                                                              |
| `label`         | `string`                                                                        |             | Nombre accesible del campo; por defecto, el mensaje `composer.label`.                                               |
| `sendLabel`     | `string`                                                                        |             | Nombre accesible del botón de enviar; por defecto, el mensaje `composer.send`.                                      |
| `stopLabel`     | `string`                                                                        |             | Nombre accesible del botón de detener; por defecto, el mensaje `composer.stop`.                                     |
| `class`         | `string`                                                                        |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                         |
| `model`         | `string`                                                                        | ``          | Modelo: enlaza una señal con `model`.                                                                               |
| `ui`            | `{ base?, field?, attachments?, input?, toolbar?, actions?, submit?, footer? }` |             | Clases adicionales de cada slot: `base`, `field`, `attachments`, `input`, `toolbar`, `actions`, `submit`, `footer`. |
| `atributos`     | `HTML`                                                                          |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                         |

Snippets: `attachments`, `actions`, `submit(state)`, `footer`. Eventos: `submit(text)`, `stop`.

### Props de UIContainer

| Prop        | Tipo                                                                    | Por defecto | Descripción                                   |
| ----------- | ----------------------------------------------------------------------- | ----------- | --------------------------------------------- |
| `as`        | `article \| aside \| div \| footer \| header \| main \| nav \| section` | `div`       | Etiqueta del elemento; `"div"` por defecto.   |
| `size`      | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                      | `xl`        | Ancho máximo; `"xl"` por defecto.             |
| `gutter`    | `none \| sm \| md \| lg`                                                | `md`        | Margen lateral; `"md"` por defecto.           |
| `id`        | `string`                                                                |             | `id` del elemento.                            |
| `ariaLabel` | `string`                                                                |             | Nombre accesible, para una región con nombre. |
| `class`     | `string`                                                                |             | Clases adicionales.                           |

Snippets: `default`.

### Props de UIContextMenu

| Prop        | Tipo                        | Por defecto | Descripción                                                                                                                                                             |
| ----------- | --------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`     | `readonly UIMenuEntry[]`    |             | Ítems y separadores, en orden: los mismos que los de `<UIMenu>`.                                                                                                        |
| `label`     | `string`                    |             | `aria-label` de la lista; por defecto, el texto `contextMenu.label` de los mensajes («Menú contextual»).                                                                |
| `disabled`  | `boolean`                   |             | Con `true`, el menú no se abre y el clic derecho conserva el del navegador.                                                                                             |
| `focusable` | `boolean`                   |             | Con `true`, la zona entra en el orden de tabulación (`tabindex="0"`) y muestra el foco, para llegar al menú con el teclado aunque su contenido no tenga nada enfocable. |
| `surface`   | `string`                    |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada de la lista; véase `UIMenu`.                  |
| `class`     | `string`                    |             | Clases adicionales de la zona; equivale a `ui.base`.                                                                                                                    |
| `model`     | `boolean`                   | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                   |
| `ui`        | `{ base?, anchor?, menu? }` |             | Clases adicionales de cada slot: `base`, `anchor`, `menu`.                                                                                                              |

Snippets: `default`, `item(item)`. Eventos: `select(item)`.

### Props de UICopyButton

| Prop          | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está, como en `<UIButton>`; `"neutral"` por defecto. |
| `size`        | `xs \| sm \| md \| lg \| xl`                                                                                                                 |             | Tamaño del control, de `xs` a `xl`; `"md"` por defecto.                                                                                                                              |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                                                                   |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                          |
| `variant`     | `soft \| surface \| outline \| solid \| ghost \| subtle`                                                                                     |             | Tratamiento visual, como el de `<UIIconButton>`; `"surface"` por defecto, `"ghost"` con `iconOnly`. Sin `solid` con `iconOnly`.                                                      |
| `value`       | `string`                                                                                                                                     |             | Obligatoria. El texto que se copia.                                                                                                                                                  |
| `label`       | `string`                                                                                                                                     |             | Texto del botón y, con `iconOnly`, su nombre accesible y su tooltip; por defecto, `copyButton.copy`.                                                                                 |
| `copiedLabel` | `string`                                                                                                                                     |             | Texto y aviso tras copiar; por defecto, `copyButton.copied`.                                                                                                                         |
| `failedLabel` | `string`                                                                                                                                     |             | Texto y aviso si la copia falla; por defecto, `copyButton.failed`.                                                                                                                   |
| `iconOnly`    | `boolean`                                                                                                                                    | `false`     | Sólo icono, con el aspecto de `<UIIconButton>`.                                                                                                                                      |
| `tooltip`     | `boolean`                                                                                                                                    | `true`      | Con `iconOnly` y `false`, sin tooltip. `true` por defecto.                                                                                                                           |
| `placement`   | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Con `iconOnly`, dónde se abre el tooltip; `"top"` por defecto.                                                                                                                       |
| `disabled`    | `boolean`                                                                                                                                    | `false`     | Desactiva el botón nativo.                                                                                                                                                           |
| `class`       | `string`                                                                                                                                     |             | Clases adicionales del botón; equivale a `ui.base`.                                                                                                                                  |
| `ui`          | `{ base?, status? }`                                                                                                                         |             | Clases adicionales de cada slot: `base`, `status`.                                                                                                                                   |
| `atributos`   | `HTML`                                                                                                                                       |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                          |

Eventos: `copy(value)`, `copyError(error)`.

### Props de UIDataTable

| Prop                | Tipo                                                                                                                                               | Por defecto | Descripción                                                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rows`              | `readonly T[]`                                                                                                                                     |             | Obligatoria. Filas de datos; con `manual`, sólo las de la página actual.                                                                                                                     |
| `columns`           | `readonly DataTableColumn<T>[]`                                                                                                                    |             | Obligatoria. Columnas correlacionadas con la fila.                                                                                                                                           |
| `rowKey`            | `TableRowKey<T>`                                                                                                                                   |             | Obligatoria. Identidad estable de cada fila: una propiedad string o number, o una función. Es el id del modelo `selected`.                                                                   |
| `caption`           | `string`                                                                                                                                           |             | Nombre visible y accesible de la tabla.                                                                                                                                                      |
| `hideCaption`       | `boolean`                                                                                                                                          |             | Oculta el título a la vista, cuando un encabezado ya lo dice; sigue nombrando la tabla.                                                                                                      |
| `density`           | `compact \| normal \| comfortable`                                                                                                                 |             | Densidad de las celdas, como en `<UITable>`.                                                                                                                                                 |
| `layout`            | `grid \| native`                                                                                                                                   |             | Distribución nativa o en cuadrícula, como en `<UITable>`.                                                                                                                                    |
| `emptyText`         | `string`                                                                                                                                           |             | Texto sin filas; con un filtro activo, por defecto, el de «ningún resultado».                                                                                                                |
| `surface`           | `string`                                                                                                                                           |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) para la tabla; véase `UITable`.                                                                      |
| `pageSize`          | `number`                                                                                                                                           | `10`        | Filas por página; `10` por defecto.                                                                                                                                                          |
| `paginate`          | `boolean`                                                                                                                                          | `true`      | Pagina las filas; `true` por defecto. Con `false`, la tabla pinta todas y no hay pie de páginas.                                                                                             |
| `selectable`        | `boolean`                                                                                                                                          |             | Añade una casilla por fila y la casilla de la cabecera, que marca las filas de la página; el modelo es `selected`.                                                                           |
| `filterable`        | `boolean`                                                                                                                                          |             | Pinta un campo de búsqueda sobre la tabla, ligado al modelo `filter`. Sin él, ata tu propio campo al modelo.                                                                                 |
| `filterLabel`       | `string`                                                                                                                                           |             | Nombre accesible del campo de filtro integrado.                                                                                                                                              |
| `filterPlaceholder` | `string`                                                                                                                                           |             | Texto de ayuda del campo de filtro integrado.                                                                                                                                                |
| `filterDelay`       | `number`                                                                                                                                           |             | Milisegundos que espera el campo integrado, tras la última tecla, antes de cambiar el modelo `filter`: `0` por defecto y `300` con `manual`, para no pedir una consulta por letra.           |
| `manual`            | `boolean`                                                                                                                                          |             | Modo servidor: la tabla no ordena, filtra ni pagina, sólo emite los modelos y pinta `rows` como llegan.                                                                                      |
| `total`             | `number`                                                                                                                                           |             | Con `manual`, el total de filas para el recuento y el número de páginas; por defecto, `rows.length`.                                                                                         |
| `loading`           | `boolean`                                                                                                                                          |             | Hay una carga en curso (con `manual`): la tabla se anuncia ocupada y la paginación ignora los clics.                                                                                         |
| `rowLabel`          | `(row: T) => string`                                                                                                                               |             | El nombre de una fila en el de su casilla («Seleccionar Ana»); por defecto, el texto de su primera columna visible.                                                                          |
| `actionsLabel`      | `string`                                                                                                                                           |             | Cabecera, sólo para lectores de pantalla, de la columna del snippet `actions`.                                                                                                               |
| `columnsLabel`      | `string`                                                                                                                                           |             | Texto del botón del menú de columnas.                                                                                                                                                        |
| `class`             | `string`                                                                                                                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                  |
| `model:sort`        | `DataTableSort<T> \| null`                                                                                                                         | `null`      | Modelo: enlaza una señal con `model:sort`.                                                                                                                                                   |
| `model:filter`      | `string`                                                                                                                                           | ``          | Modelo: enlaza una señal con `model:filter`.                                                                                                                                                 |
| `model:selected`    | `readonly DataTableRowId[]`                                                                                                                        | `[]`        | Modelo: enlaza una señal con `model:selected`.                                                                                                                                               |
| `model:page`        | `number`                                                                                                                                           | `1`         | Modelo: enlaza una señal con `model:page`.                                                                                                                                                   |
| `model:hidden`      | `readonly string[]`                                                                                                                                | `[]`        | Modelo: enlaza una señal con `model:hidden`.                                                                                                                                                 |
| `ui`                | `{ base?, toolbar?, filter?, tools?, table?, sortButton?, sortIcon?, selectLabel?, select?, columns?, column?, footer?, selection?, pagination? }` |             | Clases adicionales de cada slot: `base`, `toolbar`, `filter`, `tools`, `table`, `sortButton`, `sortIcon`, `selectLabel`, `select`, `columns`, `column`, `footer`, `selection`, `pagination`. |

Snippets: `cell-<key>(row, value)`, `header-<key>(column)`, `header(column)`, `cell(row, column, value, index)`, `actions(row, index)`, `toolbar`, `empty`, `caption`.

### Props de UIDatePicker

| Prop             | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`           | `xs \| sm \| md \| lg \| xl`                                                                                                                 |             | Alto del campo y ancho del botón, de `xs` a `xl`; `"md"` por defecto.                                                                                                                                                                    |
| `variant`        | `soft \| surface \| outline \| ghost`                                                                                                        |             | Tratamiento visual del campo: `outline` (por defecto), `surface`, `soft` o `ghost`, como en `<UIInput>`.                                                                                                                                 |
| `color`          | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |             | Color del campo, como en `<UIInput>`; `"neutral"` por defecto.                                                                                                                                                                           |
| `radius`         | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                                                                   |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                                                                              |
| `invalid`        | `boolean`                                                                                                                                    |             | Marca el campo como inválido.                                                                                                                                                                                                            |
| `describedBy`    | `string`                                                                                                                                     |             | Identificadores de los mensajes de ayuda.                                                                                                                                                                                                |
| `field`          | `UIFormField<string>`                                                                                                                        |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props.                                                                          |
| `today`          | `string`                                                                                                                                     |             | «Hoy» (`YYYY-MM-DD`) del calendario: la fecha con `aria-current="date"` y el mes en que se abre si el campo está vacío. Pásalo desde el servidor si quieres el mismo día en el HTML; sin él, el calendario usa la fecha local al montar. |
| `isDisabled`     | `(date: string) => boolean`                                                                                                                  |             | Fechas que el calendario no deja elegir, además de las de `min` y `max`: recibe `YYYY-MM-DD`. El campo nativo las acepta si se escriben.                                                                                                 |
| `numberOfMonths` | `1 \| 2`                                                                                                                                     |             | Meses que muestra el calendario, uno o dos; `1` por defecto.                                                                                                                                                                             |
| `firstDay`       | `FirstWeekday`                                                                                                                               |             | Primer día de la semana del calendario, de `1` (lunes) a `7` (domingo); por defecto, el del idioma.                                                                                                                                      |
| `placement`      | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre el calendario respecto al botón; `"bottom-end"` por defecto.                                                                                                                                                               |
| `openLabel`      | `string`                                                                                                                                     |             | Nombre accesible del botón que abre el calendario; por defecto, el mensaje `datePicker.open`.                                                                                                                                            |
| `calendarLabel`  | `string`                                                                                                                                     |             | Nombre accesible del calendario del popover; por defecto, el mensaje `datePicker.calendar`.                                                                                                                                              |
| `class`          | `string`                                                                                                                                     |             | Clases adicionales del `<input>`; equivale a `ui.input`.                                                                                                                                                                                 |
| `model`          | `string`                                                                                                                                     | ``          | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                    |
| `ui`             | `{ base?, input?, trigger?, popover? }`                                                                                                      |             | Clases adicionales de cada slot: `base`, `input`, `trigger`, `popover`.                                                                                                                                                                  |
| `atributos`      | `HTML`                                                                                                                                       |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                              |

Eventos: `change(value)`.

### Props de UIDateRange

| Prop          | Tipo                                                                                  | Por defecto | Descripción                                                                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`          | `string`                                                                              |             | `id` del `<fieldset>`. Dentro de `UIField`, pásale el `id` del snippet: el grupo toma su nombre de la etiqueta del campo (`aria-labelledby="<id>-label"`).                                                                                                                           |
| `fromLabel`   | `string`                                                                              |             | Texto de la primera fecha; por defecto, el mensaje `dateRange.from` («Desde»).                                                                                                                                                                                                       |
| `toLabel`     | `string`                                                                              |             | Texto de la última fecha; por defecto, el mensaje `dateRange.to` («Hasta»).                                                                                                                                                                                                          |
| `fromName`    | `string`                                                                              |             | `name` de la primera fecha en el formulario.                                                                                                                                                                                                                                         |
| `toName`      | `string`                                                                              |             | `name` de la última fecha en el formulario.                                                                                                                                                                                                                                          |
| `form`        | `string`                                                                              |             | `form` de las dos fechas, si el grupo no está dentro de su formulario.                                                                                                                                                                                                               |
| `required`    | `boolean`                                                                             |             | Las dos fechas son obligatorias.                                                                                                                                                                                                                                                     |
| `disabled`    | `boolean`                                                                             |             | Deshabilita el grupo entero: fechas y atajos.                                                                                                                                                                                                                                        |
| `min`         | `string`                                                                              |             | Primera fecha admitida (`YYYY-MM-DD`): el `min` de los dos campos y un límite de la validación.                                                                                                                                                                                      |
| `max`         | `string`                                                                              |             | Última fecha admitida (`YYYY-MM-DD`): el `max` de los dos campos y un límite de la validación.                                                                                                                                                                                       |
| `maxDays`     | `number`                                                                              |             | Días que puede tener el rango, contando el primero y el último: con `366` cabe un año bisiesto entero.                                                                                                                                                                               |
| `today`       | `string`                                                                              |             | «Hoy» (`YYYY-MM-DD`) para los atajos. Pásalo desde el servidor para que el HTML ya los traiga activos y coincida con la hidratación. Sin él, el componente nunca lee el reloj al pintar: los atajos esperan deshabilitados y se activan al montar, con la fecha local del navegador. |
| `presets`     | `readonly UIDateRangePreset[]`                                                        |             | Atajos en orden; por defecto «Hoy», «7 días», «Este mes» y «Mes anterior». `[]` los quita. El que coincide con el rango lleva `aria-pressed="true"`.                                                                                                                                 |
| `invalid`     | `boolean`                                                                             |             | Marca las dos fechas como inválidas, por una validación propia (por ejemplo, el `error` de `UIField`).                                                                                                                                                                               |
| `describedBy` | `string`                                                                              |             | Identificadores de ayuda de las dos fechas, como el `describedBy` de `UIField`.                                                                                                                                                                                                      |
| `class`       | `string`                                                                              |             | Clases adicionales del `<fieldset>`; equivale a `ui.base`.                                                                                                                                                                                                                           |
| `model:from`  | `string`                                                                              | ``          | Modelo: enlaza una señal con `model:from`.                                                                                                                                                                                                                                           |
| `model:to`    | `string`                                                                              | ``          | Modelo: enlaza una señal con `model:to`.                                                                                                                                                                                                                                             |
| `ui`          | `{ base?, legend?, presets?, preset?, fields?, field?, fieldLabel?, input?, error? }` |             | Clases adicionales de cada slot: `base`, `legend`, `presets`, `preset`, `fields`, `field`, `fieldLabel`, `input`, `error`.                                                                                                                                                           |
| `label`       | `string`                                                                              |             | Leyenda visible del grupo, su nombre accesible.                                                                                                                                                                                                                                      |
| `ariaLabel`   | `never`                                                                               |             | Nombre accesible del grupo sin leyenda visible: el `aria-label` del `<fieldset>`.                                                                                                                                                                                                    |

Eventos: `change(range)`.

### Props de UIDescriptionList

| Prop      | Tipo                                               | Por defecto | Descripción                                                                          |
| --------- | -------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------ |
| `items`   | `readonly UIDescriptionItem[]`                     |             | Obligatoria. Datos en orden de lectura.                                              |
| `columns` | `1 \| 2 \| 3`                                      |             | Columnas en espacios amplios; una en móvil.                                          |
| `class`   | `string`                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                          |
| `ui`      | `{ base?, item?, label?, value?, code?, detail? }` |             | Clases adicionales de cada slot: `base`, `item`, `label`, `value`, `code`, `detail`. |

### Props de UIDiff

| Prop         | Tipo                                                | Por defecto | Descripción                                                                                      |
| ------------ | --------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------ |
| `diff`       | `string`                                            |             | Obligatoria. El diff unificado, tal cual.                                                        |
| `label`      | `string`                                            |             | Obligatoria. Nombre accesible del bloque.                                                        |
| `emptyText`  | `string`                                            |             | Mensaje sin cambios.                                                                             |
| `lineLabels` | `Readonly<Partial<Record<UIDiffLineKind, string>>>` |             | Texto para lectores de pantalla ante cada tipo de línea.                                         |
| `class`      | `string`                                            |             | Clases adicionales del elemento raíz, el `<pre>` o el mensaje sin cambios; equivale a `ui.base`. |
| `ui`         | `{ base?, line?, empty? }`                          |             | Clases adicionales de cada slot: `base`, `line`, `empty`.                                        |

### Props de UIDisclosure

| Prop      | Tipo                         | Por defecto | Descripción                                                                                                                                                                                                          |
| --------- | ---------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary` | `string`                     |             | Obligatoria. Texto del elemento que lo abre.                                                                                                                                                                         |
| `open`    | `boolean`                    |             | Abierto; el lector puede cambiarlo después.                                                                                                                                                                          |
| `name`    | `string`                     |             | Nombre del grupo exclusivo del `<details>` nativo: al abrir uno, el navegador cierra los demás con el mismo `name` de la página, sin JavaScript. Sirve para componer a mano un acordeón; `<UIAccordion>` ya lo hace. |
| `class`   | `string`                     |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                          |
| `ui`      | `{ base?, summary?, body? }` |             | Clases adicionales de cada slot: `base`, `summary`, `body`.                                                                                                                                                          |

Snippets: `default`.

### Props de UIDrawer

| Prop              | Tipo                                                                    | Por defecto | Descripción                                                                                                                                                                                                                                                                                                              |
| ----------------- | ----------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `title`           | `string`                                                                |             | Obligatoria. Título visible y nombre accesible del panel.                                                                                                                                                                                                                                                                |
| `id`              | `string`                                                                |             | `id` del `<dialog>`; por defecto, uno generado.                                                                                                                                                                                                                                                                          |
| `side`            | `start \| end`                                                          | `start`     | Lado por el que entra; `"start"` por defecto.                                                                                                                                                                                                                                                                            |
| `triggerLabel`    | `string`                                                                |             | Texto del botón que abre el panel.                                                                                                                                                                                                                                                                                       |
| `closeLabel`      | `string`                                                                |             | `aria-label` del botón de cierre.                                                                                                                                                                                                                                                                                        |
| `closedBy`        | `none \| any \| closerequest`                                           | `any`       | Cómo se cierra el panel; `"any"` por defecto.                                                                                                                                                                                                                                                                            |
| `closeOnNavigate` | `boolean`                                                               | `true`      | Seguir un enlace del panel lo cierra; `true` por defecto.                                                                                                                                                                                                                                                                |
| `surface`         | `string`                                                                |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el panel es un sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `class`           | `string`                                                                |             | Clases adicionales del `<dialog>`; equivale a `ui.base`.                                                                                                                                                                                                                                                                 |
| `model`           | `boolean`                                                               | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                                                                    |
| `ui`              | `{ base?, trigger?, panel?, heading?, title?, close?, body?, footer? }` |             | Clases adicionales de cada slot: `base`, `trigger`, `panel`, `heading`, `title`, `close`, `body`, `footer`.                                                                                                                                                                                                              |

Snippets: `default`, `footer`, `trigger(id)`. Eventos: `close`.

### Props de UIEmpty

| Prop          | Tipo                                        | Por defecto | Descripción                                                                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | `string`                                    |             | Título; usa los mensajes de UI por defecto.                                                                                                                                                                                                                                                                 |
| `description` | `string`                                    |             | Ayuda para continuar.                                                                                                                                                                                                                                                                                       |
| `layout`      | `inline \| panel`                           |             | Disposición: dentro del contenido (`inline`, por defecto) o como panel (`panel`).                                                                                                                                                                                                                           |
| `surface`     | `string`                                    |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el estado vacío es un sólido de ese color, con el texto que más contraste le da, también con `layout="inline"`. Va en `--ui-surface-source`, con la clase `ui-surface`. `layout="panel"` es una superficie neutra. |
| `class`       | `string`                                    |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                 |
| `ui`          | `{ base?, title?, description?, actions? }` |             | Clases adicionales de cada slot: `base`, `title`, `description`, `actions`.                                                                                                                                                                                                                                 |

Snippets: `default`, `title`, `actions`.

### Props de UIField

| Prop          | Tipo                                                              | Por defecto | Descripción                                                                                                   |
| ------------- | ----------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                                          |             | Obligatoria. Etiqueta visible.                                                                                |
| `description` | `string`                                                          |             | Descripción del campo.                                                                                        |
| `hint`        | `string`                                                          |             | Ayuda adicional, conservada al mostrar un error.                                                              |
| `counter`     | `string \| number`                                                |             | Contador presentado por la aplicación.                                                                        |
| `error`       | `string`                                                          |             | Mensaje de validación; gana al de `field`.                                                                    |
| `required`    | `boolean`                                                         |             | Indicación visual de obligatoriedad.                                                                          |
| `class`       | `string`                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                   |
| `id`          | `string`                                                          |             | ID del control. ID del control; sin él, el de `field`.                                                        |
| `field`       | `UIFormField<unknown>`                                            |             | El campo de `useForm` (`form.field('x')`): su `id`, si no hay `id`, y su mensaje de error, si no hay `error`. |
| `ui`          | `{ base?, label?, description?, error?, meta?, hint?, counter? }` |             | Clases adicionales de cada slot: `base`, `label`, `description`, `error`, `meta`, `hint`, `counter`.          |

Snippets: `default(id, describedBy)`.

### Props de UIFieldGroup

| Prop          | Tipo                                                | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                        |
| ------------- | --------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `legend`      | `string`                                            |             | Título del grupo; convierte la raíz en un `<fieldset>` con su `<legend>`. El snippet `legend` lo sustituye.                                                                                                                                                                                                                        |
| `description` | `string`                                            |             | Texto de ayuda bajo la leyenda; en un `<fieldset>` se enlaza con `aria-describedby`.                                                                                                                                                                                                                                               |
| `hideLegend`  | `boolean`                                           |             | Oculta visualmente la leyenda; sigue nombrando el grupo para las tecnologías de apoyo.                                                                                                                                                                                                                                             |
| `columns`     | `1 \| 2`                                            |             | Columnas de la rejilla de campos desde `sm`: `1` o `2`; un hijo ocupa las dos con `sm:col-span-2`. `"1"` por defecto.                                                                                                                                                                                                              |
| `gap`         | `sm \| md \| lg`                                    |             | Separación entre la cabecera, los campos y el pie: `sm`, `md` o `lg`; `"md"` por defecto.                                                                                                                                                                                                                                          |
| `divided`     | `boolean`                                           |             | Filas de ajustes: el grupo anula el relleno del cuerpo de la `<UICard>` que lo contiene para llegar a sus bordes, y cada hijo pasa a ser una fila con ese mismo relleno (`--card-padding`) y una línea entre filas. Úsalo como cuerpo de una card con relleno (no `padding="none"`), normalmente con la leyenda oculta o sin ella. |
| `disabled`    | `boolean`                                           |             | Desactiva todos los controles del grupo: la raíz pasa a ser un `<fieldset disabled>`, con o sin leyenda.                                                                                                                                                                                                                           |
| `class`       | `string`                                            |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                        |
| `ui`          | `{ base?, legend?, description?, items?, footer? }` |             | Clases adicionales de cada slot: `base`, `legend`, `description`, `items`, `footer`.                                                                                                                                                                                                                                               |
| `atributos`   | `HTML`                                              |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                                        |

Snippets: `default`, `footer`, `legend`.

### Props de UIFooter

| Prop          | Tipo                                                                                                                          | Por defecto | Descripción                                                                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brand`       | `UIBrand`                                                                                                                     |             | Marca; el snippet `brand` la sustituye.                                                                                                                                |
| `description` | `string`                                                                                                                      |             | Texto bajo la marca; el snippet `about` lo sustituye.                                                                                                                  |
| `groups`      | `readonly UIFooterGroup[]`                                                                                                    |             | Columnas de enlaces.                                                                                                                                                   |
| `items`       | `readonly UIFooterItem[]`                                                                                                     |             | Fila de enlaces, sin columnas.                                                                                                                                         |
| `label`       | `string`                                                                                                                      |             | `aria-label` de la navegación.                                                                                                                                         |
| `size`        | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                                                                            | `2xl`       | Ancho máximo del contenido, como en `<UIContainer>`; `"2xl"` por defecto, el de `<UIPage>`.                                                                            |
| `gutter`      | `none \| sm \| md \| lg`                                                                                                      | `md`        | Margen lateral del contenido, como en `<UIContainer>`; `"md"` por defecto. `"none"` deja el margen a las clases de `ui.inner`.                                         |
| `class`       | `string`                                                                                                                      |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                            |
| `ui`          | `{ base?, inner?, about?, actions?, groups?, title?, groupDescription?, list?, link?, icon?, legal?, legalText?, legalNav? }` |             | Clases adicionales de cada slot: `base`, `inner`, `about`, `actions`, `groups`, `title`, `groupDescription`, `list`, `link`, `icon`, `legal`, `legalText`, `legalNav`. |
| `atributos`   | `HTML`                                                                                                                        |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                            |

Snippets: `brand`, `about`, `actions`, `legal`, `icon(item)`.

### Props de UIHeader

| Prop        | Tipo                                                               | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `brand`     | `UIBrand`                                                          |             | Marca; el snippet `brand` la sustituye.                                                                                                                                                                                                                                                                                                                                                                                  |
| `items`     | `readonly UIHeaderItem[]`                                          |             | Enlaces principales; el snippet `nav` los sustituye en pantallas anchas.                                                                                                                                                                                                                                                                                                                                                 |
| `current`   | `string`                                                           |             | Ruta actual, para marcar el enlace con `aria-current="page"`.                                                                                                                                                                                                                                                                                                                                                            |
| `label`     | `string`                                                           |             | `aria-label` de la navegación.                                                                                                                                                                                                                                                                                                                                                                                           |
| `menuLabel` | `string`                                                           |             | `aria-label` del botón del menú en pantallas estrechas.                                                                                                                                                                                                                                                                                                                                                                  |
| `sticky`    | `boolean`                                                          | `true`      | Se queda fija arriba al desplazarse; `true` por defecto.                                                                                                                                                                                                                                                                                                                                                                 |
| `size`      | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                 | `2xl`       | Ancho máximo del contenido, como en `<UIContainer>`; `"2xl"` por defecto, el de `<UIPage>`.                                                                                                                                                                                                                                                                                                                              |
| `gutter`    | `none \| sm \| md \| lg`                                           | `md`        | Margen lateral del contenido, como en `<UIContainer>`; `"md"` por defecto. `"none"` deja el margen a las clases de `ui.bar`.                                                                                                                                                                                                                                                                                             |
| `surface`   | `string`                                                           |             | Superficie de un color cualquiera (un color CSS: `#0f172a`, `oklch(…)`, `var(--marca)`): la barra y el menú pasan a ser un sólido de ese color, con el texto que más contraste le da, y sus enlaces, botones y campos toman colores derivados de él. Sin ella la barra pinta la superficie de su contexto (la de la página) y el menú es una superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `class`     | `string`                                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                                                                                                              |
| `ui`        | `{ base?, bar?, nav?, link?, actions?, toggle?, menu?, menuNav? }` |             | Clases adicionales de cada slot: `base`, `bar`, `nav`, `link`, `actions`, `toggle`, `menu`, `menuNav`.                                                                                                                                                                                                                                                                                                                   |
| `atributos` | `HTML`                                                             |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                                                                                                                              |

Snippets: `brand`, `nav`, `actions`, `menu`, `icon(item, menu)`.

### Props de UIHint

| Prop        | Tipo                                                                                                                                         | Por defecto | Descripción                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------- |
| `text`      | `string`                                                                                                                                     |             | El texto de la ayuda; o el snippet `default`, para un contenido con formato.          |
| `label`     | `string`                                                                                                                                     |             | Nombre accesible del botón; por defecto, el texto `hint.label` de los mensajes de UI. |
| `placement` | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre la ayuda respecto al icono; `"top"` por defecto.                        |
| `id`        | `string`                                                                                                                                     |             | `id` del botón; por defecto, uno de `useId`.                                          |
| `class`     | `string`                                                                                                                                     |             | Clases adicionales del botón; equivale a `ui.base`.                                   |
| `ui`        | `{ base?, icon?, tooltip? }`                                                                                                                 |             | Clases adicionales de cada slot: `base`, `icon`, `tooltip`.                           |

Snippets: `default`.

### Props de UIHoverCard

| Prop           | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre respecto al disparador; `"bottom"` por defecto.                                                                                               |
| `offset`       | `number`                                                                                                                                     |             | Separación en píxeles entre el disparador y la tarjeta; `8` por defecto.                                                                                    |
| `openDelay`    | `number`                                                                                                                                     |             | Milisegundos que el puntero espera sobre el disparador antes de abrir. Por defecto, el token `--ui-hover-card-open-delay` (`700ms`).                        |
| `closeDelay`   | `number`                                                                                                                                     |             | Milisegundos antes de cerrar cuando el puntero y el foco se han ido. Por defecto, el token `--ui-hover-card-close-delay` (`300ms`).                         |
| `label`        | `string`                                                                                                                                     |             | Nombre accesible de la tarjeta: la pone como un grupo (`role="group"`) con ese `aria-label`. Sin él, no tiene rol.                                          |
| `surface`      | `string`                                                                                                                                     |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada de la tarjeta; véase `UIPopover`. |
| `class`        | `string`                                                                                                                                     |             | Clases del contenido, el elemento con `popover`; equivale a `ui.base`.                                                                                      |
| `triggerClass` | `string`                                                                                                                                     |             | Clases del `<button>` disparador que pinta Meeko; se suman a `ui.trigger`.                                                                                  |
| `triggerId`    | `string`                                                                                                                                     |             | `id` del disparador; por defecto, uno de `useId`. Con el snippet `anchor`, el `id` que lleva.                                                               |
| `model`        | `boolean`                                                                                                                                    | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                       |
| `ui`           | `{ base?, trigger? }`                                                                                                                        |             | Clases adicionales de cada slot: `base`, `trigger`.                                                                                                         |

Snippets: `default`, `trigger`, `anchor(trigger)`. Eventos: `toggle(event)`.

### Props de UIIconButton

| Prop         | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`       | `string`                                                                                                                                     |             | URL de destino; pinta un `<a>`.                                                                                                                                                                                                           |
| `to`         | `never`                                                                                                                                      |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                             |
| `params`     | `never`                                                                                                                                      |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                            |
| `search`     | `never`                                                                                                                                      |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                        |
| `resolve`    | `boolean`                                                                                                                                    |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`. |
| `type`       | `button \| submit \| reset`                                                                                                                  | `button`    | Comportamiento en un formulario; `"button"` por defecto, así que nunca envía sin pedirlo.                                                                                                                                                 |
| `disabled`   | `boolean`                                                                                                                                    | `false`     | Desactiva el botón nativo: no recibe foco ni clics.                                                                                                                                                                                       |
| `target`     | `_self \| _blank \| _parent \| _top`                                                                                                         |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                   |
| `rel`        | `string`                                                                                                                                     |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                            |
| `download`   | `string \| boolean`                                                                                                                          |             | Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`.                                                                                                                                                      |
| `pressed`    | `boolean`                                                                                                                                    |             | Estado de un conmutador: pinta `aria-pressed` (`"true"` o `"false"`) y el aspecto de activo. Sin ella, el botón no es un conmutador y no lleva `aria-pressed`.                                                                            |
| `variant`    | `soft \| surface \| outline \| solid \| ghost \| subtle`                                                                                     |             | Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle` o `ghost`; `"ghost"` por defecto.                                                                                                                                     |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está, como en `<UIButton>`; `"neutral"` por defecto.                                                      |
| `size`       | `xs \| sm \| md \| lg \| xl`                                                                                                                 |             | Tamaño del control, de `xs` a `xl`; `"md"` por defecto.                                                                                                                                                                                   |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                                                                   |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                                                                               |
| `elevation`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                                                                                  |             | Sombra, de `none` a `2xl`.                                                                                                                                                                                                                |
| `label`      | `string`                                                                                                                                     |             | Obligatoria. Nombre accesible del botón y texto de su tooltip. Obligatorio: el icono no se lee.                                                                                                                                           |
| `aria-label` | `never`                                                                                                                                      |             | El nombre accesible es `label`.                                                                                                                                                                                                           |
| `icon`       | `UIIconName \| (string & {})`                                                                                                                |             | Nombre de un icono del paquete o trazo `d` de un `<path>` de 16 por 16; sin ella, el snippet `default`.                                                                                                                                   |
| `tooltip`    | `boolean`                                                                                                                                    | `true`      | Con `false`, sin tooltip: el nombre accesible sigue siendo `label`. `true` por defecto.                                                                                                                                                   |
| `placement`  | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre el tooltip; `"top"` por defecto.                                                                                                                                                                                            |
| `loading`    | `boolean`                                                                                                                                    |             | Ocupado: cambia el icono por el spinner, anuncia `aria-busy` y bloquea la activación sin quitarle el foco.                                                                                                                                |
| `class`      | `string`                                                                                                                                     |             | Clases adicionales del botón o del enlace; equivale a `ui.base`.                                                                                                                                                                          |
| `ui`         | `{ base?, icon?, tooltip? }`                                                                                                                 |             | Clases adicionales de cada slot: `base`, `icon`, `tooltip`.                                                                                                                                                                               |
| `atributos`  | `HTML`                                                                                                                                       |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                               |

Snippets: `default`. Eventos: `click(event)`.

### Props de UIInput

| Prop          | Tipo                                                                                                     | Por defecto | Descripción                                                                                                                                                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`        | `xs \| sm \| md \| lg \| xl`                                                                             |             | Alto y relleno del control, de `xs` a `xl`, sobre los tokens `--ui-control-*`; `"md"` por defecto.                                                                                                                                                                                              |
| `type`        | `number \| search \| time \| text \| month \| email \| password \| url \| tel \| date \| datetime-local` | `text`      | Tipo nativo del campo. Con `number`, `time` y `month`, el modelo sigue siendo el texto del control (`'42'`, `'09:30'`, `'2026-11'`, o `''` vacío o a medio escribir), como el `model` de un `<input>`: conviértelo donde lo uses. `min`, `max`, `step` e `inputmode` son los atributos nativos. |
| `variant`     | `soft \| surface \| outline \| ghost`                                                                    |             | Tratamiento visual: `outline` (el campo de siempre), `surface`, `soft` o `ghost` (sólo la línea inferior); `"outline"` por defecto.                                                                                                                                                             |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                        |             | Color del fondo y del texto: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está el campo; `"neutral"` por defecto. El borde sigue siendo el de los controles de su contexto.                                         |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                               |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                                                                                                                                     |
| `invalid`     | `boolean`                                                                                                |             | Marca el campo como inválido.                                                                                                                                                                                                                                                                   |
| `describedBy` | `string`                                                                                                 |             | Identificadores de los mensajes de ayuda.                                                                                                                                                                                                                                                       |
| `field`       | `UIFormField<string>`                                                                                    |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props.                                                                                                                                 |
| `reveal`      | `boolean`                                                                                                |             | Con `type="password"`, un botón (`type="button"`, con `aria-pressed`) al final del campo que lo cambia entre contraseña y texto. Espera invisible hasta hidratar. Con otro `type` no hace nada.                                                                                                 |
| `showLabel`   | `string`                                                                                                 |             | Nombre accesible del botón de `reveal` con la contraseña oculta; por defecto, el mensaje `input.show`.                                                                                                                                                                                          |
| `hideLabel`   | `string`                                                                                                 |             | Nombre accesible del botón de `reveal` con la contraseña a la vista; por defecto, el mensaje `input.hide`.                                                                                                                                                                                      |
| `class`       | `string`                                                                                                 |             | Clases adicionales del `<input>`.                                                                                                                                                                                                                                                               |
| `model`       | `string`                                                                                                 | ``          | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                                           |
| `atributos`   | `HTML`                                                                                                   |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                     |

### Props de UIInputGroup

| Prop        | Tipo                                                       | Por defecto | Descripción                                                                                 |
| ----------- | ---------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `size`      | `xs \| sm \| md \| lg \| xl`                               |             | Tamaño de los complementos, de `xs` a `xl`; `"md"` por defecto. Usa el mismo en el control. |
| `radius`    | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full` |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                 |
| `class`     | `string`                                                   |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                 |
| `ui`        | `{ base?, top?, start?, control?, end?, bottom? }`         |             | Clases adicionales de cada slot: `base`, `top`, `start`, `control`, `end`, `bottom`.        |
| `atributos` | `HTML`                                                     |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                 |

Snippets: `default`, `start`, `end`, `top`, `bottom`.

### Props de UIInputOTP

| Prop          | Tipo                                                            | Por defecto | Descripción                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pattern`     | `string`                                                        |             | Expresión regular de un solo carácter del código (`[A-Z0-9]`), que sustituye a la de `type`. También es el `pattern` nativo del campo: `length` caracteres que la cumplen. Si no es una expresión válida se usa `type`. |
| `class`       | `string`                                                        |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                             |
| `invalid`     | `boolean`                                                       |             | Marca el código como inválido: `aria-invalid` y los bordes de peligro.                                                                                                                                                  |
| `type`        | `numeric \| alphanumeric`                                       |             | De qué se compone el código: `numeric` (cifras, con el teclado numérico) o `alphanumeric` (letras y cifras); `"numeric"` por defecto. Lo que no encaja se descarta al escribir y al pegar.                              |
| `size`        | `sm \| md \| lg`                                                |             | Tamaño de las casillas: `sm`, `md` o `lg`, sobre las alturas de control; `"md"` por defecto.                                                                                                                            |
| `length`      | `number`                                                        |             | Número de casillas del código; `6` por defecto, o la suma de `groups` si sólo se da ésta.                                                                                                                               |
| `model:value` | `string`                                                        | ``          | Modelo: enlaza una señal con `model:value`.                                                                                                                                                                             |
| `ui`          | `{ base?, groups?, group?, separator?, slot?, caret?, input? }` |             | Clases adicionales de cada slot: `base`, `groups`, `group`, `separator`, `slot`, `caret`, `input`.                                                                                                                      |
| `describedBy` | `string`                                                        |             | Identificadores de los mensajes de ayuda (`aria-describedby`).                                                                                                                                                          |
| `field`       | `UIFormField<string>`                                           |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props.                                                         |
| `groups`      | `readonly number[]`                                             |             | Tamaños de los grupos de casillas, con una línea entre ellos (`[3, 3]` para `123–456`). Lo que la lista no cubre forma un último grupo; sin ella, un solo grupo.                                                        |
| `atributos`   | `HTML`                                                          |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                             |

Eventos: `complete(value)`.

### Props de UIItem

| Prop           | Tipo                                                                                                  | Por defecto | Descripción                                                                                                                                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`         | `string`                                                                                              |             | URL de destino.                                                                                                                                                                                                                                      |
| `to`           | `never`                                                                                               |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                                        |
| `params`       | `never`                                                                                               |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                                       |
| `search`       | `never`                                                                                               |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                                   |
| `resolve`      | `boolean`                                                                                             |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`.            |
| `type`         | `button`                                                                                              |             | Con `"button"`, el título es un `<button type="button">` que se extiende sobre la fila y emite `click`: una lista de la que se elige una fila. Excluye `href` y `to`.                                                                                |
| `target`       | `_self \| _blank \| _parent \| _top`                                                                  |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                              |
| `rel`          | `string`                                                                                              |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                                       |
| `download`     | `string \| boolean`                                                                                   |             | Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`.                                                                                                                                                                 |
| `title`        | `string`                                                                                              |             | Texto principal de la fila; con `href`, `to` o `type="button"`, el del enlace o el botón. El snippet `title` lo sustituye.                                                                                                                           |
| `description`  | `string`                                                                                              |             | Texto de apoyo, bajo el título. El snippet `description` lo sustituye.                                                                                                                                                                               |
| `variant`      | `muted \| default \| outline`                                                                         |             | Tratamiento: `default`, sin fondo ni borde, `outline`, con borde, o `muted`, con un fondo discreto; `"default"` por defecto.                                                                                                                         |
| `size`         | `sm \| md \| lg`                                                                                      |             | Tamaño: `sm` (compacto), `md` o `lg`, la fila holgada de una lista editorial; `"md"` por defecto.                                                                                                                                                    |
| `orientation`  | `split \| row`                                                                                        |             | Disposición del texto: `row`, en una columna, o `split`, el título a la izquierda y la descripción, el contenido libre y el pie a la derecha desde `sm`; `"row"` por defecto.                                                                        |
| `mediaVariant` | `default \| icon \| plain \| avatar`                                                                  |             | Aspecto del medio: `default`, una caja del tamaño de `size` en texto atenuado; `plain`, a su tamaño y en el color del texto; `icon`, un chip cuadrado con borde, para un número o un icono, o `avatar`, un recorte redondo; `"default"` por defecto. |
| `selected`     | `boolean`                                                                                             |             | Marca la fila como la elegida, con el fondo de la selección. Con `href` o `to` el enlace lleva `aria-current="true"`, y con `type="button"` el botón lleva `aria-pressed`; sin la prop, ninguno de los dos.                                          |
| `color`        | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                     |             | Color de la selección: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`. Sin él, una fila elegida usa el fondo neutro de la selección.                                                                             |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6`                                                                               |             | Nivel del encabezado (`2` a `6`) del título, para que cada fila aparezca en la lista de encabezados. Sin él, el título es un `<p>`: elige el nivel que sigue al de la sección donde está la lista.                                                   |
| `as`           | `article \| div \| li`                                                                                |             | Elemento de la fila: `div`, `li` o `article`; `"div"` por defecto. Dentro de un `<UIItemGroup>` o de un `<ul>` propio, `li`.                                                                                                                         |
| `class`        | `string`                                                                                              |             | Clases adicionales de la fila; equivale a `ui.base`.                                                                                                                                                                                                 |
| `ui`           | `{ base?, media?, content?, header?, title?, link?, meta?, description?, extra?, footer?, actions? }` |             | Clases adicionales de cada slot: `base`, `media`, `content`, `header`, `title`, `link`, `meta`, `description`, `extra`, `footer`, `actions`.                                                                                                         |
| `atributos`    | `HTML`                                                                                                |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                          |

Snippets: `media`, `title`, `meta`, `description`, `default`, `footer`, `actions`. Eventos: `click(event)`.

### Props de UIItemGroup

| Prop        | Tipo                        | Por defecto | Descripción                                                                                                                                                                          |
| ----------- | --------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `layout`    | `divided \| card \| spaced` |             | Disposición: `divided`, filas separadas por líneas, `card`, dentro de una caja con borde, o `spaced`, con un hueco; `"divided"` por defecto.                                         |
| `columns`   | `1 \| 2 \| 3`               |             | Columnas de la rejilla: `1`, `2` desde `md`, o `3`, dos desde `md` y tres desde `lg`; `1` por defecto. En `divided` cada celda abre con su línea. Pensado para `divided` y `spaced`. |
| `bordered`  | `boolean`                   |             | Añade una línea encima de la primera fila y otra debajo de la última, para una lista entre secciones. Pensado para `divided` y `spaced`.                                             |
| `flush`     | `boolean`                   |             | Quita el relleno lateral de las filas (`--ui-item-padding-x: 0`): su texto se alinea con el de alrededor, y las líneas siguen yendo de borde a borde.                                |
| `as`        | `ol \| ul`                  |             | Elemento de la lista: `ul` u `ol`, cuando el orden de las filas importa; `"ul"` por defecto.                                                                                         |
| `label`     | `string`                    |             | Nombre accesible de la lista (`aria-label`). Sin él, nómbrala con `aria-labelledby` si hay un encabezado visible.                                                                    |
| `class`     | `string`                    |             | Clases adicionales de la lista.                                                                                                                                                      |
| `atributos` | `HTML`                      |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                          |

Snippets: `default`.

### Props de UIKbd

| Prop        | Tipo                          | Por defecto | Descripción                                                                                 |
| ----------- | ----------------------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `class`     | `string`                      |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                 |
| `size`      | `sm \| md`                    |             | Tamaño del texto: `sm` o `md`; `"md"` por defecto.                                          |
| `keys`      | `readonly string[]`           |             | Las teclas de una combinación, por ejemplo `['⌘', 'K']`. Sustituyen al snippet por defecto. |
| `ui`        | `{ base?, key?, separator? }` |             | Clases adicionales de cada slot: `base`, `key`, `separator`.                                |
| `separator` | `string`                      |             | Texto entre las teclas de una combinación; `"+"` por defecto.                               |

Snippets: `default`.

### Props de UILayoutAuth

| Prop        | Tipo                                                                                                    | Por defecto | Descripción                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `class`     | `string`                                                                                                |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                      |
| `align`     | `start \| center`                                                                                       | `center`    | Alineación del texto de la marca, el encabezado y el pie: `start` o `center`; `"center"` por defecto.                                            |
| `width`     | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                                                      |             | Ancho máximo de la columna del formulario, el de `<UIContainer>`; sin él, `--ui-layout-auth-width` (26rem).                                      |
| `layout`    | `split \| centered`                                                                                     | `centered`  | Disposición: `centered` (el formulario en la ventana) o `split` (dos mitades desde `desktop`, con el snippet `aside`); `"centered"` por defecto. |
| `ui`        | `{ base?, skip?, body?, column?, header?, main?, panel?, brand?, heading?, content?, footer?, aside? }` |             | Clases adicionales de cada slot: `base`, `skip`, `body`, `column`, `header`, `main`, `panel`, `brand`, `heading`, `content`, `footer`, `aside`.  |
| `variant`   | `card \| plain`                                                                                         | `plain`     | Superficie del formulario: `plain` o `card` (una tarjeta sobre un fondo tenue, con el pie fuera); `"plain"` por defecto.                         |
| `gutter`    | `none \| sm \| md \| lg`                                                                                | `md`        | Margen lateral mínimo, el de `<UIContainer>`; `"md"` por defecto.                                                                                |
| `asideSide` | `start \| end`                                                                                          | `end`       | Lado del panel `aside` con `layout="split"`: `start` o `end`; `"end"` por defecto. Sólo cambia las columnas, no el orden del documento.          |
| `mainId`    | `string`                                                                                                | `contenido` | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto.                                                                    |
| `mainLang`  | `string`                                                                                                |             | Idioma del contenido de `<main>`, cuando no es el del documento.                                                                                 |
| `skipLabel` | `string`                                                                                                |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento.                                          |
| `atributos` | `HTML`                                                                                                  |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                      |

Snippets: `header`, `brand`, `heading`, `default`, `footer`, `aside`.

### Props de UILayoutBlog

| Prop          | Tipo                                                                                             | Por defecto | Descripción                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `class`       | `string`                                                                                         |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                              |
| `width`       | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                                               | `md`        | Ancho de la columna de lectura, el de `<UIContainer>`; `"md"` (48rem) por defecto.                                                       |
| `as`          | `article \| div`                                                                                 | `article`   | Elemento que envuelve el encabezado y el cuerpo: `article` para una entrada, `div` para un listado; `"article"` por defecto.             |
| `ui`          | `{ base?, skip?, header?, main?, footer?, body?, article?, heading?, content?, aside?, after? }` |             | Clases adicionales de cada slot: `base`, `skip`, `header`, `main`, `footer`, `body`, `article`, `heading`, `content`, `aside`, `after`.  |
| `gutter`      | `none \| sm \| md \| lg`                                                                         | `md`        | Margen lateral mínimo, el de `<UIContainer>`; `"md"` por defecto.                                                                        |
| `sticky`      | `boolean`                                                                                        | `true`      | La zona `header` se queda arriba al desplazarse; `true` por defecto.                                                                     |
| `asideSide`   | `start \| end`                                                                                   | `end`       | Lado de la columna lateral (snippet `aside`): `start` o `end`; `"end"` por defecto. Por debajo del punto de ruptura `desktop` se oculta. |
| `mainId`      | `string`                                                                                         |             | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto.                                                            |
| `mainLang`    | `string`                                                                                         |             | Idioma del contenido de `<main>`, cuando no es el del documento.                                                                         |
| `skipLabel`   | `string`                                                                                         |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento.                                  |
| `headingSpan` | `content \| full`                                                                                | `content`   | Ancho del encabezado: `content` (la columna de lectura) o `full` (también sobre la lateral); `"content"` por defecto.                    |
| `atributos`   | `HTML`                                                                                           |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                              |

Snippets: `header`, `heading`, `default`, `aside`, `after`, `footer`.

### Props de UILayoutChat

| Prop        | Tipo                                                          | Por defecto | Descripción                                                                                                                               |
| ----------- | ------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `embedded`  | `boolean`                                                     | `false`     | Llena a su padre (`h-full`) en vez de la ventana, con la zona de mensajes como `<section>` y sin enlace para saltar; `false` por defecto. |
| `width`     | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`            | `md`        | Ancho de lectura de los mensajes y de la caja de envío, el de `<UIContainer>`; `"md"` por defecto.                                        |
| `gutter`    | `none \| sm \| md \| lg`                                      | `md`        | Margen lateral mínimo de los mensajes y de la caja de envío, el de `<UIContainer>`; `"md"` por defecto.                                   |
| `sidebarId` | `string`                                                      |             | `id` de la `<UISidebar>` de la zona `sidebar`: la barra superior pinta, en una pantalla estrecha, el botón que abre su panel.             |
| `menuLabel` | `string`                                                      |             | Nombre accesible del botón de `sidebarId`; por defecto, `sidebar.open` de los mensajes.                                                   |
| `label`     | `string`                                                      |             | Nombre accesible de la zona de mensajes con `embedded` (la `<section>`); sin ella no tiene nombre.                                        |
| `mainId`    | `string`                                                      | `contenido` | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto. Sin efecto con `embedded`.                                  |
| `mainLang`  | `string`                                                      |             | Idioma de la zona de mensajes, cuando no es el del documento.                                                                             |
| `skipLabel` | `string`                                                      |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento.                                   |
| `class`     | `string`                                                      |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                               |
| `ui`        | `{ base?, skip?, column?, header?, menu?, main?, composer? }` |             | Clases adicionales de cada slot: `base`, `skip`, `column`, `header`, `menu`, `main`, `composer`.                                          |
| `atributos` | `HTML`                                                        |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                               |

Snippets: `sidebar`, `header`, `default`, `composer`.

### Props de UILayoutDashboard

| Prop        | Tipo                                                         | Por defecto | Descripción                                                                                                                   |
| ----------- | ------------------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `scroll`    | `main \| page`                                               |             | Qué se desplaza: `"page"` (por defecto) o `"main"` (sólo se desplaza `<main>`).                                               |
| `width`     | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`           | `full`      | Ancho máximo del contenido, el de `<UIContainer>`; `"full"` por defecto.                                                      |
| `gutter`    | `none \| sm \| md \| lg`                                     | `md`        | Margen lateral del contenido, el de `<UIContainer>`; `"md"` por defecto.                                                      |
| `flush`     | `boolean`                                                    |             | Sin margen lateral ni relleno vertical, y con el contenido a toda la altura disponible; `false` por defecto.                  |
| `sidebarId` | `string`                                                     |             | `id` de la `<UISidebar>` de la zona `sidebar`: la barra superior pinta, en una pantalla estrecha, el botón que abre su panel. |
| `menuLabel` | `string`                                                     |             | Nombre accesible del botón de `sidebarId`; por defecto, `sidebar.open` de los mensajes.                                       |
| `mainId`    | `string`                                                     | `contenido` | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto.                                                 |
| `mainLang`  | `string`                                                     |             | Idioma del contenido de `<main>`, cuando no es el del documento.                                                              |
| `skipLabel` | `string`                                                     |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento.                       |
| `class`     | `string`                                                     |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                   |
| `ui`        | `{ base?, skip?, column?, header?, menu?, main?, content? }` |             | Clases adicionales de cada slot: `base`, `skip`, `column`, `header`, `menu`, `main`, `content`.                               |
| `atributos` | `HTML`                                                       |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                   |

Snippets: `sidebar`, `header`, `default`.

### Props de UILayoutDefault

| Prop        | Tipo                                               | Por defecto | Descripción                                                                                             |
| ----------- | -------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| `mainId`    | `string`                                           | `contenido` | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto.                           |
| `mainLang`  | `string`                                           |             | Idioma del contenido de `<main>`, cuando no es el del documento.                                        |
| `skipLabel` | `string`                                           |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. |
| `class`     | `string`                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                             |
| `ui`        | `{ base?, skip?, header?, body?, main?, footer? }` |             | Clases adicionales de cada slot: `base`, `skip`, `header`, `body`, `main`, `footer`.                    |
| `atributos` | `HTML`                                             |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                             |

Snippets: `header`, `sidebar`, `default`, `footer`.

### Props de UILayoutLanding

| Prop        | Tipo                                        | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                     |
| ----------- | ------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sticky`    | `boolean`                                   | `true`      | La zona `header` se queda arriba al desplazarse; `true` por defecto.                                                                                                                                                                                                                                                            |
| `overlay`   | `boolean`                                   | `false`     | La cabecera no ocupa sitio y queda, transparente y sin borde, encima del principio del contenido; `false` por defecto. La primera sección reserva su alto con `offsetHeader` de `<UISection>`; sobre un hero oscuro, `<UIHeader data-theme="dark">` da el texto claro. Con `sticky` es fija y recupera su fondo al desplazarse. |
| `mainId`    | `string`                                    | `contenido` | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto.                                                                                                                                                                                                                                                   |
| `mainLang`  | `string`                                    |             | Idioma del contenido de `<main>`, cuando no es el del documento.                                                                                                                                                                                                                                                                |
| `skipLabel` | `string`                                    |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento.                                                                                                                                                                                                                         |
| `class`     | `string`                                    |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                     |
| `ui`        | `{ base?, skip?, header?, main?, footer? }` |             | Clases adicionales de cada slot: `base`, `skip`, `header`, `main`, `footer`.                                                                                                                                                                                                                                                    |
| `atributos` | `HTML`                                      |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                                     |

Snippets: `header`, `default`, `footer`.

### Props de UILink

| Prop        | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                |
| ----------- | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `href`      | `string`                                                                          |             | URL de destino.                                                                                                                                                                                                                                                                                                                            |
| `to`        | `never`                                                                           |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                                                                                                                              |
| `params`    | `never`                                                                           |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                                                                                                                             |
| `search`    | `never`                                                                           |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                                                                                                                         |
| `resolve`   | `boolean`                                                                         |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`.                                                                                                  |
| `target`    | `_self \| _blank \| _parent \| _top`                                              |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                                                                                                                    |
| `rel`       | `string`                                                                          |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                                                                                                                             |
| `download`  | `string \| boolean`                                                               |             | Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`.                                                                                                                                                                                                                                                       |
| `variant`   | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |             | Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`; `"solid"` por defecto.                                                                                                                                                                                                                              |
| `color`     | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"primary"` por defecto. `auto` es el acento de la superficie en la que está: el primario en la página y en una card neutra, el color de contraste sobre una card sólida (un botón claro sobre una card violeta) y la escala de una card suave. |
| `size`      | `xs \| sm \| md \| lg \| xl`                                                      |             | Tamaño del control, de `xs` a `xl`; `"md"` por defecto.                                                                                                                                                                                                                                                                                    |
| `radius`    | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                                                                                                                                                                                |
| `width`     | `auto \| full`                                                                    |             | Ancho: `auto` (el de su contenido) o `full` (el de su contenedor).                                                                                                                                                                                                                                                                         |
| `elevation` | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |             | Sombra, de `none` a `2xl`.                                                                                                                                                                                                                                                                                                                 |
| `class`     | `string`                                                                          |             | Clases adicionales, fusionadas tras las de la receta: ganan en un conflicto.                                                                                                                                                                                                                                                               |
| `ariaLabel` | `string`                                                                          |             | Nombre accesible cuando el contenido visible no basta; equivale a `aria-label`.                                                                                                                                                                                                                                                            |
| `atributos` | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                                                |

Snippets: `default`. Eventos: `click(event)`.

### Props de UILinkCard

| Prop          | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`        | `string`                                                                          |             | URL de destino.                                                                                                                                                                                                                                                                         |
| `to`          | `never`                                                                           |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                                                                           |
| `params`      | `never`                                                                           |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                                                                          |
| `search`      | `never`                                                                           |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                                                                      |
| `resolve`     | `boolean`                                                                         |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`.                                               |
| `target`      | `_self \| _blank \| _parent \| _top`                                              |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                                                                 |
| `rel`         | `string`                                                                          |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                                                                          |
| `download`    | `string \| boolean`                                                               |             | Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`.                                                                                                                                                                                                    |
| `variant`     | `soft \| surface \| outline \| solid \| subtle \| plain \| glass`                 |             | Tratamiento visual, como en `<UICard>`; `"surface"` por defecto.                                                                                                                                                                                                                        |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color, como en `<UICard>` (también `auto`); `"neutral"` por defecto.                                                                                                                                                                                                                    |
| `surface`     | `string`                                                                          |             | Color de fondo cualquiera (un color CSS), como `surface` en `<UICard>`: la card es un sólido de ese color (`variant="solid"` con el tono `tone-custom`, de `--ui-tone-source`), con el texto que más contraste le da y un tono más intenso bajo el puntero. Gana a `variant` y `color`. |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"lg"` por defecto.                                                                                                                                                                                                                             |
| `elevation`   | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |             | Sombra, de `none` a `2xl`.                                                                                                                                                                                                                                                              |
| `title`       | `string`                                                                          |             | Obligatoria. Texto principal de la card.                                                                                                                                                                                                                                                |
| `description` | `string`                                                                          |             | Texto de apoyo, bajo el título.                                                                                                                                                                                                                                                         |
| `class`       | `string`                                                                          |             | Clases adicionales del `<a>`; equivale a `ui.base`.                                                                                                                                                                                                                                     |
| `ui`          | `{ base?, title?, description?, content? }`                                       |             | Clases adicionales de cada slot: `base`, `title`, `description`, `content`.                                                                                                                                                                                                             |
| `atributos`   | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                             |

Snippets: `default`. Eventos: `click(event)`.

### Props de UILocaleSuggestion

| Prop        | Tipo                                               | Por defecto | Descripción                                                                                                                                                                                                                                                                                                              |
| ----------- | -------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`     | `readonly UILocaleItem[]`                          |             | Obligatoria. Idiomas.                                                                                                                                                                                                                                                                                                    |
| `suggested` | `string`                                           |             | Código del idioma que se ofrece; por defecto, el primero que no es el actual.                                                                                                                                                                                                                                            |
| `label`     | `string`                                           |             | `aria-label` del aviso.                                                                                                                                                                                                                                                                                                  |
| `message`   | `string`                                           |             | Texto del aviso.                                                                                                                                                                                                                                                                                                         |
| `goLabel`   | `string`                                           |             | Texto del enlace.                                                                                                                                                                                                                                                                                                        |
| `stayLabel` | `string`                                           |             | Texto del botón para quedarse.                                                                                                                                                                                                                                                                                           |
| `surface`   | `string`                                           |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el aviso es un sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `class`     | `string`                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                              |
| `ui`        | `{ base?, icon?, message?, actions?, go?, stay? }` |             | Clases adicionales de cada slot: `base`, `icon`, `message`, `actions`, `go`, `stay`.                                                                                                                                                                                                                                     |

Eventos: `stay`.

### Props de UILocaleSwitcher

| Prop    | Tipo                      | Por defecto | Descripción                                                 |
| ------- | ------------------------- | ----------- | ----------------------------------------------------------- |
| `items` | `readonly UILocaleItem[]` |             | Obligatoria. Idiomas.                                       |
| `label` | `string`                  |             | `aria-label` de la navegación.                              |
| `class` | `string`                  |             | Clases adicionales del elemento raíz; equivale a `ui.base`. |
| `ui`    | `{ base?, link? }`        |             | Clases adicionales de cada slot: `base`, `link`.            |

### Props de UIMarkdownEditor

| Prop          | Tipo                                                                                                                 | Por defecto | Descripción                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                                                                                             |             | Obligatoria. Nombre accesible y etiqueta visible del editor.                                                                                                  |
| `id`          | `string`                                                                                                             |             | `id` del área de texto del modo código.                                                                                                                       |
| `readonly`    | `boolean`                                                                                                            |             | Se puede leer y seleccionar, pero no cambiar.                                                                                                                 |
| `disabled`    | `boolean`                                                                                                            |             | Como `readonly`, y además se ve deshabilitado.                                                                                                                |
| `describedBy` | `string`                                                                                                             |             | `id` del texto que describe el editor, como el de `<UIField>`.                                                                                                |
| `placeholder` | `string`                                                                                                             |             | Texto del documento vacío, si no se quiere el de `ui.messages`.                                                                                               |
| `class`       | `string`                                                                                                             |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                   |
| `model`       | `string`                                                                                                             | ``          | Modelo: enlaza una señal con `model`.                                                                                                                         |
| `model:mode`  | `UIMarkdownEditorMode`                                                                                               | `visual`    | Modelo: enlaza una señal con `model:mode`.                                                                                                                    |
| `ui`          | `{ base?, bar?, label?, tools?, modes?, mode?, notice?, surface?, marker?, markerText?, markerLine?, host?, code? }` |             | Clases adicionales de cada slot: `base`, `bar`, `label`, `tools`, `modes`, `mode`, `notice`, `surface`, `marker`, `markerText`, `markerLine`, `host`, `code`. |

Snippets: `tools`.

### Props de UIMarker

| Prop        | Tipo                              | Por defecto | Descripción                                                                                    |
| ----------- | --------------------------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| `variant`   | `border \| default \| separator`  |             | Tratamiento visual: `default`, `border` o `separator`; `"default"` por defecto.                |
| `label`     | `string`                          |             | Texto del marcador, si no se usa el snippet por defecto.                                       |
| `icon`      | `UIIconName \| (string & {})`     |             | Nombre de un icono del paquete o trazo `d` de un `<path>` de 16 por 16; decorativo.            |
| `status`    | `boolean`                         |             | Marcador vivo: `role="status"`, para que un cambio de su texto se anuncie sin quitar el foco.  |
| `indicator` | `dots \| spinner`                 |             | Indicador animado y decorativo tras el texto: tres puntos o un `<UISpinner>`. Sin él, ninguno. |
| `class`     | `string`                          |             | Clases adicionales de la raíz; equivale a `ui.base`.                                           |
| `ui`        | `{ base?, icon?, label?, dots? }` |             | Clases adicionales de cada slot: `base`, `icon`, `label`, `dots`.                              |
| `atributos` | `HTML`                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                    |

Snippets: `default`, `icon`.

### Props de UIMenu

| Prop           | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model`        | `boolean`                                                                                                                                    | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                                     |
| `ui`           | `{ base?, trigger?, chevron?, item?, icon?, label?, shortcut?, separator? }`                                                                 |             | Clases adicionales de cada slot: `base`, `trigger`, `chevron`, `item`, `icon`, `label`, `shortcut`, `separator`.                                                                                                                                                                          |
| `items`        | `readonly UIMenuEntry[]`                                                                                                                     |             | Ítems y separadores, en orden; los del snippet `default` van detrás.                                                                                                                                                                                                                      |
| `triggerLabel` | `string`                                                                                                                                     |             | Texto del botón disparador, seguido de un chevron.                                                                                                                                                                                                                                        |
| `ariaLabel`    | `string`                                                                                                                                     |             | Nombre accesible del disparador. Sin `triggerLabel` ni snippet `trigger`, por defecto el texto `menu.trigger` de los mensajes («Más acciones»).                                                                                                                                           |
| `label`        | `string`                                                                                                                                     |             | `aria-label` de la lista. Sin ella, el menú se nombra con su disparador.                                                                                                                                                                                                                  |
| `variant`      | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                                                                             |             | Tratamiento del disparador, el de `<UIButton>`: `"surface"` por defecto, `"ghost"` en el de sólo icono.                                                                                                                                                                                   |
| `color`        | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |             | Color del disparador, el de `<UIButton>`; `"neutral"` por defecto.                                                                                                                                                                                                                        |
| `size`         | `xs \| sm \| md \| lg \| xl`                                                                                                                 |             | Tamaño del disparador; `"md"` por defecto.                                                                                                                                                                                                                                                |
| `disabled`     | `boolean`                                                                                                                                    |             | Desactiva el disparador.                                                                                                                                                                                                                                                                  |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre respecto al disparador; `"bottom-start"` por defecto.                                                                                                                                                                                                                       |
| `offset`       | `number`                                                                                                                                     |             | Separación en píxeles entre el disparador y la lista; `4` por defecto.                                                                                                                                                                                                                    |
| `triggerId`    | `string`                                                                                                                                     |             | `id` del disparador; por defecto, uno de `useId`. Con el snippet `anchor`, el `id` que lleva.                                                                                                                                                                                             |
| `surface`      | `string`                                                                                                                                     |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada de la lista. Va en `--ui-surface-source`; véase `UIPopover`. Los ítems `danger` y `auto` toman la escala del tono, que no cambia con ella: úsala con `neutral`. |
| `class`        | `string`                                                                                                                                     |             | Clases adicionales de la lista, el elemento con `popover`; equivale a `ui.base`.                                                                                                                                                                                                          |

Snippets: `default`, `trigger`, `anchor(trigger)`, `item(item)`. Eventos: `select(item)`.

### Props de UIMenubar

| Prop            | Tipo                                                                                                                                           | Por defecto | Descripción                                                                                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `menus`         | `readonly UIMenubarMenu[]`                                                                                                                     |             | Obligatoria. Los menús de la barra, en orden.                                                                                                                                             |
| `label`         | `string`                                                                                                                                       |             | `aria-label` de la barra; por defecto el texto `menubar.label` de los mensajes («Menú de la aplicación»).                                                                                 |
| `class`         | `string`                                                                                                                                       |             | Clases adicionales de la barra; equivale a `ui.base`.                                                                                                                                     |
| `model:checked` | `MenubarChecked`                                                                                                                               | `{}`        | Modelo: enlaza una señal con `model:checked`.                                                                                                                                             |
| `model:radio`   | `MenubarRadio`                                                                                                                                 | `{}`        | Modelo: enlaza una señal con `model:radio`.                                                                                                                                               |
| `ui`            | `{ base?, wrapper?, trigger?, menu?, submenu?, item?, icon?, label?, shortcut?, separator?, group?, groupLabel?, indicator?, dot?, chevron? }` |             | Clases adicionales de cada slot: `base`, `wrapper`, `trigger`, `menu`, `submenu`, `item`, `icon`, `label`, `shortcut`, `separator`, `group`, `groupLabel`, `indicator`, `dot`, `chevron`. |

Eventos: `select(item)`.

### Props de UIMessage

| Prop         | Tipo                                                                                       | Por defecto | Descripción                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `align`      | `start \| end`                                                                             |             | Lado del autor: `start` o `end`; `"start"` por defecto.                                                                          |
| `author`     | `string`                                                                                   |             | Nombre del autor: se ve en la cabecera, da las iniciales del avatar y nombra el artículo.                                        |
| `avatar`     | `string`                                                                                   |             | URL de la foto del avatar; sin ella, las iniciales de `author`.                                                                  |
| `time`       | `string \| Date`                                                                           |             | Fecha y hora del mensaje, en ISO 8601 (`2026-12-04T14:03:00Z`) o un `Date`.                                                      |
| `timeFormat` | `time \| datetime \| relative \| date`                                                     | `time`      | Cómo se escribe `time`: `time` (por defecto), `date`, `datetime` o `relative` («hace 5 minutos»; se calcula al hidratar).        |
| `timeZone`   | `string`                                                                                   |             | Zona horaria IANA con la que se escribe `time` (`Europe/Madrid`); sin ella, UTC en el servidor y la del navegador al hidratar.   |
| `status`     | `sending \| sent \| delivered \| read \| failed`                                           |             | Estado de entrega, para el propio mensaje: `sending`, `sent`, `delivered`, `read` o `failed`. Se escribe en el pie.              |
| `continued`  | `boolean`                                                                                  |             | Mensaje que sigue a otro del mismo autor: sin avatar (deja su hueco) y con la cabecera sólo para los lectores de pantalla.       |
| `label`      | `string`                                                                                   |             | Nombre accesible del artículo cuando no hay `author`.                                                                            |
| `class`      | `string`                                                                                   |             | Clases adicionales del `<article>`; equivale a `ui.base`.                                                                        |
| `ui`         | `{ base?, avatar?, body?, header?, author?, time?, content?, footer?, status?, actions? }` |             | Clases adicionales de cada slot: `base`, `avatar`, `body`, `header`, `author`, `time`, `content`, `footer`, `status`, `actions`. |
| `atributos`  | `HTML`                                                                                     |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                      |

Snippets: `default`, `avatar`, `header`, `footer`, `actions`.

### Props de UIMessageScroller

| Prop          | Tipo                                                                                       | Por defecto | Descripción                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`       | `readonly Item[]`                                                                          |             | Los mensajes, que pinta el snippet `item`. Sin ellos, los hijos del snippet por defecto son los mensajes.                                                                                               |
| `by`          | `string \| ((item: Item, index: number) => string \| number)`                              |             | Qué hace de clave de cada elemento: el nombre de una propiedad (`"id"` por defecto) o una función que la devuelve.                                                                                      |
| `position`    | `start \| end`                                                                             |             | Dónde empieza: `end` (por defecto), en el último mensaje, con una caja `column-reverse` que lo logra sin JavaScript; o `start`, en el primero.                                                          |
| `maxHeight`   | `none \| sm \| md \| lg \| xl`                                                             |             | Alto máximo de la escala de tokens de `UIScrollArea`: `sm`, `md`, `lg`, `xl` o `none`, que llena a su contenedor (`h-full`: necesita que éste tenga alto) o toma el de una clase; `"none"` por defecto. |
| `label`       | `string`                                                                                   |             | Nombre accesible del registro (`aria-label`); por defecto, el mensaje `messageScroller.label`.                                                                                                          |
| `labelledBy`  | `string`                                                                                   |             | `aria-labelledby` del registro, si un título visible ya lo nombra; sustituye a `label`.                                                                                                                 |
| `loading`     | `boolean`                                                                                  |             | Hay un historial que cargar: se está pidiendo. Pausa el evento `top`, muestra un indicador y silencia el anuncio de lo que se inserta.                                                                  |
| `hasMore`     | `boolean`                                                                                  |             | `false` si ya no hay mensajes más antiguos: deja de emitir `top`; `true` por defecto.                                                                                                                   |
| `counter`     | `boolean`                                                                                  | `true`      | Cuenta los mensajes que llegan mientras el lector está arriba y la muestra en el botón «Ir al final»; `true` por defecto.                                                                               |
| `class`       | `string`                                                                                   |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                             |
| `model:atEnd` | `boolean`                                                                                  | `true`      | Modelo: enlaza una señal con `model:atEnd`.                                                                                                                                                             |
| `ui`          | `{ base?, scroller?, list?, sentinel?, controls?, button?, count?, loading?, indicator? }` |             | Clases adicionales de cada slot: `base`, `scroller`, `list`, `sentinel`, `controls`, `button`, `count`, `loading`, `indicator`.                                                                         |
| `atributos`   | `HTML`                                                                                     |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                             |

Snippets: `item(item, index)`, `default`. Eventos: `top`.

### Props de UIModal

| Prop              | Tipo                                                                | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`           | `string`                                                            |             | Obligatoria. Nombre accesible del diálogo.                                                                                                                                                                                                                                                                                 |
| `description`     | `string`                                                            |             | Descripción asociada mediante `aria-describedby`.                                                                                                                                                                                                                                                                          |
| `size`            | `sm \| md \| lg`                                                    |             | Ancho máximo del diálogo; `md` por defecto.                                                                                                                                                                                                                                                                                |
| `closeOnEscape`   | `boolean`                                                           |             | Permite descartar con Escape; `true` por defecto.                                                                                                                                                                                                                                                                          |
| `closeOnBackdrop` | `boolean`                                                           |             | Permite descartar con un clic en el fondo; `true` por defecto.                                                                                                                                                                                                                                                             |
| `closeButton`     | `boolean`                                                           |             | Muestra el botón de cierre; `true` por defecto.                                                                                                                                                                                                                                                                            |
| `closeLabel`      | `string`                                                            |             | Nombre accesible del botón de cierre; usa los mensajes de UI por defecto.                                                                                                                                                                                                                                                  |
| `surface`         | `string`                                                            |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el diálogo es un sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `class`           | `string`                                                            |             | Clases adicionales del `<dialog>`; equivale a `ui.base`.                                                                                                                                                                                                                                                                   |
| `model`           | `boolean`                                                           | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                                                                      |
| `ui`              | `{ base?, heading?, title?, description?, close?, body?, footer? }` |             | Clases adicionales de cada slot: `base`, `heading`, `title`, `description`, `close`, `body`, `footer`.                                                                                                                                                                                                                     |

Snippets: `default`, `footer`. Eventos: `dismiss(reason)`.

### Props de UINavigationMenu

| Prop          | Tipo                                                                                                     | Por defecto | Descripción                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`       | `readonly UINavigationMenuItem[]`                                                                        |             | Obligatoria. Los elementos de la barra: enlaces y paneles, en orden.                                                                             |
| `label`       | `string`                                                                                                 |             | `aria-label` de la navegación; por defecto el texto `navigationMenu.label` de los mensajes («Navegación principal»).                             |
| `current`     | `string`                                                                                                 |             | Ruta actual, para marcar con `aria-current="page"` los enlaces con `href` que coinciden con ella. Los de `to` siguen a la ruta activa.           |
| `openOnHover` | `boolean`                                                                                                |             | Abre el panel al señalar su botón con el ratón, tras `delay`, y lo cierra al salir, tras `closeDelay`, si no se pulsó.                           |
| `delay`       | `number`                                                                                                 |             | Milisegundos que espera `openOnHover` antes de abrir; `150` por defecto.                                                                         |
| `closeDelay`  | `number`                                                                                                 |             | Milisegundos que espera `openOnHover` antes de cerrar, para cruzar el hueco hasta el panel; `200` por defecto.                                   |
| `class`       | `string`                                                                                                 |             | Clases adicionales del `<nav>`; equivale a `ui.base`. Con `<UIHeader>`, `max-tablet:hidden` la oculta en una pantalla estrecha.                  |
| `ui`          | `{ base?, list?, item?, link?, trigger?, chevron?, panel?, grid?, entry?, icon?, title?, description? }` |             | Clases adicionales de cada slot: `base`, `list`, `item`, `link`, `trigger`, `chevron`, `panel`, `grid`, `entry`, `icon`, `title`, `description`. |

Snippets: `panel(item)`.

### Props de UINavigationTabs

| Prop      | Tipo                              | Por defecto | Descripción                                                                                       |
| --------- | --------------------------------- | ----------- | ------------------------------------------------------------------------------------------------- |
| `items`   | `readonly UINavigationTabsItem[]` |             | Obligatoria. Enlaces.                                                                             |
| `layout`  | `underline \| segmented`          |             | Disposición: una fila subrayada (`underline`, por defecto) o un control segmentado (`segmented`). |
| `current` | `string`                          |             | Ruta actual, para marcar el enlace con `aria-current="page"`.                                     |
| `label`   | `string`                          |             | `aria-label` de la navegación.                                                                    |
| `class`   | `string`                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                       |
| `ui`      | `{ base?, link?, indicator? }`    |             | Clases adicionales de cada slot: `base`, `link`, `indicator`.                                     |

Eventos: `select(event, item)`.

### Props de UINavigationTree

| Prop            | Tipo                                                                            | Por defecto | Descripción                                                                                                          |
| --------------- | ------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------- |
| `groups`        | `readonly UINavigationTreeGroup[]`                                              |             | Obligatoria. Grupos de enlaces.                                                                                      |
| `current`       | `string`                                                                        |             | Ruta actual, para marcar el enlace con `aria-current="page"`.                                                        |
| `label`         | `string`                                                                        |             | `aria-label` de la navegación.                                                                                       |
| `collapsible`   | `boolean`                                                                       | `true`      | Los grupos se pliegan; `true` por defecto.                                                                           |
| `featuredLabel` | `string`                                                                        |             | Etiqueta de un enlace con `featured`.                                                                                |
| `emptyText`     | `string`                                                                        |             | Mensaje sin grupos; el snippet `empty` lo sustituye.                                                                 |
| `class`         | `string`                                                                        |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                          |
| `ui`            | `{ base?, group?, title?, titleText?, chevron?, list?, link?, label?, empty? }` |             | Clases adicionales de cada slot: `base`, `group`, `title`, `titleText`, `chevron`, `list`, `link`, `label`, `empty`. |

Snippets: `item(item, current)`, `icon(entry)`, `empty`.

### Props de UINumberInput

| Prop            | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`          | `xs \| sm \| md \| lg \| xl`                                                      |             | Alto del campo y lado de los botones, de `xs` a `xl`, como en `<UIInput>`; `"md"` por defecto.                                                                                        |
| `min`           | `number`                                                                          |             | Valor mínimo; desactiva «Disminuir» al alcanzarlo.                                                                                                                                    |
| `max`           | `number`                                                                          |             | Valor máximo; desactiva «Aumentar» al alcanzarlo.                                                                                                                                     |
| `step`          | `number`                                                                          | `1`         | Incremento de los botones y de las flechas del teclado, y la rejilla de valores válidos; `1` por defecto.                                                                             |
| `inputmode`     | `numeric \| decimal`                                                              | `decimal`   | Teclado virtual sugerido: `decimal` o `numeric`; `"decimal"` por defecto.                                                                                                             |
| `variant`       | `soft \| surface \| outline \| ghost`                                             |             | Tratamiento visual del campo: `outline` (por defecto), `surface`, `soft` o `ghost`, como en `<UIInput>`.                                                                              |
| `color`         | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color del campo, como en `<UIInput>`; `"neutral"` por defecto.                                                                                                                        |
| `radius`        | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                           |
| `invalid`       | `boolean`                                                                         |             | Marca el campo como inválido.                                                                                                                                                         |
| `describedBy`   | `string`                                                                          |             | Identificadores de los mensajes de ayuda.                                                                                                                                             |
| `field`         | `UIFormField<null \| number>`                                                     |             | El campo de `useForm` (`form.field('x')`): su señal, de `number \| null`, sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. |
| `decreaseLabel` | `string`                                                                          |             | Nombre accesible del botón que disminuye el valor; por defecto, el mensaje `numberInput.decrease`.                                                                                    |
| `increaseLabel` | `string`                                                                          |             | Nombre accesible del botón que aumenta el valor; por defecto, el mensaje `numberInput.increase`.                                                                                      |
| `class`         | `string`                                                                          |             | Clases adicionales del `<input>`; equivale a `ui.input`.                                                                                                                              |
| `model`         | `null \| number`                                                                  | `null`      | Modelo: enlaza una señal con `model`.                                                                                                                                                 |
| `ui`            | `{ base?, input?, stepper?, button? }`                                            |             | Clases adicionales de cada slot: `base`, `input`, `stepper`, `button`.                                                                                                                |
| `atributos`     | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                           |

### Props de UIPage

| Prop        | Tipo                                                               | Por defecto | Descripción                                                                                             |
| ----------- | ------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------- |
| `layout`    | `docs \| dashboard \| landing`                                     | `docs`      | Reparto de las columnas: `docs`, `dashboard` o `landing`.                                               |
| `mainId`    | `string`                                                           | `contenido` | `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto.                           |
| `mainLang`  | `string`                                                           |             | Idioma del contenido de `<main>`, cuando no es el del documento.                                        |
| `skipLabel` | `string`                                                           |             | Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. |
| `class`     | `string`                                                           |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                             |
| `ui`        | `{ base?, skip?, notices?, bar?, body?, sidebar?, main?, aside? }` |             | Clases adicionales de cada slot: `base`, `skip`, `notices`, `bar`, `body`, `sidebar`, `main`, `aside`.  |
| `atributos` | `HTML`                                                             |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                             |

Snippets: `default`, `header`, `notices`, `bar`, `sidebar`, `aside`, `footer`.

### Props de UIPageHeader

| Prop          | Tipo                                                     | Por defecto | Descripción                                                                                |
| ------------- | -------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------ |
| `title`       | `string`                                                 |             | Título de la página; puede sustituirse por el snippet `title`.                             |
| `headingId`   | `string`                                                 |             | Identificador del título, para enlazarlo con aria-labelledby.                              |
| `description` | `string`                                                 |             | Texto bajo el título.                                                                      |
| `layout`      | `docs \| dashboard \| landing`                           | `docs`      | Disposición de la página, que fija el tamaño del título y el borde; `"docs"` por defecto.  |
| `class`       | `string`                                                 |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                |
| `ui`          | `{ base?, row?, text?, title?, description?, actions? }` |             | Clases adicionales de cada slot: `base`, `row`, `text`, `title`, `description`, `actions`. |

Snippets: `default`, `title`, `breadcrumb`, `actions`.

### Props de UIPageNavigation

| Prop            | Tipo                                     | Por defecto | Descripción                                                               |
| --------------- | ---------------------------------------- | ----------- | ------------------------------------------------------------------------- |
| `previous`      | `UINavigationLink`                       |             | Página anterior.                                                          |
| `next`          | `UINavigationLink`                       |             | Página siguiente.                                                         |
| `label`         | `string`                                 |             | `aria-label` de la navegación.                                            |
| `previousLabel` | `string`                                 |             | Texto sobre el enlace anterior.                                           |
| `nextLabel`     | `string`                                 |             | Texto sobre el enlace siguiente.                                          |
| `class`         | `string`                                 |             | Clases adicionales del elemento raíz; equivale a `ui.base`.               |
| `ui`            | `{ base?, link?, hint?, label?, icon? }` |             | Clases adicionales de cada slot: `base`, `link`, `hint`, `label`, `icon`. |

### Props de UIPagination

| Prop            | Tipo                                                                          | Por defecto | Descripción                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `shown`         | `number`                                                                      |             | Elementos visibles.                                                                                                                                                                              |
| `total`         | `number`                                                                      |             | Total de elementos.                                                                                                                                                                              |
| `countText`     | `string`                                                                      |             | Texto del recuento, ya formateado; gana sobre `shown` y `total`.                                                                                                                                 |
| `hasMore`       | `boolean`                                                                     |             | Hay más que cargar; por defecto, si `shown` es menor que `total`.                                                                                                                                |
| `busy`          | `boolean`                                                                     |             | Hay una carga en curso: la acción (o, en el modo numerado, cada página y control) se anuncia ocupada con `aria-disabled`, conserva el foco e ignora los clics.                                   |
| `moreLink`      | `UILinkTarget`                                                                |             | Destino de la acción, si es un enlace.                                                                                                                                                           |
| `loadMoreLabel` | `string`                                                                      |             | Texto de la acción.                                                                                                                                                                              |
| `loadingLabel`  | `string`                                                                      |             | Texto de la acción con `busy`.                                                                                                                                                                   |
| `pageCount`     | `number`                                                                      |             | Número de páginas; activa el modo numerado. Sin él, con `pageSize`, se calcula de `total`.                                                                                                       |
| `pageSize`      | `number`                                                                      |             | Elementos por página; activa el modo numerado. Con `total`, da el número de páginas y el recuento «11–20 de 57».                                                                                 |
| `siblings`      | `number`                                                                      |             | Modo numerado: páginas vecinas de la actual a cada lado, antes de una elipsis. Por defecto, `1`.                                                                                                 |
| `edges`         | `boolean`                                                                     |             | Modo numerado: añade los controles de la primera y la última página.                                                                                                                             |
| `pageLink`      | `(page: number) => UILinkTarget`                                              |             | Modo numerado: el destino de cada página. Con él, las páginas son enlaces (`href` o `to` con `params` y `search`), que navegan sin JavaScript; sin él, son botones que cambian el modelo `page`. |
| `disabled`      | `boolean`                                                                     |             | Modo numerado: deshabilita las páginas y los controles.                                                                                                                                          |
| `label`         | `string`                                                                      |             | `aria-label` de la navegación.                                                                                                                                                                   |
| `class`         | `string`                                                                      |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                      |
| `model:page`    | `number`                                                                      | `1`         | Modelo: enlaza una señal con `model:page`.                                                                                                                                                       |
| `ui`            | `{ base?, count?, action?, list?, item?, page?, control?, icon?, ellipsis? }` |             | Clases adicionales de cada slot: `base`, `count`, `action`, `list`, `item`, `page`, `control`, `icon`, `ellipsis`.                                                                               |

Snippets: `default`. Eventos: `loadMore`, `change(page)`.

### Props de UIPopover

| Prop           | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`         | `auto \| manual \| hint`                                                                                                                     |             | `"auto"` (por defecto), `"manual"` o `"hint"`; véase {@link PopoverMode}.                                                                                                                                                                                                                                            |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre respecto al disparador; `"bottom-start"` por defecto.                                                                                                                                                                                                                                                  |
| `offset`       | `number`                                                                                                                                     |             | Separación en píxeles entre el disparador y el contenido; `0` por defecto.                                                                                                                                                                                                                                           |
| `role`         | `dialog \| menu \| tooltip`                                                                                                                  |             | Patrón ARIA del contenido; con `mode="hint"`, `"tooltip"` por defecto.                                                                                                                                                                                                                                               |
| `label`        | `string`                                                                                                                                     |             | `aria-label` del contenido. Sin ella, un menú o un diálogo se nombran con el disparador.                                                                                                                                                                                                                             |
| `surface`      | `string`                                                                                                                                     |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada: el contenido es un sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de él. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `class`        | `string`                                                                                                                                     |             | Clases del contenido, el elemento con `popover`.                                                                                                                                                                                                                                                                     |
| `triggerClass` | `string`                                                                                                                                     |             | Clases del `<button>` disparador que pinta Meeko.                                                                                                                                                                                                                                                                    |
| `triggerId`    | `string`                                                                                                                                     |             | `id` del disparador; por defecto, uno de `useId`. Con un disparador propio, el `id` que lleva.                                                                                                                                                                                                                       |
| `matchWidth`   | `boolean`                                                                                                                                    |             | Con `true`, el contenido mide al menos lo que el disparador (`anchor-size(width)`).                                                                                                                                                                                                                                  |
| `delay`        | `number`                                                                                                                                     |             | Con `mode="hint"`, milisegundos que el puntero espera sobre el disparador antes de abrir; `300` por defecto.                                                                                                                                                                                                         |
| `closeDelay`   | `number`                                                                                                                                     |             | Con `mode="hint"`, milisegundos antes de cerrar al salir el puntero; `150` por defecto.                                                                                                                                                                                                                              |
| `model`        | `boolean`                                                                                                                                    | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                                                                |

Snippets: `default`, `trigger`, `anchor(trigger)`. Eventos: `toggle(event)`.

### Props de UIProgress

| Prop              | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`           | `string`                                                                          |             | Clases adicionales de la pista; equivale a `ui.base`.                                                                                                           |
| `aria-label`      | `string`                                                                          |             | Nombre accesible de la barra; usa `aria-labelledby` si hay una etiqueta visible.                                                                                |
| `aria-labelledby` | `string`                                                                          |             | Identificador del elemento que nombra la barra.                                                                                                                 |
| `aria-valuetext`  | `string`                                                                          |             | Texto legible del progreso, por ejemplo «3 de 10 archivos».                                                                                                     |
| `value`           | `number`                                                                          |             | Progreso actual, entre 0 y `max` (se acota a ese rango). Sin valor, o con uno que no es finito, la barra es indeterminada.                                      |
| `color`           | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está); `"primary"` por defecto. |
| `size`            | `sm \| md \| lg`                                                                  |             | Altura, de `--ui-progress-height`: `sm` (la mitad), `md` o `lg` (una vez y media); `"md"` por defecto.                                                          |
| `max`             | `number`                                                                          |             | Valor que corresponde a la barra llena; `100` por defecto. Un valor que no es mayor que 0 se ignora.                                                            |
| `ui`              | `{ base?, indicator? }`                                                           |             | Clases adicionales de cada slot: `base`, `indicator`.                                                                                                           |
| `variant`         | `soft \| solid`                                                                   |             | Tratamiento: `solid` (pista y barra de los pasos 4 y 9 del tono) o `soft` (3 y 8); `"solid"` por defecto.                                                       |
| `atributos`       | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                     |

### Props de UIProse

| Prop        | Tipo                        | Por defecto | Descripción                                                 |
| ----------- | --------------------------- | ----------- | ----------------------------------------------------------- |
| `as`        | `article \| div \| section` | `div`       | Etiqueta raíz; `"div"` por defecto.                         |
| `html`      | `TrustedHtml`               |             | HTML de confianza; sin él, se pinta el snippet `default`.   |
| `class`     | `string`                    |             | Clases adicionales, tras la del componente.                 |
| `atributos` | `HTML`                      |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz. |

Snippets: `default`.

### Props de UIQuestionnaire

| Prop            | Tipo                                                                                                                                                                                    | Por defecto | Descripción                                                                                                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`         | `readonly UIQuestionnaireItem[]`                                                                                                                                                        |             | Obligatoria. Las preguntas, en el orden en que se hacen.                                                                                                                                                                             |
| `label`         | `string`                                                                                                                                                                                |             | Nombre accesible del formulario (`aria-label`); por defecto, el mensaje `questionnaire.label`.                                                                                                                                       |
| `summary`       | `boolean`                                                                                                                                                                               |             | Añade un último paso con el resumen de las respuestas, editables, antes de enviar; `false` por defecto.                                                                                                                              |
| `headingLevel`  | `2 \| 3 \| 4 \| 5 \| 6`                                                                                                                                                                 | `3`         | Nivel de los encabezados de las preguntas, de `2` a `6`; `3` por defecto.                                                                                                                                                            |
| `class`         | `string`                                                                                                                                                                                |             | Clases adicionales del `<form>`; equivale a `ui.base`.                                                                                                                                                                               |
| `model:answers` | `UIQuestionnaireAnswers`                                                                                                                                                                | `{}`        | Modelo: enlaza una señal con `model:answers`.                                                                                                                                                                                        |
| `model:step`    | `number`                                                                                                                                                                                | `0`         | Modelo: enlaza una señal con `model:step`.                                                                                                                                                                                           |
| `ui`            | `{ base?, progress?, status?, bar?, question?, title?, optional?, description?, options?, error?, actions?, end?, summary?, summaryList?, summaryItem?, summaryTerm?, summaryAnswer? }` |             | Clases adicionales de cada slot: `base`, `progress`, `status`, `bar`, `question`, `title`, `optional`, `description`, `options`, `error`, `actions`, `end`, `summary`, `summaryList`, `summaryItem`, `summaryTerm`, `summaryAnswer`. |
| `atributos`     | `HTML`                                                                                                                                                                                  |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                          |

Eventos: `submit(answers)`.

### Props de UIRadioGroup

| Prop        | Tipo                                            | Por defecto | Descripción                                                                                                                                                                           |
| ----------- | ----------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`      | `string`                                        |             | Nombre común; sin él, el de `field` o uno generado.                                                                                                                                   |
| `legend`    | `string`                                        |             | Obligatoria. Etiqueta del grupo.                                                                                                                                                      |
| `options`   | `readonly UIRadioOption[]`                      |             | Obligatoria. Opciones en orden de lectura.                                                                                                                                            |
| `required`  | `boolean`                                       |             | Selección obligatoria.                                                                                                                                                                |
| `field`     | `UIFormField<string>`                           |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `name` de los radios (salvo con `name`), su `aria-invalid` y el `aria-describedby` del `<fieldset>`. |
| `layout`    | `default \| segmented`                          | `default`   | Disposición: una lista de radios (`default`, por defecto) o un control segmentado (`segmented`).                                                                                      |
| `class`     | `string`                                        |             | Clases adicionales del `<fieldset>`; equivale a `ui.base`.                                                                                                                            |
| `model`     | `string`                                        | ``          | Modelo: enlaza una señal con `model`.                                                                                                                                                 |
| `ui`        | `{ base?, legend?, options?, option?, input? }` |             | Clases adicionales de cada slot: `base`, `legend`, `options`, `option`, `input`.                                                                                                      |
| `atributos` | `HTML`                                          |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                           |

### Props de UIResizable

| Prop          | Tipo                                | Por defecto | Descripción                                                                                                                                                                                                    |
| ------------- | ----------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `panels`      | `readonly UIResizablePanel[]`       |             | Obligatoria. Los paneles, en orden. Con uno solo no hay separadores.                                                                                                                                           |
| `orientation` | `horizontal \| vertical`            |             | Disposición: `horizontal` (por defecto), los paneles uno al lado de otro con separadores verticales, o `vertical`, uno encima de otro. Es la dirección en la que se reparten los paneles, no la del separador. |
| `step`        | `number`                            |             | Cuánto mueve el separador cada flecha, en porcentaje; `5` por defecto.                                                                                                                                         |
| `storageKey`  | `string`                            |             | Clave de `localStorage` donde se guardan los tamaños al soltar el separador o usar el teclado, y de donde se leen al hidratar. Un valor que no encaja con los paneles se ignora.                               |
| `grip`        | `boolean`                           |             | Dibuja una pastilla en el centro de cada separador, para que se vea que se puede arrastrar.                                                                                                                    |
| `disabled`    | `boolean`                           |             | Los separadores no se pueden arrastrar ni enfocar.                                                                                                                                                             |
| `class`       | `string`                            |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                    |
| `model:sizes` | `readonly number[] \| undefined`    | `undefined` | Modelo: enlaza una señal con `model:sizes`.                                                                                                                                                                    |
| `ui`          | `{ base?, panel?, handle?, grip? }` |             | Clases adicionales de cada slot: `base`, `panel`, `handle`, `grip`.                                                                                                                                            |
| `atributos`   | `HTML`                              |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                    |

Snippets: `panel(panel, size)`, `<key>(panel, size)`. Eventos: `change(sizes)`.

### Props de UIScrollArea

| Prop          | Tipo                             | Por defecto | Descripción                                                                                                                                                            |
| ------------- | -------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                         |             | Nombre de la región desplazable: la convierte en `role="region"` con `tabindex="0"` para que el teclado la alcance. Úsalo cuando el contenido no tenga nada enfocable. |
| `orientation` | `horizontal \| vertical \| both` |             | Eje en que desplaza: `vertical`, `horizontal` o `both`; `"vertical"` por defecto.                                                                                      |
| `maxHeight`   | `none \| sm \| md \| lg \| xl`   |             | Alto máximo de la escala de tokens: `sm`, `md`, `lg`, `xl` o `none`, sin máximo; `"none"` por defecto, y entonces el alto lo da una clase o el contenedor.             |
| `class`       | `string`                         |             | Clases adicionales del `<div>`: el borde, el radio o un alto propio.                                                                                                   |
| `atributos`   | `HTML`                           |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                            |

Snippets: `default`.

### Props de UISection

| Prop           | Tipo                                                     | Por defecto | Descripción                                                                                                                                                                                                                                                        |
| -------------- | -------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `as`           | `article \| aside \| div \| footer \| header \| section` | `section`   | Etiqueta de la banda: `section`, `div`, `article`, `aside`, `header` o `footer`; `"section"` por defecto.                                                                                                                                                          |
| `padding`      | `none \| sm \| md \| lg \| xl`                           | `md`        | Relleno vertical, simétrico y adaptable (menor en pantallas estrechas): `none`, `sm`, `md`, `lg` o `xl`; `"md"` por defecto.                                                                                                                                       |
| `width`        | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`       |             | Ancho máximo del contenido, como en `<UIContainer>`; `"xl"` por defecto.                                                                                                                                                                                           |
| `gutter`       | `none \| sm \| md \| lg`                                 |             | Margen lateral del contenido, como en `<UIContainer>`; `"md"` por defecto.                                                                                                                                                                                         |
| `variant`      | `muted \| plain \| accent`                               | `plain`     | Fondo de la banda: `plain` no pinta, `muted` es la superficie tenue y `accent` un sólido del color principal; `"plain"` por defecto. Sus colores y los de su contenido son los de la superficie.                                                                   |
| `surface`      | `string`                                                 |             | Superficie de un color cualquiera (un color CSS: `#0f172a`, `oklch(…)`, `var(--marca)`), como en `<UIHeader>`: la banda es un sólido de ese color, con el texto que más contraste le da. Gana a `variant`. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `divided`      | `boolean`                                                | `false`     | Una línea superior con el color de borde de UI, para separar bandas del mismo fondo; `false` por defecto.                                                                                                                                                          |
| `offsetHeader` | `boolean`                                                | `false`     | Suma `--ui-header-height` al relleno superior: para la primera banda bajo una cabecera transparente (`overlay` de `<UILayoutLanding>`). Sirve también con `padding="none"`; `false` por defecto.                                                                   |
| `class`        | `string`                                                 |             | Clases adicionales de la banda; equivale a `ui.base`.                                                                                                                                                                                                              |
| `ui`           | `{ base?, container? }`                                  |             | Clases adicionales de cada slot: `base`, `container`.                                                                                                                                                                                                              |
| `atributos`    | `HTML`                                                   |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                        |

Snippets: `default`.

### Props de UISectionHeader

| Prop           | Tipo                                                                                  | Por defecto | Descripción                                                                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`        | `string`                                                                              |             | Obligatoria. Texto del encabezado.                                                                                                                                                                                                                 |
| `eyebrow`      | `string`                                                                              |             | Antetítulo breve sobre el título. El snippet `eyebrow` lo sustituye.                                                                                                                                                                               |
| `description`  | `string`                                                                              |             | Texto de apoyo bajo el título, en texto atenuado y con la medida de lectura. El snippet `description` lo sustituye.                                                                                                                                |
| `headingId`    | `string`                                                                              |             | `id` del título, para nombrar la sección con `aria-labelledby`.                                                                                                                                                                                    |
| `headingLevel` | `1 \| 2 \| 3 \| 4 \| 5 \| 6`                                                          |             | Nivel del encabezado, de `1` a `6`; `2` por defecto. Usa `1` sólo en una página sin `<UIPageHeader>`, como la portada de una web, y no saltes niveles: una subsección de un `2` es un `3`.                                                         |
| `size`         | `sm \| md \| lg \| xl \| display`                                                     |             | Escala del título, que fija también el ritmo del bloque: `sm` (una subsección), `md`, `lg`, `xl` o `display` (una portada); `"md"` por defecto.                                                                                                    |
| `layout`       | `split \| inline \| stacked`                                                          |             | Disposición: `stacked`, en columna; `split`, el título a la izquierda y la descripción, los metadatos y las acciones a la derecha desde `lg`, o `inline`, el texto a la izquierda y las acciones a la derecha desde `sm`; `"stacked"` por defecto. |
| `align`        | `start \| center`                                                                     |             | Alineación en `stacked`: `start` o `center`; `"start"` por defecto.                                                                                                                                                                                |
| `as`           | `div \| header`                                                                       |             | Elemento de la raíz: `div` o `header`, cuando encabeza un `<article>` o una `<section>`; `"div"` por defecto.                                                                                                                                      |
| `class`        | `string`                                                                              |             | Clases adicionales de la raíz; equivale a `ui.base`.                                                                                                                                                                                               |
| `ui`           | `{ base?, leading?, text?, eyebrow?, title?, description?, meta?, actions?, aside? }` |             | Clases adicionales de cada slot: `base`, `leading`, `text`, `eyebrow`, `title`, `description`, `meta`, `actions`, `aside`.                                                                                                                         |
| `atributos`    | `HTML`                                                                                |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                        |

Snippets: `eyebrow`, `description`, `leading`, `meta`, `actions`.

### Props de UISegmentedControl

| Prop         | Tipo                                            | Por defecto | Descripción                                                                                                                                                                           |
| ------------ | ----------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | `string`                                        |             | Nombre común de los radios en el formulario; sin él, el de `field` o uno generado.                                                                                                    |
| `options`    | `readonly UIRadioOption[]`                      |             | Obligatoria. Opciones en orden de lectura.                                                                                                                                            |
| `required`   | `boolean`                                       |             | Selección obligatoria.                                                                                                                                                                |
| `field`      | `UIFormField<string>`                           |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `name` de los radios (salvo con `name`), su `aria-invalid` y el `aria-describedby` del `<fieldset>`. |
| `size`       | `sm \| md`                                      |             | Altura y texto, los de un control de ese tamaño; `"md"` por defecto.                                                                                                                  |
| `class`      | `string`                                        |             | Clases adicionales del `<fieldset>`; equivale a `ui.base`.                                                                                                                            |
| `hideLegend` | `boolean`                                       |             | Oculta la leyenda a la vista sin quitársela a los lectores de pantalla; `false` por defecto.                                                                                          |
| `model`      | `string`                                        | ``          | Modelo: enlaza una señal con `model`.                                                                                                                                                 |
| `ui`         | `{ base?, legend?, options?, option?, input? }` |             | Clases adicionales de cada slot: `base`, `legend`, `options`, `option`, `input`.                                                                                                      |
| `legend`     | `string`                                        |             | Leyenda del grupo, su nombre accesible. Con `hideLegend`, sólo la leen los lectores de pantalla.                                                                                      |
| `ariaLabel`  | `never`                                         |             | Nombre accesible del grupo cuando no tiene leyenda: el `aria-label` del `<fieldset>`.                                                                                                 |
| `atributos`  | `HTML`                                          |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                           |

### Props de UISelect

| Prop          | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`       | `SelectField<SelectModel<T>>`                                                                                                                |             | El campo de `useForm` (`form.field('x')`): su `id`, su `name`, su valor, `aria-invalid` y `aria-describedby`.                                                                                                  |
| `multiple`    | `UISelect elige una sola opción, sin búsqueda, y no admite multiple: usa <UICombobox multiple>`                                              |             | No existe aquí: usa `<UICombobox multiple>`.                                                                                                                                                                   |
| `searchable`  | `UISelect elige una sola opción, sin búsqueda, y no admite searchable: usa <UICombobox searchable>`                                          |             | No existe aquí: usa `<UICombobox searchable>`.                                                                                                                                                                 |
| `filter`      | `UISelect elige una sola opción, sin búsqueda, y no admite filter: usa <UICombobox filter>`                                                  |             | No existe aquí: usa `<UICombobox filter>`.                                                                                                                                                                     |
| `max`         | `UISelect elige una sola opción, sin búsqueda, y no admite max: usa <UICombobox max>`                                                        |             | No existe aquí: usa `<UICombobox multiple max>`.                                                                                                                                                               |
| `loading`     | `UISelect elige una sola opción, sin búsqueda, y no admite filter: usa <UICombobox filter>`                                                  |             | No existe aquí: el estado de carga es de `<UICombobox filter>`.                                                                                                                                                |
| `options`     | `readonly T[]`                                                                                                                               |             | Obligatoria. Las opciones, primitivos u objetos. Es reactiva: una lista nueva actualiza la lista abierta.                                                                                                      |
| `by`          | `SelectKey<T> \| ((a: T, b: T) => boolean)`                                                                                                  |             | Cómo se comparan las opciones con el valor: una clave (`by="id"`) o una función; por defecto, `Object.is`.                                                                                                     |
| `labelBy`     | `SelectKey<T> \| ((option: T) => string)`                                                                                                    |             | Etiqueta de cada opción: una clave o una función; por defecto, el texto del primitivo o `label`/`name` del objeto.                                                                                             |
| `disabledBy`  | `SelectKey<T> \| ((option: T) => boolean)`                                                                                                   |             | Qué opciones están deshabilitadas: una clave o una función; por defecto, las que tienen `disabled: true`.                                                                                                      |
| `groupBy`     | `SelectKey<T> \| ((option: T) => string \| undefined)`                                                                                       |             | Grupo de cada opción, con un encabezado por grupo: una clave (`groupBy="category"`) o una función.                                                                                                             |
| `placeholder` | `string`                                                                                                                                     |             | Texto del disparador sin valor elegido.                                                                                                                                                                        |
| `name`        | `string`                                                                                                                                     |             | `name` con el que se envía al `<form>`.                                                                                                                                                                        |
| `required`    | `boolean`                                                                                                                                    |             | Exige un valor al enviar el `<form>`.                                                                                                                                                                          |
| `disabled`    | `boolean`                                                                                                                                    |             | Deshabilita el control; no se envía con el `<form>`.                                                                                                                                                           |
| `clearable`   | `boolean`                                                                                                                                    |             | Añade un botón junto al disparador que quita la selección y devuelve el foco al disparador. Sólo se muestra mientras hay algo elegido.                                                                         |
| `clearLabel`  | `string`                                                                                                                                     |             | `aria-label` del botón de `clearable`; por defecto, `select.clear` de `ui.messages` («Quitar selección» en español).                                                                                           |
| `id`          | `string`                                                                                                                                     |             | `id` del disparador, para un `<label for>`; por defecto, el del campo o uno de `useId`.                                                                                                                        |
| `label`       | `string`                                                                                                                                     |             | `aria-label` del disparador y de la lista, sin `<label>`.                                                                                                                                                      |
| `describedBy` | `string`                                                                                                                                     |             | `aria-describedby` del disparador.                                                                                                                                                                             |
| `invalid`     | `boolean`                                                                                                                                    |             | Marca el disparador con `aria-invalid="true"`.                                                                                                                                                                 |
| `class`       | `string`                                                                                                                                     |             | Clases del elemento raíz.                                                                                                                                                                                      |
| `listClass`   | `string`                                                                                                                                     |             | Clases de la caja flotante de la lista, el contenido del `<UIPopover>`.                                                                                                                                        |
| `surface`     | `string`                                                                                                                                     |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada de la caja de la lista, el contenido del `<UIPopover>`. Va en `--ui-surface-source`. |
| `placement`   | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre la lista; `"bottom-start"` por defecto.                                                                                                                                                          |
| `offset`      | `number`                                                                                                                                     |             | Separación en píxeles entre el disparador y la lista; por defecto, 4 en `<UISelect>` y 0 en `<UICombobox>`.                                                                                                    |
| `model`       | `SelectModel<T>`                                                                                                                             | `null`      | Modelo: enlaza una señal con `model`.                                                                                                                                                                          |
| `ui`          | `{ trigger?, value?, placeholder?, chevron?, groupLabel?, option?, indicator?, base?, list?, group?, clear? }`                               |             | Clases adicionales de cada slot: `trigger`, `value`, `placeholder`, `chevron`, `groupLabel`, `option`, `indicator`, `base`, `list`, `group`, `clear`.                                                          |

Snippets: `option(option, state)`, `value(option)`, `group(name)`. Eventos: `change(value)`.

### Props de UISeparator

| Prop          | Tipo                     | Por defecto | Descripción                                                                                                                            |
| ------------- | ------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                 |             | Texto centrado entre las dos líneas. El snippet por defecto lo sustituye.                                                              |
| `class`       | `string`                 |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                            |
| `orientation` | `horizontal \| vertical` |             | Dirección de la línea: `horizontal` (ocupa el ancho) o `vertical` (ocupa el alto del contenedor flexible); `"horizontal"` por defecto. |
| `ui`          | `{ base?, label? }`      |             | Clases adicionales de cada slot: `base`, `label`.                                                                                      |
| `decorative`  | `boolean`                |             | Si es `true` (por defecto) no se expone a los lectores de pantalla; con `false` es un `role="separator"`.                              |

Snippets: `default`.

### Props de UISidebar

| Prop              | Tipo                                                                                                                                                                                                                           | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `label`           | `string`                                                                                                                                                                                                                       |             | `aria-label` de la navegación; por defecto, el texto `sidebar.label` de los mensajes.                                                                                                                                                                                                                                                                                                                                                |
| `title`           | `string`                                                                                                                                                                                                                       |             | Título del panel de las pantallas estrechas; por defecto, `label`.                                                                                                                                                                                                                                                                                                                                                                   |
| `class`           | `string`                                                                                                                                                                                                                       |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                                                                                                                          |
| `id`              | `string`                                                                                                                                                                                                                       |             | `id` del panel; por defecto, uno generado. Es el `aria-controls` del botón que la pliega.                                                                                                                                                                                                                                                                                                                                            |
| `current`         | `string`                                                                                                                                                                                                                       |             | Ruta o URL de la página actual, para los ítems con `href` que no llevan `current`; los de `to` siguen a la ruta activa.                                                                                                                                                                                                                                                                                                              |
| `model:collapsed` | `boolean`                                                                                                                                                                                                                      | `false`     | Modelo: enlaza una señal con `model:collapsed`.                                                                                                                                                                                                                                                                                                                                                                                      |
| `model:open`      | `boolean`                                                                                                                                                                                                                      | `false`     | Modelo: enlaza una señal con `model:open`.                                                                                                                                                                                                                                                                                                                                                                                           |
| `ui`              | `{ base?, panel?, header?, heading?, toggle?, body?, nav?, group?, groupTitle?, list?, item?, link?, icon?, initial?, label?, badge?, action?, footer?, bar?, submenu?, summary?, chevron?, sublist?, flyout?, flyoutTitle? }` |             | Clases adicionales de cada slot: `base`, `panel`, `header`, `heading`, `toggle`, `body`, `nav`, `group`, `groupTitle`, `list`, `item`, `link`, `icon`, `initial`, `label`, `badge`, `action`, `footer`, `bar`, `submenu`, `summary`, `chevron`, `sublist`, `flyout`, `flyoutTitle`.                                                                                                                                                  |
| `surface`         | `string`                                                                                                                                                                                                                       |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la barra y su panel de las pantallas estrechas son un sólido de ese color. Va en `--ui-surface-source`, con la clase `ui-surface`.                                                                                                                                                                                                          |
| `collapsible`     | `icon \| none \| offcanvas`                                                                                                                                                                                                    | `icon`      | Cómo se pliega: `"icon"` (por defecto), `"offcanvas"` o `"none"`.                                                                                                                                                                                                                                                                                                                                                                    |
| `bar`             | `boolean`                                                                                                                                                                                                                      |             | Pinta, en una pantalla estrecha, la barra con el botón que abre el panel; `true` por defecto. Con `false`, por debajo del punto de ruptura `sidebar` la barra lateral no ocupa sitio en la fila y el panel se abre desde fuera: con el modelo `open` (`model:open`) o con un botón `command="show-modal"` cuyo `commandfor` es el `id` de la barra seguido de `-drawer`. Sirve para poner ese botón en la cabecera de la aplicación. |
| `openLabel`       | `string`                                                                                                                                                                                                                       |             | Texto del botón que abre el panel en una pantalla estrecha.                                                                                                                                                                                                                                                                                                                                                                          |
| `side`            | `start \| end`                                                                                                                                                                                                                 | `start`     | Lado en que está la barra: `"start"` (por defecto) o `"end"`; es también el del panel de las pantallas estrechas.                                                                                                                                                                                                                                                                                                                    |
| `groups`          | `readonly UISidebarGroup[]`                                                                                                                                                                                                    |             | Grupos de ítems, en orden.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `shortcut`        | `boolean \| string`                                                                                                                                                                                                            |             | Atajo de teclado que la pliega y despliega (en una pantalla estrecha, abre y cierra el panel): `true` es `Ctrl`/`Cmd` + `B`, y una letra es `Ctrl`/`Cmd` + esa letra. No actúa dentro de un elemento `contenteditable`, que usa esas teclas.                                                                                                                                                                                         |
| `persist`         | `boolean \| string`                                                                                                                                                                                                            |             | Guarda el estado plegado en una cookie al cambiarlo, con el nombre que se pase o, con `true`, `ui-sidebar`; su valor es `collapsed` o `expanded`. Para que el servidor pinte la barra bien, léela en la petición y pásala al modelo `collapsed`. Si no, la barra la lee al montarse, y se ve un cambio.                                                                                                                              |
| `collapseLabel`   | `string`                                                                                                                                                                                                                       |             | Nombre del botón que pliega la barra.                                                                                                                                                                                                                                                                                                                                                                                                |
| `expandLabel`     | `string`                                                                                                                                                                                                                       |             | Nombre del botón que despliega la barra.                                                                                                                                                                                                                                                                                                                                                                                             |

Snippets: `header(collapsed)`, `default(collapsed)`, `footer(collapsed)`, `item(item, current)`, `trigger(id)`, `icon(item)`.

### Props de UISkeleton

| Prop     | Tipo                                       | Por defecto | Descripción                                                 |
| -------- | ------------------------------------------ | ----------- | ----------------------------------------------------------- |
| `lines`  | `number`                                   |             | Número de líneas; tres por defecto.                         |
| `widths` | `readonly ('full' \| 'long' \| 'short')[]` |             | Anchos de la escala UI por línea, sin CSS arbitrario.       |
| `label`  | `string`                                   |             | Nombre accesible; usa los mensajes de UI por defecto.       |
| `class`  | `string`                                   |             | Clases adicionales del elemento raíz; equivale a `ui.base`. |
| `ui`     | `{ base?, line? }`                         |             | Clases adicionales de cada slot: `base`, `line`.            |

### Props de UISlider

| Prop        | Tipo                  | Por defecto | Descripción                                                                                                                                                     |
| ----------- | --------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`     | `string`              |             | Obligatoria. Nombre visible del rango.                                                                                                                          |
| `field`     | `UIFormField<number>` |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. |
| `class`     | `string`              |             | Clases adicionales del `<label>`; equivale a `ui.base`.                                                                                                         |
| `model`     | `number`              | `50`        | Modelo: enlaza una señal con `model`.                                                                                                                           |
| `ui`        | `{ base?, input? }`   |             | Clases adicionales de cada slot: `base`, `input`.                                                                                                               |
| `atributos` | `HTML`                |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                     |

### Props de UISparkline

| Prop     | Tipo                                                                              | Por defecto | Descripción                                                                                                                                        |
| -------- | --------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `values` | `readonly number[]`                                                               |             | Obligatoria. Valores en orden, del más antiguo al más reciente; los que no son números finitos se omiten.                                          |
| `area`   | `boolean`                                                                         |             | Rellena el área bajo la línea, en el mismo color con poca opacidad.                                                                                |
| `color`  | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color de la línea, el paso 11 de su escala (`neutral`, el texto suave; `auto`, el acento de la superficie en la que está); sin él, `currentColor`. |
| `min`    | `number`                                                                          |             | Mínimo del eje vertical, como `0`; por defecto, el menor valor.                                                                                    |
| `max`    | `number`                                                                          |             | Máximo del eje vertical; por defecto, el mayor valor.                                                                                              |
| `label`  | `string`                                                                          |             | Nombre accesible; por defecto, el resumen del mensaje `sparkline.label`.                                                                           |
| `format` | `Intl.NumberFormatOptions`                                                        |             | Formato de los números del resumen, como `{ style: 'currency', currency: 'EUR' }`.                                                                 |
| `class`  | `string`                                                                          |             | Clases adicionales del `<svg>`; equivale a `ui.base`.                                                                                              |
| `ui`     | `{ base?, area?, line? }`                                                         |             | Clases adicionales de cada slot: `base`, `area`, `line`.                                                                                           |

### Props de UISpinner

| Prop         | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `size`       | `sm \| md \| lg`                                                                  |             | Lado, de `--ui-spinner-size-sm`, `-md` o `-lg`; `"md"` por defecto.                                                                                                      |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto` (el acento de la superficie en la que está). Sin él hereda el color del texto. |
| `label`      | `string`                                                                          |             | Nombre accesible; usa los mensajes de UI por defecto («Cargando»).                                                                                                       |
| `decorative` | `boolean`                                                                         |             | Lo oculta a los lectores de pantalla (`aria-hidden`), dentro de un contenedor que ya anuncia la carga.                                                                   |
| `class`      | `string`                                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                              |
| `ui`         | `{ base? }`                                                                       |             | Clases adicionales de cada slot: `base`.                                                                                                                                 |

### Props de UISplitView

| Prop           | Tipo                                                                                                                 | Por defecto | Descripción                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`        | `string`                                                                                                             |             | Clases adicionales del elemento raíz, la card, como su altura; equivale a `ui.base`.                                                                                         |
| `selected`     | `boolean`                                                                                                            | `true`      | Hay algo elegido: el detalle pinta `detailHeader`, `detail` y `detailFooter`. Con `false`, pinta `empty`. `true` por defecto.                                                |
| `loading`      | `boolean`                                                                                                            | `false`     | El detalle está cargando: lleva `aria-busy` y pinta el snippet `loading` o, sin él, unos marcadores de `<UISkeleton>`.                                                       |
| `model:detail` | `boolean`                                                                                                            | `false`     | Modelo: enlaza una señal con `model:detail`.                                                                                                                                 |
| `ui`           | `{ base?, body?, list?, listHeader?, listBody?, detail?, detailHeader?, detailBody?, detailFooter?, empty?, back? }` |             | Clases adicionales de cada slot: `base`, `body`, `list`, `listHeader`, `listBody`, `detail`, `detailHeader`, `detailBody`, `detailFooter`, `empty`, `back`.                  |
| `padding`      | `sm \| md \| lg`                                                                                                     |             | Espacio de las cabeceras, el cuerpo del detalle y el pie: `"sm"`, `"md"` o `"lg"`, el `padding` de la card; por defecto, el de la card (`"md"`, o el de `ui.defaults.card`). |
| `columns`      | `balanced \| list-narrow \| list-wide`                                                                               |             | Reparto del ancho desde `lg`: `"balanced"`, `"list-narrow"` (por defecto) o `"list-wide"`.                                                                                   |
| `listLabel`    | `string`                                                                                                             |             | Obligatoria. Nombre accesible del panel de la lista, una `<section>`.                                                                                                        |
| `detailLabel`  | `string`                                                                                                             |             | Obligatoria. Nombre accesible del panel del detalle, una `<section>`.                                                                                                        |
| `backLabel`    | `string`                                                                                                             |             | Texto del botón que vuelve a la lista cuando sólo se ve un panel; por defecto, el texto `splitView.back` de los mensajes.                                                    |

Snippets: `list`, `listHeader`, `detail`, `detailHeader`, `detailFooter`, `empty`, `loading`.

### Props de UIStat

| Prop              | Tipo                                                                                                 | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`            | `never`                                                                                              |             | URL del detalle; pinta un `<a>` con su texto propio.                                                                                                                                                                                                                                                                                                                                         |
| `to`              | `never`                                                                                              |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                                                                                                                                                                                |
| `params`          | `never`                                                                                              |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                                                                                                                                                                               |
| `search`          | `never`                                                                                              |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                                                                                                                                                                           |
| `resolve`         | `boolean`                                                                                            |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación; `true` por defecto.                                                                                                                                                                                                                                                                                                      |
| `target`          | `_self \| _blank \| _parent \| _top`                                                                 |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                                                                                                                                                                      |
| `rel`             | `never`                                                                                              |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                                                                                                                                                                               |
| `linkLabel`       | `never`                                                                                              |             | Texto del enlace. Sin él, el mensaje `stat.link` («Ver detalle»), y su nombre accesible añade la etiqueta del dato (`stat.linkName`: «Ver detalle: Visitas»), para que se distinga en la lista de enlaces. Un texto propio es el nombre tal cual: hazlo distinguible, como «Ver todas las visitas».                                                                                          |
| `label`           | `string`                                                                                             |             | Obligatoria. Nombre del dato. El snippet `label` sustituye su texto en pantalla (por ejemplo, con un icono); el nombre sigue sirviendo para el enlace y el sparkline.                                                                                                                                                                                                                        |
| `class`           | `string`                                                                                             |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                                                                                                                                                                                                                                                                                                                  |
| `value`           | `string \| number`                                                                                   |             | Valor presentado por la aplicación; el snippet `value` lo sustituye.                                                                                                                                                                                                                                                                                                                         |
| `ui`              | `{ base?, label?, hint?, value?, detail?, change?, delta?, icon?, period?, trend?, action?, link? }` |             | Clases adicionales de cada slot: `base`, `label`, `hint`, `value`, `detail`, `change`, `delta`, `icon`, `period`, `trend`, `action`, `link`.                                                                                                                                                                                                                                                 |
| `good`            | `up \| down`                                                                                         |             | Qué dirección es buena: `"up"` (por defecto) o `"down"`, como en un tiempo de respuesta. Con la dirección de `change` da el tono: la buena, de éxito; la otra, de peligro; sin cambio, neutro.                                                                                                                                                                                               |
| `detail`          | `string`                                                                                             |             | Contexto del valor; el snippet `detail` lo sustituye.                                                                                                                                                                                                                                                                                                                                        |
| `hint`            | `string`                                                                                             |             | Ayuda junto a la etiqueta: un `UIHint` (ⓘ) con este texto, que se abre con el puntero, el foco o al pulsarlo. Su clase extra va en `ui.hint`.                                                                                                                                                                                                                                                |
| `change`          | `number \| string`                                                                                   |             | Variación del valor. Un número se formatea con `Intl.NumberFormat` en el idioma del documento, con signo y según `changeFormat`: `12.5` es «+12,5 %». Un texto ya formateado se pinta tal cual, y su signo inicial da la dirección (`-` o `−` baja, `+` o cualquier cifra distinta de cero sube); si no basta, usa `changeDirection`. Pinta una flecha y un texto accesible («Sube 12,5 %»). |
| `period`          | `string`                                                                                             |             | Periodo de la comparación, tras la variación: «frente a los 30 días anteriores».                                                                                                                                                                                                                                                                                                             |
| `trend`           | `readonly number[]`                                                                                  |             | Serie para un `<UISparkline>` junto al valor, de la más antigua a la más reciente. Toma el tono de `change` (sin él, el de acento) y su resumen accesible.                                                                                                                                                                                                                                   |
| `changeFormat`    | `number \| percent`                                                                                  |             | Cómo se formatea un `change` numérico: `"percent"` (por defecto), en puntos porcentuales sobre 100 (`12.5` es «12,5 %»), o `"number"`, el número tal cual.                                                                                                                                                                                                                                   |
| `changeDirection` | `flat \| up \| down`                                                                                 |             | Dirección de la variación cuando su signo no la dice, como en un texto sin signo; gana sobre el signo.                                                                                                                                                                                                                                                                                       |
| `trendLabel`      | `string`                                                                                             |             | Nombre accesible del sparkline, en lugar del resumen del mensaje `sparkline.label`.                                                                                                                                                                                                                                                                                                          |

Snippets: `label`, `value`, `detail`.

### Props de UIStatusDot

| Prop        | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`     | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color del punto: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"success"` por defecto.                                                            |
| `size`      | `sm \| md \| lg`                                                                  |             | Diámetro: `sm` (0.375rem), `md` (0.5rem) o `lg` (0.625rem); `"md"` por defecto.                                                                                                          |
| `glow`      | `boolean`                                                                         |             | Halo difuso del color del punto; `false` por defecto.                                                                                                                                    |
| `pulse`     | `boolean`                                                                         |             | Anillo que se expande, sólo con `motion-safe` (quieto con `prefers-reduced-motion`); `false` por defecto.                                                                                |
| `label`     | `string`                                                                          |             | Texto sólo para lectores de pantalla (por ejemplo, «En línea»). Sin él, el punto es decorativo y se oculta con `aria-hidden`: el estado debe estar entonces en el texto visible cercano. |
| `class`     | `string`                                                                          |             | Clases adicionales de la raíz; equivale a `ui.base`.                                                                                                                                     |
| `ui`        | `{ base?, ping? }`                                                                |             | Clases adicionales de cada slot: `base`, `ping`.                                                                                                                                         |
| `atributos` | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                              |

### Props de UISteps

| Prop          | Tipo                                                                                                             | Por defecto | Descripción                                                                                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`       | `readonly UIStepsItem[]`                                                                                         |             | Obligatoria. Pasos, en orden.                                                                                                                                                                                                                          |
| `current`     | `number`                                                                                                         |             | Índice (desde 0) del paso actual; los anteriores quedan completados y los siguientes pendientes. Sin él, todos están pendientes.                                                                                                                       |
| `variant`     | `list \| dots \| numbered \| timeline`                                                                           |             | Presentación: `numbered` (indicador con número), `dots` (indicador con punto), `timeline` (vertical, con fecha) o `list` (lista de proceso con numeral grande, filas separadas y el snippet `aside` en una tercera columna); `"numbered"` por defecto. |
| `orientation` | `horizontal \| vertical`                                                                                         |             | Dirección de `numbered` y `dots`, desde `md`; `timeline` y `list` son siempre verticales, y en pantallas estrechas todas lo son; `"horizontal"` por defecto.                                                                                           |
| `size`        | `sm \| md`                                                                                                       |             | Tamaño del indicador o, en `list`, del numeral y del título: `sm` o `md`; `"md"` por defecto.                                                                                                                                                          |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                |             | Color de los pasos completados y actuales y, en `list`, del numeral: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"primary"` por defecto.                                                                      |
| `class`       | `string`                                                                                                         |             | Clases adicionales del `<ol>`; equivale a `ui.base`.                                                                                                                                                                                                   |
| `ui`          | `{ base?, item?, connector?, indicator?, icon?, dot?, numeral?, content?, date?, title?, description?, aside? }` |             | Clases adicionales de cada slot: `base`, `item`, `connector`, `indicator`, `icon`, `dot`, `numeral`, `content`, `date`, `title`, `description`, `aside`.                                                                                               |
| `atributos`   | `HTML`                                                                                                           |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                            |

Snippets: `aside(item, index)`.

### Props de UISwitch

| Prop          | Tipo                                        | Por defecto | Descripción                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                    |             | Obligatoria. Etiqueta visible y accesible.                                                                                                                                                                                                                                         |
| `description` | `string`                                    |             | Ayuda asociada al control.                                                                                                                                                                                                                                                         |
| `invalid`     | `boolean`                                   |             | Estado de validación.                                                                                                                                                                                                                                                              |
| `describedBy` | `string`                                    |             | Identificadores de ayuda adicionales.                                                                                                                                                                                                                                              |
| `field`       | `UIFormField<boolean \| undefined>`         |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. Admite el campo de una clave opcional (`boolean \| undefined`), que se pinta desmarcado mientras vale `undefined`. |
| `class`       | `string`                                    |             | Clases adicionales del elemento raíz (`<label>`); equivale a `ui.base`.                                                                                                                                                                                                            |
| `model`       | `boolean`                                   | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                                                                                                              |
| `ui`          | `{ content?, description?, base?, input? }` |             | Clases adicionales de cada slot: `content`, `description`, `base`, `input`.                                                                                                                                                                                                        |
| `atributos`   | `HTML`                                      |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                        |

### Props de UITable

| Prop          | Tipo                                                                                             | Por defecto | Descripción                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `caption`     | `string`                                                                                         |             | Nombre visible y accesible de la tabla.                                                                                                                                                                                                                      |
| `class`       | `string`                                                                                         |             | Clases adicionales de la `<table>`; las del contenedor que la desplaza van en `ui.base`.                                                                                                                                                                     |
| `rows`        | `readonly T[]`                                                                                   |             | Obligatoria. Filas de datos.                                                                                                                                                                                                                                 |
| `layout`      | `grid \| native`                                                                                 | `native`    | Layout nativo o subgrid progresivo.                                                                                                                                                                                                                          |
| `ui`          | `{ base?, table?, caption?, section?, row?, bodyRow?, headerCell?, cell?, empty?, footerCell? }` |             | Clases adicionales de cada slot: `base`, `table`, `caption`, `section`, `row`, `bodyRow`, `headerCell`, `cell`, `empty`, `footerCell`.                                                                                                                       |
| `density`     | `compact \| normal \| comfortable`                                                               |             | Densidad de celdas.                                                                                                                                                                                                                                          |
| `surface`     | `string`                                                                                         |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la tabla es un sólido de ese color, con el texto que más contraste le da. Sustituye a la superficie neutra. Va en `--ui-surface-source`, con la clase `ui-surface`. |
| `columns`     | `readonly TableColumn<T>[]`                                                                      |             | Obligatoria. Columnas correlacionadas con la fila.                                                                                                                                                                                                           |
| `rowKey`      | `TableRowKey<T>`                                                                                 |             | Obligatoria. Identidad estable de cada fila.                                                                                                                                                                                                                 |
| `hideCaption` | `boolean`                                                                                        |             | Oculta el título a la vista, cuando un encabezado ya lo dice; sigue nombrando la tabla y su región.                                                                                                                                                          |
| `emptyText`   | `string`                                                                                         |             | Texto sin filas.                                                                                                                                                                                                                                             |
| `gridColumns` | `string`                                                                                         |             | Plantilla de columnas para el layout grid.                                                                                                                                                                                                                   |
| `hideHeader`  | `boolean`                                                                                        | `false`     | Oculta la fila de cabeceras.                                                                                                                                                                                                                                 |
| `rowSelected` | `(row: T) => boolean`                                                                            |             | Dice si una fila está seleccionada: la fila lleva `aria-selected` (`true` o `false`) y, seleccionada, el fondo del acento. Sin ella, ninguna fila lo lleva.                                                                                                  |
| `columnSort`  | `(column: TableColumn<T>) => 'ascending' \| 'descending' \| 'none'`                              |             | El orden de una columna, para el `aria-sort` de su `<th>`: `ascending`, `descending`, `none` si se puede ordenar y aún no lo está, o `undefined` si no se ordena. La tabla no ordena nada: lo hace quien la usa.                                             |

Snippets: `cell-<key>(row, value)`, `header-<key>(column)`, `header(column)`, `cell(row, column, value, index)`, `footer(column, rows)`, `empty`, `caption`, `headerStart`, `headerEnd`, `rowStart(row, index)`, `rowEnd(row, index)`.

### Props de UITableOfContents

| Prop      | Tipo                                                                        | Por defecto | Descripción                                                                                                                   |
| --------- | --------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `entries` | `readonly UITableOfContentsEntry[]`                                         |             | Obligatoria. Entradas, en el orden de la página.                                                                              |
| `active`  | `string`                                                                    |             | `id` de la entrada activa, si la controla la aplicación; desactiva el seguimiento del scroll.                                 |
| `layout`  | `aside \| collapsible`                                                      | `aside`     | Vista; `"aside"` por defecto.                                                                                                 |
| `label`   | `string`                                                                    |             | Título y `aria-label`.                                                                                                        |
| `class`   | `string`                                                                    |             | Clases adicionales del elemento raíz: el `<nav>` (`ui.base`) o, en la vista `collapsible`, el `<details>` (`ui.collapsible`). |
| `ui`      | `{ base?, title?, list?, collapsible?, summary?, chevron?, panel?, link? }` |             | Clases adicionales de cada slot: `base`, `title`, `list`, `collapsible`, `summary`, `chevron`, `panel`, `link`.               |

### Props de UITabs

| Prop         | Tipo                                         | Por defecto | Descripción                                                                   |
| ------------ | -------------------------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `items`      | `readonly UITabsItem<Value>[]`               |             | Obligatoria. Las pestañas, en orden.                                          |
| `label`      | `string`                                     |             | `aria-label` de la lista de pestañas.                                         |
| `labelledBy` | `string`                                     |             | `aria-labelledby` de la lista de pestañas, si un título visible ya la nombra. |
| `class`      | `string`                                     |             | Clases del elemento raíz; equivale a `ui.base`.                               |
| `id`         | `string`                                     |             | `id` del elemento raíz.                                                       |
| `model`      | `Value \| undefined`                         | `undefined` | Modelo: enlaza una señal con `model`.                                         |
| `ui`         | `{ base?, list?, tab?, indicator?, panel? }` |             | Clases adicionales de cada slot: `base`, `list`, `tab`, `indicator`, `panel`. |

Snippets: `panel(item)`, `tab(item)`, `<key>`. Eventos: `change(value)`.

### Props de UIText

| Prop        | Tipo                                                                                                                                                                                                                                                       | Por defecto | Descripción                                                                                                                                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `as`        | `abbr \| blockquote \| caption \| cite \| code \| dd \| del \| div \| dt \| em \| figcaption \| h1 \| h2 \| h3 \| h4 \| h5 \| h6 \| ins \| label \| legend \| li \| mark \| output \| p \| pre \| q \| s \| small \| span \| strong \| sub \| sup \| time` | `span`      | Elemento HTML del texto, el que da semántica a su contenido; `"span"` por defecto.                                                                                                                                                                                     |
| `size`      | `body \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| heading-sm \| heading-md \| heading-lg \| heading-xl \| display \| lead \| 4xl \| 5xl \| 6xl`                                                                                                         |             | Tamaño: un paso de la escala (`xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl`, `4xl`, `5xl`, `6xl`) o un papel (`body`, `lead`, `heading-sm`, `heading-md`, `heading-lg`, `heading-xl`, `display`) con sus tokens `--ui-text-<papel>-*`. Sin él, el del texto que lo rodea. |
| `color`     | `muted \| default \| primary \| secondary \| success \| info \| warning \| danger \| auto`                                                                                                                                                                 |             | Color: `default` (el texto del contexto), `muted` (el texto atenuado) o el paso 11 de un tono (`auto`, el acento de la superficie, `primary`, `secondary`, `success`, `info`, `warning` o `danger`). Sin él, el del texto que lo rodea.                                |
| `weight`    | `bold \| normal \| medium \| semibold`                                                                                                                                                                                                                     |             | Peso: `normal`, `medium`, `semibold` o `bold`. Sin él, el del texto que lo rodea.                                                                                                                                                                                      |
| `font`      | `display \| sans \| mono`                                                                                                                                                                                                                                  |             | Familia: `sans`, `mono` o `display` (`--ui-font-display`, la de los títulos de marca). Sin ella, la del texto que lo rodea.                                                                                                                                            |
| `align`     | `start \| end \| center \| justify`                                                                                                                                                                                                                        |             | Alineación: `start`, `center`, `end` o `justify`. Sin ella, la del bloque que lo contiene.                                                                                                                                                                             |
| `wrap`      | `normal \| balance \| pretty`                                                                                                                                                                                                                              |             | Reparto de las líneas: `normal` (por defecto), `balance` (líneas de longitud parecida, para títulos) o `pretty` (sin viudas, para párrafos).                                                                                                                           |
| `truncate`  | `boolean`                                                                                                                                                                                                                                                  |             | Corta el texto en una línea con puntos suspensivos. Necesita un elemento de bloque o con ancho, como un `<p>`.                                                                                                                                                         |
| `class`     | `string`                                                                                                                                                                                                                                                   |             | Clases adicionales, fusionadas con Tailwind Merge: ganan a las de la receta.                                                                                                                                                                                           |
| `atributos` | `HTML`                                                                                                                                                                                                                                                     |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                            |

Snippets: `default`.

### Props de UITextarea

| Prop          | Tipo                  | Por defecto | Descripción                                                                                                                                                     |
| ------------- | --------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid`     | `boolean`             |             | Estado de validación.                                                                                                                                           |
| `describedBy` | `string`              |             | Identificadores de ayuda.                                                                                                                                       |
| `field`       | `UIFormField<string>` |             | El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. |
| `class`       | `string`              |             | Clases adicionales.                                                                                                                                             |
| `model`       | `string`              | ``          | Modelo: enlaza una señal con `model`.                                                                                                                           |
| `atributos`   | `HTML`                |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                     |

### Props de UITextLink

| Prop            | Tipo                                                                                                  | Por defecto | Descripción                                                                                                                                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`          | `string`                                                                                              |             | URL de destino: otra web, un ancla de la página, un `mailto:` o un `tel:`.                                                                                                                                                                                                                                       |
| `external`      | `boolean`                                                                                             |             | Abre el destino en una pestaña nueva (`target="_blank"` y `rel="noopener noreferrer"`), con un icono tras el texto y un aviso para lectores de pantalla (`externalLabel`). Por defecto, `true` si `href` empieza por `http://` o `https://`; `bind:external="false"` abre en la misma pestaña un dominio propio. |
| `to`            | `never`                                                                                               |             | Ruta de la aplicación a la que navega con `<MeekoLink>`, tipada con las rutas del proyecto; sin `to`, `href`.                                                                                                                                                                                                    |
| `params`        | `never`                                                                                               |             | Parámetros de la ruta dinámica (`/users/[id]`); obligatorios cuando los tiene.                                                                                                                                                                                                                                   |
| `search`        | `never`                                                                                               |             | Parámetros de búsqueda de la ruta (`?tab=actividad`), tipados con los que declara.                                                                                                                                                                                                                               |
| `resolve`       | `boolean`                                                                                             |             | Si el `href` pasa por los resolvedores de enlaces de la aplicación, como el prefijo de idioma de `@meekojs/i18n`. `true` por defecto; `bind:resolve="false"` deja el `href` de la ruta tal cual, como `<MeekoLink bind:resolve="false">`.                                                                        |
| `match`         | `exact \| prefix`                                                                                     |             | Cuándo el enlace es el de la página actual (`aria-current`), como en `<MeekoLink>`: `"exact"` (por defecto), sólo en su ruta, o `"prefix"`, también en las rutas que cuelgan de ella.                                                                                                                            |
| `target`        | `_self \| _blank \| _parent \| _top`                                                                  |             | Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`.                                                                                                                                                                                                                          |
| `rel`           | `string`                                                                                              |             | Relación con el destino; gana sobre el valor por defecto de `target="_blank"`.                                                                                                                                                                                                                                   |
| `download`      | `string \| boolean`                                                                                   |             | Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`.                                                                                                                                                                                                                             |
| `color`         | `muted \| default \| primary \| secondary \| success \| info \| warning \| danger \| auto \| inherit` |             | Color: `auto` (el acento de la superficie, por defecto), `default` (el texto del contexto), `muted` (el texto atenuado, que pasa al del contexto bajo el puntero), `inherit` (el del texto que lo rodea) o el paso 11 de un tono (`primary`, `secondary`, `success`, `info`, `warning` o `danger`).              |
| `underline`     | `none \| always \| hover`                                                                             |             | Cuándo se subraya: `always` (por defecto), `hover` (bajo el puntero) o `none`.                                                                                                                                                                                                                                   |
| `size`          | `xs \| sm \| md \| lg \| inherit`                                                                     |             | Tamaño: `inherit` (el del texto que lo rodea, por defecto) o un paso de la escala, `xs`, `sm`, `md` o `lg`.                                                                                                                                                                                                      |
| `weight`        | `inherit \| medium \| semibold`                                                                       |             | Peso: `inherit` (el del texto que lo rodea, por defecto), `medium` o `semibold`.                                                                                                                                                                                                                                 |
| `externalLabel` | `string`                                                                                              |             | Aviso para lectores de pantalla de un enlace externo, tras el texto; por defecto, el de `ui.messages` (`textLink.external`).                                                                                                                                                                                     |
| `class`         | `string`                                                                                              |             | Clases adicionales de la raíz, fusionadas con Tailwind Merge; equivale a `ui.base`.                                                                                                                                                                                                                              |
| `ui`            | `{ base?, start?, end?, icon? }`                                                                      |             | Clases adicionales de cada slot: `base`, `start`, `end`, `icon`.                                                                                                                                                                                                                                                 |
| `atributos`     | `HTML`                                                                                                |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                                                                                                      |

Snippets: `default`, `start`, `end`. Eventos: `click(event)`.

### Props de UIThemeToggle

| Prop       | Tipo                                   | Por defecto | Descripción                                                                                                                                                                                                       |
| ---------- | -------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`     | `select \| cycle`                      |             | `"cycle"` (por defecto), un botón que pasa al tema siguiente; `"select"`, un grupo de radios.                                                                                                                     |
| `themes`   | `readonly ThemeChoice[]`               |             | Elecciones y su orden; por defecto, los temas de la configuración y `"system"` si está activo.                                                                                                                    |
| `labels`   | `Partial<Record<ThemeChoice, string>>` |             | Nombres de cada elección; por defecto, los de `themeToggle.labels` en `ui.messages` y el nombre de los demás temas.                                                                                               |
| `messages` | `ThemeToggleMessages`                  |             | Textos accesibles del botón y del grupo; ganan sobre los de `themeToggle` en `ui.messages`.                                                                                                                       |
| `icons`    | `boolean`                              |             | Con `mode="cycle"`, pinta un icono de `light`, `dark` y `system` en lugar de su nombre, que sigue en el `aria-label`. Un snippet con el nombre de la elección gana sobre el icono, y otro tema muestra su nombre. |
| `class`    | `string`                               |             | Clases del elemento raíz, el `<form>`.                                                                                                                                                                            |
| `id`       | `string`                               |             | `id` del elemento raíz, el `<form>`.                                                                                                                                                                              |
| `ui`       | `{ base?, button?, group?, icon? }`    |             | Clases adicionales de cada slot: `base`, `button`, `group`, `icon`.                                                                                                                                               |

Snippets: `<key>`.

### Props de UIToast

| Prop         | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`       | `string`                                                                          |             | Obligatoria. Mensaje de la notificación.                                                                                                                                                                                                                                                                      |
| `actions`    | `Snippet<[]>`                                                                     |             | Acciones opcionales del aviso.                                                                                                                                                                                                                                                                                |
| `variant`    | `soft \| surface \| outline \| solid`                                             |             | Tratamiento visual: `soft`, `surface`, `outline` o `solid`; `"soft"` por defecto.                                                                                                                                                                                                                             |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"neutral"` por defecto. `danger` se anuncia con `role="alert"`. El host de `UIApp` pinta la notificación, así que `auto` es el acento del contexto de la app, no el de donde se llamó a `useToast().add()`.       |
| `surface`    | `string`                                                                          |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la notificación es un sólido de ese color, con el texto que más contraste le da. Gana a `variant` y `color`. Va en `--ui-surface-source`: la notificación se pinta como `variant="solid"` con el tono `tone-custom`. |
| `duration`   | `number`                                                                          |             | Milisegundos hasta cerrar; cero conserva el aviso. Se pausa con hover o foco.                                                                                                                                                                                                                                 |
| `closeLabel` | `string`                                                                          |             | Nombre accesible del cierre.                                                                                                                                                                                                                                                                                  |
| `ui`         | `{ base?, content?, message?, actions?, dismiss? }`                               |             | Clases adicionales de cada slot: `base`, `content`, `message`, `actions`, `dismiss`.                                                                                                                                                                                                                          |

Snippets: `actions`. Eventos: `dismiss`.

### Props de UIToggle

| Prop            | Tipo                                                                              | Por defecto | Descripción                                                                                                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant`       | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |             | Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`; `"ghost"` por defecto.                                                                                                                 |
| `color`         | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está; `"neutral"` por defecto. Pulsado, un conmutador neutro toma el acento de su superficie. |
| `size`          | `xs \| sm \| md \| lg \| xl`                                                      |             | Tamaño del control, de `xs` a `xl`; `"md"` por defecto.                                                                                                                                                                       |
| `radius`        | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio del contorno, de `none` a `full`; `"md"` por defecto.                                                                                                                                                                   |
| `width`         | `auto \| full`                                                                    |             | Ancho: `auto` (el de su contenido) o `full` (el de su contenedor).                                                                                                                                                            |
| `elevation`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |             | Sombra, de `none` a `2xl`.                                                                                                                                                                                                    |
| `disabled`      | `boolean`                                                                         | `false`     | Desactiva el botón: no recibe foco ni clics y no cambia.                                                                                                                                                                      |
| `class`         | `string`                                                                          |             | Clases adicionales del botón, fusionadas tras las de la receta: ganan en un conflicto.                                                                                                                                        |
| `iconOnly`      | `boolean`                                                                         |             | Contenido sólo de icono: un cuadrado del alto de su tamaño, que requiere un nombre accesible (`ariaLabel`).                                                                                                                   |
| `ariaLabel`     | `string`                                                                          |             | Nombre accesible; obligatorio con `iconOnly`, y sin él, el texto del botón.                                                                                                                                                   |
| `model:pressed` | `boolean`                                                                         | `false`     | Modelo: enlaza una señal con `model:pressed`.                                                                                                                                                                                 |
| `atributos`     | `HTML`                                                                            |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                                                                   |

Snippets: `default`. Eventos: `change(pressed)`, `click(event)`.

### Props de UIToggleGroup

| Prop          | Tipo                                                                              | Por defecto | Descripción                                                                                              |
| ------------- | --------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `items`       | `readonly UIToggleGroupItem<Value>[]`                                             |             | Obligatoria. Los conmutadores, en orden.                                                                 |
| `type`        | `Type`                                                                            |             | `single` (uno como máximo, por defecto) o `multiple` (cualquier número). Decide el tipo del modelo.      |
| `required`    | `boolean`                                                                         |             | Con `type="single"`, pulsar el elegido no lo suelta: siempre queda uno elegido tras la primera elección. |
| `orientation` | `horizontal \| vertical`                                                          |             | Dirección del grupo y de las flechas del teclado: `horizontal` (por defecto) o `vertical`.               |
| `disabled`    | `boolean`                                                                         |             | Desactiva todos los conmutadores.                                                                        |
| `iconOnly`    | `boolean`                                                                         |             | Muestra sólo el icono de los ítems que lo tienen: su `label` es su nombre accesible.                     |
| `variant`     | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |             | Tratamiento visual de los conmutadores; `"outline"` por defecto.                                         |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color de los conmutadores; `"neutral"` por defecto, que pulsado toma el acento de la superficie.         |
| `size`        | `xs \| sm \| md \| lg \| xl`                                                      |             | Tamaño de los conmutadores, de `xs` a `xl`; `"md"` por defecto.                                          |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radio de los extremos del grupo, de `none` a `full`; `"md"` por defecto.                                 |
| `id`          | `string`                                                                          |             | `id` del elemento raíz.                                                                                  |
| `class`       | `string`                                                                          |             | Clases adicionales del elemento raíz; equivale a `ui.base`.                                              |
| `model:value` | `ToggleGroupModel<Value, Type>`                                                   | `undefined` | Modelo: enlaza una señal con `model:value`.                                                              |
| `ui`          | `{ base?, item?, icon? }`                                                         |             | Clases adicionales de cada slot: `base`, `item`, `icon`.                                                 |
| `label`       | `string`                                                                          |             | Nombre accesible del grupo: su `aria-label`.                                                             |
| `labelledBy`  | `never`                                                                           |             | `id` de un título visible que nombra al grupo: su `aria-labelledby`.                                     |

Snippets: `item(item, pressed)`. Eventos: `change(value)`.

### Props de UITooltip

| Prop           | Tipo                                                                                                                                         | Por defecto | Descripción                                                                                                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`         | `string`                                                                                                                                     |             | El texto; o el snippet `default`, para un contenido con formato.                                                                                                                       |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |             | Dónde se abre respecto al disparador; `"top"` por defecto.                                                                                                                             |
| `offset`       | `number`                                                                                                                                     |             | Separación en píxeles entre el disparador y el tooltip; `6` por defecto.                                                                                                               |
| `delay`        | `number`                                                                                                                                     |             | Milisegundos que el puntero espera sobre el disparador antes de abrir; `300` por defecto.                                                                                              |
| `closeDelay`   | `number`                                                                                                                                     |             | Milisegundos antes de cerrar al salir el puntero; `150` por defecto.                                                                                                                   |
| `surface`      | `string`                                                                                                                                     |             | Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la superficie elevada del tooltip. Va en `--ui-surface-source`; véase `UIPopover`. |
| `class`        | `string`                                                                                                                                     |             | Clases del tooltip.                                                                                                                                                                    |
| `triggerClass` | `string`                                                                                                                                     |             | Clases del `<button>` disparador que pinta Meeko.                                                                                                                                      |
| `triggerId`    | `string`                                                                                                                                     |             | `id` del disparador; por defecto, uno de `useId`.                                                                                                                                      |
| `model`        | `boolean`                                                                                                                                    | `false`     | Modelo: enlaza una señal con `model`.                                                                                                                                                  |

Snippets: `default`, `trigger`, `anchor(trigger)`.

### Props de UITrace

| Prop         | Tipo                                                                                                                                    | Por defecto | Descripción                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`      | `readonly UITraceItem[]`                                                                                                                |             | Obligatoria. Los pasos, en orden. Cada uno lleva `id`, `title` y, opcionalmente, `description`, `status`, `icon`, `detail`, `open`, `openable` y un destino (`href` o `to`).        |
| `label`      | `string`                                                                                                                                |             | Nombre accesible de la lista de pasos (`aria-label`); por defecto, el mensaje `trace.label`.                                                                                        |
| `labelledBy` | `string`                                                                                                                                |             | `aria-labelledby` de la lista, si un título visible ya la nombra; sustituye a `label`.                                                                                              |
| `announce`   | `boolean`                                                                                                                               | `true`      | Anuncia el resumen del proceso en una región de estado oculta; `true` por defecto.                                                                                                  |
| `class`      | `string`                                                                                                                                |             | Clases adicionales de la raíz; equivale a `ui.base`.                                                                                                                                |
| `ui`         | `{ base?, list?, item?, rail?, marker?, line?, body?, row?, title?, link?, description?, summary?, chevron?, detail?, action?, live? }` |             | Clases adicionales de cada slot: `base`, `list`, `item`, `rail`, `marker`, `line`, `body`, `row`, `title`, `link`, `description`, `summary`, `chevron`, `detail`, `action`, `live`. |
| `atributos`  | `HTML`                                                                                                                                  |             | Los demás atributos, como `lang` o `dir`, llegan a la raíz.                                                                                                                         |

Snippets: `detail(item)`. Eventos: `open(item)`, `toggle(item, open)`.

<!-- ui-props:end -->
