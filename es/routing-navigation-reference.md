# Navegación: detalles técnicos

Contratos completos y casos especiales. Para los usos habituales, empieza por la [guía breve](routing-navigation.md).

## `<MeekoOutlet />` y `<MeekoLink>`

Desde `1.2`, Meeko incluye estas etiquetas sin import. `<MeekoLink>` no reemplaza al `<a>`: el router intercepta ambos por su `href` cuando apuntan a una ruta interna. La etiqueta aporta construcción y comprobación de rutas, además de `aria-current` automático.

- **`<MeekoOutlet />`** pinta, en `app/app.meeko` y en los layouts (`app/layouts/*.meeko` o `+layout.meeko`), el layout o la página que van dentro. Lee el `outlet` que Meeko pasa, así que el layout no necesita declarar `defineProps<{ outlet }>()`. Hasta `1.4`, si declaraba sus props, `outlet` debía estar entre ellas; desde `1.5`, un layout con `<MeekoOutlet />` declara sólo las suyas (`defineProps<{ title?: string }>()`) y Meeko añade `outlet` a su `ComponentProps`. Equivale a `<component is="props.outlet">`: el navegador conserva el layout entre rutas y sólo cambia lo que hay dentro. En otro componente, o con atributos o contenido, da `MEEK104`.
- **`<MeekoLink to="/users/[id]" bind:params="{ id: user.id }" bind:search="{ tab: 'perfil' }">`** renderiza un `<a>` cuyo `href` construye `href()`: `to` sólo admite rutas que existen, las rutas dinámicas exigen `bind:params` con sus claves y `bind:search` añade la query string. `meeko check` y el editor marcan el error en el atributo (`Argument of type '"/nowhere"' is not assignable…`). En la ruta activa (la misma ruta sin query ni fragmento) añade `aria-current="page"`, que la navegación actualiza; con `match="prefix"`, también marca su sección (véase más abajo). El resto de atributos y los hijos pasan al `<a>` tal cual: `class`, `target`, `rel`, `aria-*`, `data-*` y `on:click`. `href` y `bind:href` no se admiten, porque el enlace lo construye `to` (`MEEK105`).
- **`match`: la página o la sección.** Desde `1.5`, `match="exact"` (por defecto) marca el enlace sólo en su ruta, y `match="prefix"`, también en las rutas que están por debajo. En su propia ruta el enlace lleva `aria-current="page"`, y en una ruta por debajo, `aria-current="true"`, que significa «el elemento actual de un conjunto»: la sección en la que está la página. La comparación es por segmentos completos, sobre las rutas codificadas como `href()` y sin query ni fragmento: `/dashboard` cubre `/dashboard/stats` y `/dashboard/r%201`, pero no `/dashboards`; `/dash` no cubre `/dashboard`. `to="/"` sólo coincide exacta, también con `match="prefix"`, porque si no marcaría todas las páginas. En una ruta dinámica, la sección es la de sus `params`: `<MeekoLink to="/users/[id]" bind:params="{ id: '7' }" match="prefix">` cubre `/users/7/posts`, no `/users/8/posts`. `match` admite `bind:match` con una expresión de tipo `"exact" | "prefix"`; otro valor estático es `MEEK105`. El valor sale en el HTML del servidor, la hidratación no lo cambia y la navegación lo actualiza, también en un layout que el navegador conserva.
- **Resolvedores de enlaces: idioma y otros prefijos.** Desde `1.8`, el `href` pasa por los resolvedores que registran los plugins y módulos con [`app.resolveLink`](framework.md#plugins-de-aplicación). Con `@meekojs/i18n`, `<MeekoLink to="/guide">` apunta a `/en/guide` en una página `/en/…` y a `/guide` en el idioma por defecto, sin escribir el prefijo; `hreflang="es"` (o `bind:hreflang`, o la clave `hreflang` de `bind`) fuerza otro idioma y queda además en el `<a>`. `bind:resolve="false"` deja el `href` de `href()` tal cual, para un enlace que no debe cambiar; `resolve="false"` estático es `MEEK105`. El tipado de `to`, `params` y `search`, `aria-current` (con el `href` resuelto, así que `/guide` está activo en `/en/guide`) y la navegación del cliente no cambian. Sin resolvedores, el `href` es el de `href()`.

```html
<!-- /en/guide en una página /en/…, /guide en el idioma por defecto -->
<MeekoLink to="/guide">Guía</MeekoLink>
<!-- /guide en cualquier idioma -->
<MeekoLink
	to="/guide"
	hreflang="es"
>
	Versión en español
</MeekoLink>
<MeekoLink
	to="/admin"
	bind:resolve="false"
>
	Administración
</MeekoLink>
```

- **Tipos de sus props.** Desde `1.4`, `@meekojs/meeko/framework` exporta `MeekoLinkProps<K>` (`to`, `params` y `search` de la ruta `K`; desde `1.5`, también `match`, y desde `1.8`, `resolve`), `MeekoOutletProps` (sin props) y `MeekoThemeToggleProps` (las de [`<MeekoThemeToggle>`](framework.md#meekothemetoggle)), y `RouteId`, el ID de cualquier ruta de la aplicación (el tipo de `to`). Todos se autoimportan: los tipos de las props donde se usan los componentes, como los [tipos de cada componente](framework.md#tipos-de-cada-componente), y `RouteId` en todo el proyecto, como `href`. El editor muestra las props en el hover de las etiquetas y abre su tipo con «Ir a definición». Sirven para tipar un componente que recibe una ruta, sin import:

```html
<!-- app/components/NavLink.meeko -->
<script lang="ts">
	const props = defineProps<{ href: MeekoLinkProps['to']; label: string }>()
</script>
<template><a bind:href="href(props.href)">{props.label}</a></template>
```

`MeekoLinkProps["to"]` y `RouteId` son el mismo tipo: la unión de las rutas que declara `.meeko/types/routes.d.ts` (`meeko check`, `meeko dev`), o `string` sin esas declaraciones. `<NavLink href="/nowhere">` es un error de tipos en el padre. Un tipo del proyecto con uno de esos nombres (por ejemplo, en `app/types`) tiene prioridad.

```html
<!-- app/layouts/default.meeko -->
<template>
	<header>
		<MeekoLink
			to="/"
			class="brand"
		>
			Inicio
		</MeekoLink>
		<MeekoLink
			to="/users/[id]"
			bind:params="{ id: session.userId }"
		>
			Mi perfil
		</MeekoLink>
	</header>
	<main><MeekoOutlet /></main>
</template>

<style scoped>
	a[aria-current='page'] {
		font-weight: 700;
	}
</style>
```

Un menú de secciones marca la sección en todas sus páginas y, de forma distinta, la página exacta. El CSS distingue los dos valores de `aria-current`, los mismos que leen los lectores de pantalla:

```html
<!-- app/layouts/default.meeko -->
<template>
	<nav aria-label="Secciones">
		<MeekoLink
			to="/"
			match="prefix"
		>
			Inicio
		</MeekoLink>
		<MeekoLink
			to="/dashboard"
			match="prefix"
		>
			Panel
		</MeekoLink>
		<MeekoLink
			to="/users"
			match="prefix"
		>
			Usuarios
		</MeekoLink>
		<MeekoLink
			to="/settings"
			match="prefix"
		>
			Ajustes
		</MeekoLink>
	</nav>
	<main><MeekoOutlet /></main>
</template>

<style scoped>
	/* La sección de la página actual: /dashboard/stats marca «Panel». */
	nav a[aria-current='true'] {
		border-bottom: 2px solid currentColor;
	}
	/* La página exacta: /dashboard marca «Panel» con más peso. */
	nav a[aria-current='page'] {
		border-bottom: 2px solid currentColor;
		font-weight: 700;
	}
</style>
```

En `/dashboard/stats`, «Panel» lleva `aria-current="true"`; en `/dashboard`, `aria-current="page"`; en `/dashboards`, ninguno de los dos, y «Inicio» sólo se marca en `/`. Para un enlace o un componente propio, `useRoute().isActive()` aplica la misma regla (véase [Ruta actual](#ruta-actual)).

En el editor, `to="` sugiere las rutas del proyecto y lleva a su página con Ctrl+clic. `meeko init-framework` genera el shell y el layout con estas etiquetas.

Un proyecto anterior a `1.2` con un componente propio llamado `MeekoLink` o `MeekoOutlet` (en `app/components`, de un módulo o importado o declarado en el `<script>`) lo conserva: la etiqueta es ese componente, con sus props, y no la de Meeko. `meeko check`, `meeko build` y el editor lo avisan con `MEEK106`; renombre el componente para usar la etiqueta propia.

## Enlaces, anclas y scroll

`mountClientApp` convierte en navegación cliente los clics en enlaces del mismo origen hacia una ruta de la aplicación, también los del HTML insertado con `html`. Un enlace a un fragmento de la página actual (`#seccion`, o `/docs#seccion` estando en `/docs`) no se intercepta: el navegador desplaza la página y añade la entrada al historial sin volver a pedir ni renderizar la página, y volver atrás o adelante entre esos fragmentos tampoco la renderiza. `app.navigate("#seccion")` hace lo mismo.

Una navegación nueva empieza arriba de la página o, si su URL tiene un fragmento que nombra un elemento (`id` o `name`), en ese elemento, de forma inmediata aunque la página use `scroll-behavior: smooth`. Una navegación con `replace` sólo se desplaza al fragmento, si lo hay. Si la petición de datos de una navegación recibe HTML en lugar de un payload (un hosting estático que sirve el `index.html` prerenderizado, un proxy o una CDN), Meeko carga ese documento en vez de fallar.

Atrás y adelante devuelven al lector a la posición que tenía en cada entrada del historial, aunque tenga un fragmento; una entrada sin posición guardada va a su fragmento, si lo hay. La posición se aplica junto con el DOM de la página, antes del primer frame y dentro de la View Transition. Si aún no cabe porque falta contenido, como un valor de `defer`, Meeko espera hasta 10 s a que llegue, y lo deja si el lector u otro código mueven la página o si se navega a otra. Al recargar o volver desde otro documento, restaura el navegador.

Para ello Meeko pone `history.scrollRestoration` en `manual`, añade `meekoEntry` a `history.state` y guarda las posiciones en `sessionStorage`, y conserva lo demás que haya en `history.state`. Si escribes en él, mantén lo que ya hay: `history.replaceState({ ...history.state, propio: 1 }, '')`. Solo se recuerda el desplazamiento de la ventana, no el de un contenedor propio. No hay una opción para controlar este desplazamiento: si necesitas otra posición, desplázate después de que termine `app.navigate()`.

**Armazón con una zona que se desplaza.** Si la página no se desplaza como documento sino un elemento (un armazón a la altura de la ventana con `overflow: auto`), marca ese elemento con `data-meeko-scroll`. El router lo trata como a la ventana: una navegación nueva lo sube arriba (o lleva a su ancla), atrás y adelante le devuelven la posición de cada entrada del historial, y una recarga también. Sin el atributo, el router sólo mueve la ventana y la página nueva se queda a la altura de la anterior. Cuenta el primero del documento. `UILayoutDashboard scroll="main"` ya lo pone; no hay que hacer nada con él.

```html
<div class="shell">
	<aside>…</aside>
	<main
		data-meeko-scroll
		class="h-dvh overflow-auto"
	>
		<MeekoOutlet />
	</main>
</div>
```

### Precarga del código al apuntar a un enlace

`mountClientApp` registra en el documento, una sola vez, listeners delegados (no hay uno por enlace) para `mouseover`/`mouseout`, `focusin`, `pointerdown` y `touchstart`. Cuando el lector señala un enlace interno, llama a `loadPage` con el archivo de la página de destino y con los de sus layouts, el mismo cargador que usa la navegación, de modo que el clic encuentra los módulos ya importados:

- El cursor debe quedarse 65 ms sobre el enlace; salir antes, o moverlo a otro, cancela la espera. El foco de teclado, `pointerdown` y `touchstart` descargan de inmediato.
- Sólo descarga el código: no ejecuta loaders ni middleware, no carga los módulos de opciones de ruta y no pide datos, así que no tiene efectos en el servidor. Para pedir también los datos, véase [Precarga de los datos al apuntar a un enlace](#precarga-de-los-datos-al-apuntar-a-un-enlace).
- Actúa sobre los enlaces que el router navegaría: mismo origen, con una ruta de la aplicación, sin `download`, sin un `target` distinto de `_self` y que no apunten a un fragmento de la página actual. Cada ruta se pide una vez; si la importación falla, la siguiente señal la intenta de nuevo y la navegación sigue informando del error como siempre.
- No hace nada si `navigator.connection.saveData` es `true` o `effectiveType` es `2g` o `slow-2g` (cuando el navegador expone esa API), ni durante SSR.
- `data-meeko-prefetch="false"` en un enlace lo excluye de la precarga; el clic navega igual.
- `app.dispose()` retira los listeners y cancela la espera pendiente.

### Precarga de los datos al apuntar a un enlace

Desde `1.14`, un enlace puede pedir además, con la misma señal (65 ms de cursor quieto, foco, `pointerdown` o `touchstart`), los datos de navegación de su destino. Es opcional y por enlace, con el atributo `data-meeko-prefetch="data"`, que sirve igual en `<a>` y en `<MeekoLink>`:

```html
<MeekoLink
	to="/orders/[id]"
	bind:params="{ id: order.id }"
	data-meeko-prefetch="data"
>
	Ver pedido
</MeekoLink>
```

Sin el atributo, el enlace sólo descarga el código, como hasta ahora. La precarga de datos reutiliza exactamente la petición de la navegación: la misma URL con `Accept: application/meeko+json` (o el archivo `index.meeko.json` con `serverData: "static"`), un `GET` con `credentials: "same-origin"`. El servidor ejecuta su middleware y sus loaders igual que si fuera el clic. La navegación posterior a esa misma URL (ruta y query; el fragmento no cuenta) usa la respuesta precargada, o se une a la petición si aún está en curso, en lugar de pedirla otra vez. El middleware de ruta del navegador se sigue ejecutando al hacer clic, antes de usar la respuesta; si detiene o redirige la navegación, la respuesta se descarta.

Reglas:

- Una respuesta precargada se usa como máximo una vez y caduca a los 10 s desde que se pidió; después, el clic hace su petición normal. Sólo se guarda una: apuntar a otro enlace con datos descarta la anterior.
- Se descarta, y su petición se aborta, ante cualquier invalidación (`invalidate()`, `useRoute().refresh()` o la cabecera `x-meeko-invalidate`), una escritura de `api.*` o `rpc.*` (cualquier método distinto de `GET` y toda llamada RPC salvo las de `useRpcQuery`), el envío de un formulario del documento, un cambio del token CSRF de la sesión (`<meta name="meeko-csrf-token">`, que un inicio o cierre de sesión renueva) o una navegación a otra URL. Al terminar una navegación se descarta lo que no haya usado.
- La comprobación de sesión lee el token CSRF de la propia pestaña. Un cierre o cambio de sesión hecho en otra pestaña no lo renueva en esta, así que no descarta la respuesta precargada, que puede usarse durante sus 10 s de vigencia. En páginas sensibles a ello, no actives la precarga de datos en sus enlaces.
- Una petición fallida, una redirección, un error HTTP (también un `404`) o una respuesta HTML no navega ni muestra nada: se descarta sin seguirla y el clic hace su petición normal, que la trata como siempre.
- Nunca ejecuta loaders ni efectos del navegador por adelantado. Por eso no actúa en las rutas `render: "client"`, ni en un host que pasa `loadRoute` o sin `serverData`: sus datos vienen de un loader del navegador.
- No actúa sobre la página actual, durante una navegación pendiente, con `saveData` o en conexiones `2g` o `slow-2g`.
- `app.dispose()` aborta la petición en curso y libera la respuesta guardada.

Úsalo en enlaces que el lector suele abrir y cuyos loaders son baratos e idempotentes: cada señal puede costar una petición al servidor aunque el lector no haga clic. Un `fetch` propio con `POST` fuera de `api.*` y `rpc.*` no descarta la precarga; en ese caso, llama a `invalidate()` tras la escritura o no actives la precarga de datos en esos enlaces.

## View Transitions nativas

Activa las transiciones de navegación cliente en `meeko.config.ts`:

```ts
export default defineMeekoConfig({
	viewTransitions: true,
})
```

La opción es booleana y está desactivada por defecto. Meeko carga la página, sus módulos y sus datos antes de iniciar `document.startViewTransition()`, y coloca dentro del callback el cambio de DOM y de head. No anima SSR, la hidratación inicial ni los cambios de fragmento de la página actual. Funciona con enlaces internos y atrás/adelante. Sin la API, con la pestaña oculta o con `prefers-reduced-motion: reduce`, navega normalmente.

Tampoco anima una página demasiado grande: por encima de 4.000 elementos, en la página de origen o en la de destino, navega sin transición. En un documento así, con una pantalla de alta densidad o en un teléfono, cada frame de la transición bloquea la página durante segundos. Si la grande es la de destino, Meeko captura la página de origen y salta la animación al aplicar el cambio. Si llamas a `document.startViewTransition()` por tu cuenta, comprueba lo mismo con [`isTooLargeToAnimate`](reference/utils/istoolargetoanimate.md).

El navegador proporciona una transición básica; personaliza la animación desde `app/styles/main.css` con CSS nativo:

```css
.project-surface {
	view-transition-name: project-surface;
}

::view-transition-group(project-surface) {
	animation-duration: 280ms;
	animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
}
```

Usa el mismo `view-transition-name` en el elemento de origen y destino. Cada nombre debe ser único entre los elementos visibles de una página; los duplicados pueden impedir la animación, aunque la navegación se completa. No se necesita una directiva ni un componente envolvente. Consulta la [API nativa](https://developer.mozilla.org/en-US/docs/Web/API/Document/startViewTransition).

Desde `1.8`, la transición de una navegación lleva el tipo `meeko-route`, así el CSS la distingue de la que inicia un componente. Da nombre a un elemento sólo durante las navegaciones:

```css
html:active-view-transition-type(meeko-route) .tabs-indicator {
	view-transition-name: tabs-indicator;
}
```

Un navegador sin tipos de transición (Chrome anterior a 125, Safari anterior a 18.2, Firefox anterior a 147) anima igual la navegación e ignora esas reglas.

Para desactivar o activar una navegación concreta, usa `app.navigate('/projects', { viewTransition: false })` en un host que dispone del `ClientApp` devuelto por `mountClientApp`. Los enlaces admiten un atributo HTML estándar, tanto en `<MeekoLink>` como en `<a>`:

```html
<MeekoLink
	to="/projects"
	data-meeko-view-transition="false"
>
	Abrir sin transición
</MeekoLink>
```

`data-meeko-view-transition="true"` activa ese enlace aunque la opción global esté desactivada; movimiento reducido sigue teniendo prioridad. La promesa de navegación espera al cambio de DOM, sin esperar al final de la animación. Una navegación posterior o desmontar la aplicación omite la animación anterior; una actualización abortada no puede sustituir la página nueva. Los fallos de animación no se convierten en fallos de navegación; los errores del render siguen propagándose como antes.

Esta opción controla cambios dentro del mismo documento. Las navegaciones a documentos nuevos pueden usar `@view-transition { navigation: auto; }` en las hojas de ambas páginas del mismo origen, sujeto al soporte del navegador y a las reglas de esa API. Los modales de UI mantienen sus animaciones locales y no necesitan capturas de toda la página. El ejemplo `/transitions` de la web pública `apps/ui` incluye una superficie compartida entre lista y detalle, además de enlaces sin transición.

### Elementos que sólo están en una de las dos páginas

Si un elemento con `view-transition-name` existe sólo en la página de origen o sólo en la de destino, su grupo tiene una única captura: `::view-transition-old(nombre)` o `::view-transition-new(nombre)`. El fundido de esa captura hereda la duración y el relleno de su `::view-transition-group`. Por eso, si desactivas la animación del grupo, algo habitual en una cabecera fija que no debe moverse:

```css
::view-transition-group(header) {
	animation: none;
}
```

la captura no se anima: al ir a un layout sin cabecera, la antigua sigue pintada encima de la página nueva hasta que acaba toda la transición, y al volver la nueva aparece de golpe. Meeko no añade estilos propios a la transición, así que da a esas capturas sueltas un fundido corto en `app/styles/main.css`:

```css
@keyframes app-fade-out {
	to {
		opacity: 0;
	}
}

@keyframes app-fade-in {
	from {
		opacity: 0;
	}
}

html:active-view-transition-type(meeko-route)::view-transition-old(*):only-child {
	animation: 150ms ease-out both app-fade-out;
}

html:active-view-transition-type(meeko-route)::view-transition-new(*):only-child {
	animation: 150ms ease-in both app-fade-in;
}
```

`:only-child` sólo afecta a los grupos con una captura; los elementos presentes en ambas páginas conservan su animación. Fija la duración y `both` en la propia regla, porque no pueden heredarse de un grupo con `animation: none`. Si un elemento necesita otro efecto, escribe su regla con el mismo prefijo y su nombre en lugar de `*`, como `html:active-view-transition-type(meeko-route)::view-transition-old(header):only-child`: el nombre la hace más específica. Con `prefers-reduced-motion: reduce`, Meeko navega sin transición y estas reglas no se aplican; si inicias tus propias transiciones, comprueba esa preferencia tú. En un navegador sin tipos de transición la regla no coincide y se mantiene el comportamiento anterior; quita `html:active-view-transition-type(meeko-route)` del selector si quieres aplicarla también a las transiciones de tus componentes.

## Estado de navegación

`useNavigation()` devuelve `{ pending }`, una señal de sólo lectura que vale `true` desde que empieza una navegación hasta que su página se confirma, falla o se cancela, incluida la primera carga de una página `"client"` y la carga de los `await useApi`/`await useRpcQuery` de la página nueva (véase [Navegación y `render: "client"`](framework.md#navegación-y-render-client)). En SSR y fuera de `mountClientApp` vale siempre `false`. Desde `1.7` se autoimporta, como `useRoute` (un export propio con ese nombre tiene prioridad).

```ts
import { useNavigation } from '@meekojs/meeko/framework'

const nav = useNavigation()
// <p if:when="nav.pending.value">Cargando…</p>
```

### Atributos `data-navigating` y `data-pending`

Desde `1.10`, mientras `pending` vale `true`, Meeko pone también dos atributos en el documento, para estilar la navegación sólo con CSS:

- **`data-navigating` en `<html>`** (`document.documentElement`), vacío, en cualquier navegación del cliente: un clic en un enlace, `app.navigate()`, una redirección, atrás y adelante, y la primera carga de una página `"client"`.
- **`data-pending` en el `<a>` pulsado**, vacío, cuando la navegación empezó con un clic en un `<MeekoLink>` o en un `<a href>` interno que Meeko intercepta. Atrás, adelante y las navegaciones desde código no marcan ningún enlace. Si otra navegación empieza antes, el enlace anterior pierde el atributo y lo recibe el nuevo, si lo hay.

Los dos se quitan cuando la navegación se confirma, falla o se cancela, y al liberar la aplicación (`dispose()`). Nunca están en el HTML del servidor, así que no afectan a la hidratación. Una navegación sólo de fragmento no los pone.

```css
/* Atenúa el enlace pulsado mientras carga su página. */
a[data-pending] {
	opacity: 0.6;
	cursor: progress;
}

html[data-navigating] main {
	transition: opacity 0.2s 0.15s;
	opacity: 0.7;
}
```

[`useNavigation`](reference/composables/usenavigation.md#atributos-para-css) tiene una barra de progreso con retardo.

## Navegación programática

Desde `1.10`, `navigate(target, options)` navega desde el código de un componente o un composable del navegador por el mismo router que `<MeekoLink>`: middleware de ruta, datos de la página, `useNavigation().pending`, historial, scroll y View Transitions. Se autoimporta en el código de `app/` que llega al navegador y, como no lee el contexto del componente, también sirve en un manejador de eventos, un temporizador o después de un `await`. Sustituye a `window.location.assign`, que recarga el documento.

```html
<script lang="ts">
	const props = defineProps<{ userId: string }>()
	async function save() {
		await api.users.update.post({ body: { id: props.userId } })
		await navigate({ to: '/users/[id]', params: { id: props.userId }, search: { saved: 1 }, hash: 'perfil' })
	}
</script>
```

- **Destino tipado.** Recibe lo mismo que `<MeekoLink>`: `to` (sólo rutas que existen), `params` (obligatorios en una ruta dinámica y prohibidos en las demás), `search`, `hash` (sin `#`), `hreflang` y `resolve`, que pasan por los resolvedores de enlaces como en la etiqueta. `meeko check` marca una ruta inexistente o unos `params` que faltan (`TS2769`).
- **URL como texto.** `navigate("/users/42?tab=a")` acepta cualquier URL relativa o absoluta, sin comprobarla con las rutas. Una URL de otro origen o sin página se carga como documento (`location.assign`, o `location.replace` con `replace: true`), como un enlace. Sólo sigue `http:` y `https:`: otro esquema rechaza con `TypeError`, la misma regla que las redirecciones de middleware.
- **Opciones.** `replace: true` sustituye la entrada del historial; `viewTransition` activa o desactiva la View Transition de esa navegación.
- **Resultado.** Una `Promise<boolean>`, la de `app.navigate()`: `true` cuando la página nueva se confirma y `false` si se cancela (otra navegación, `beforeNavigate`, un middleware que bloquea) o la URL se carga como documento. Rechaza con el error si falla; la página anterior sigue visible.
- **Servidor.** En SSR, en un loader, en el código de nivel superior o en un middleware de servidor, lanza un error que remite a `redirect()`. Fuera de una aplicación montada con `mountClientApp` lanza el mismo error. Una llamada durante la hidratación espera a que el router esté listo.

Véase [navigate](reference/utils/navigate.md).

## Parámetros de búsqueda como estado

Desde `1.10`, `useSearchParam(name, initial, { schema, history })` devuelve una señal editable enlazada a un parámetro de la query string de la ruta confirmada. Se autoimporta en el código de `app/` que llega al navegador.

```html
<script lang="ts">
	import * as v from 'valibot'

	const tab = useSearchParam('tab', 'perfil')
	const page = useSearchParam('page', 1, { schema: v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1)) })
</script>

<template>
	<button on:click="() => (tab.value = 'actividad')">Actividad</button>
	<button on:click="() => page.value++">Página siguiente</button>
</template>
```

- **Lectura.** Sale de la query de `useRoute().url`, con el mismo momento que `useRoute()`: cambia cuando una navegación se confirma, también por el historial. El `schema` (un Standard Schema síncrono) recibe el texto del parámetro, o una lista si la clave se repite, y su salida da el tipo. Sin el parámetro o con un valor que el schema rechaza, la señal vale `initial`; nunca lanza por la URL. Sin `schema`, el valor es el texto (el primero, si se repite) e `initial` debe ser un texto.
- **Escritura.** Navega a la misma URL con el parámetro cambiado, conservando los demás parámetros y el fragmento, por el router: se ejecutan el middleware de ruta y los datos de la página, como al seguir un enlace a esa URL. Por defecto sustituye la entrada del historial; `history: "push"` añade otra. El valor igual a `initial`, `null` y `undefined` quitan el parámetro; una lista repite la clave y una fecha se escribe con `toISOString()`. La señal devuelve el valor escrito mientras la navegación está pendiente y vuelve al de la URL si falla o se cancela. Dos escrituras seguidas se acumulan en una URL.
- **SSR e hidratación.** En SSR lee la query de la petición y es de sólo lectura: escribir lanza un error. La hidratación lee lo mismo que el servidor, sin desajustes.
- **Lo que se vuelve a montar.** Como cualquier navegación, la página se vuelve a montar con la URL nueva y los layouts se conservan. Un campo de texto de la página que escribe en cada tecla pierde el foco: escriba al enviar o en `on:change`.

`useRoute().search` sigue siendo el `search` que validó la página; `useSearchParam` lee la URL, así que también sirve para un parámetro que el schema de `definePage({ search })` no declara. Véase [useSearchParam](reference/composables/usesearchparam.md).

## Ruta actual

Desde `1.2`, `useRoute()` devuelve la ruta confirmada que renderiza el componente, con una señal de sólo lectura por valor (tipo `RouteState`):

| Campo                                | Valor                                                                                                                                                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`                                | URL relativa al origen, como cadena: `pathname`, `search` y, en el navegador, el fragmento (`/users/42?tab=a#bio`). No lleva el origen, así que coincide en un HTML prerenderizado en otro dominio.                   |
| `path`                               | `pathname`, codificado como en `location.pathname` (`/users/42`).                                                                                                                                                     |
| `id`                                 | ID de la ruta en el manifiesto (`"/users/[id]"`), o `null` en la página `404` de `app/error.meeko` para una URL sin ruta.                                                                                             |
| `params`                             | Parámetros de la ruta, con la misma forma que recibe la página (validados por su schema).                                                                                                                             |
| `search`                             | Parámetros de búsqueda, con la misma forma que recibe la página; en la página `404`, la query string con las claves repetidas en arrays.                                                                              |
| `isActive(to, { params?, prefix? })` | Desde `1.5`, una función, no una señal: si la ruta `to` está activa, con la regla de `<MeekoLink match>`. Devuelve `"page"` en la ruta exacta y, con `prefix: true`, `"true"` en una ruta por debajo; si no, `false`. |

Se autoimporta en las aplicaciones (un export propio llamado `useRoute` en `app/composables` u otra carpeta de autoimports tiene prioridad sobre el del framework) y, como `useNavigation`, puede llamarse también desde código anidado que se ejecuta con el componente (un composable, un `computed`, un `effect` u `onMounted`), pero no desde un manejador de eventos, un temporizador ni el callback de una promesa, donde no hay raíz activa: ahí lanza (`useNavigation` devuelve un estado fijo con `pending` en `false`); pídela en el script y úsala en el manejador. Funciona en páginas, layouts, `app/app.meeko`, `app/error.meeko` y sus componentes:

- **SSR.** Los valores son los de la petición, también en las rutas `"prerender"` y `"stream"` y en los layouts de una ruta `"client"`. El servidor no recibe el fragmento, así que en SSR `url` nunca lo lleva.
- **Hidratación.** El navegador hidrata con los mismos valores que el SSR, sin desajustes, también cuando el HTML se renderizó para otra URL: el `404.html` del adaptador `static`, que el hosting sirve en cualquier URL inexistente, o una página prerenderizada que un hosting estático sirve con cualquier query string. El payload lleva la URL del render (campo opcional `url`, desde `1.6`). Justo después de la hidratación, `url` y `path` pasan a ser los de la dirección del navegador, con su `#fragmento`; en la página `404` también `search`, y en una página, `params` y `search` siguen siendo los que validó el servidor.
- **Navegación.** Los valores cambian sólo cuando una navegación se confirma, a la vez que el outlet, nunca mientras `useNavigation().pending` vale `true`; la página anterior se libera antes de que se actualicen los efectos que leen la ruta. También cambian al volver atrás o adelante en el historial y en una navegación sólo de fragmento, donde `path` se mantiene y cambia `url`. El render previo que carga los `await` de datos de la página nueva ya ve la ruta de destino.
- **Fuera de una aplicación.** Fuera de un render del framework o de `mountClientApp` (por ejemplo, en una prueba unitaria con `renderToString`), `useRoute()` lanza un error que lo explica, en lugar de inventar una ruta; pase la ruta al componente como prop en esas pruebas.

**`isActive`.** Desde `1.5`, `route.isActive(to, { params, prefix })` dice si una ruta está activa con la misma regla que [`<MeekoLink match>`](#meekooutlet--y-meekolink), para los enlaces y componentes propios. `to` es un `RouteId` y `params`, los de esa ruta, con el tipo de `href()`: obligatorios en una ruta dinámica, no admitidos en las demás, y una ruta que no existe es un error de tipos. Devuelve `"page"` cuando la ruta confirmada es la de `to`, `"true"` con `prefix: true` cuando está por debajo de ella por segmentos completos, y `false` en otro caso; `"/"` sólo coincide exacta. Ignora la query string y el fragmento y compara las rutas codificadas. El resultado sirve tal cual para `bind:aria-current`, porque `bind:` elimina el atributo cuando el valor es `false`, y como condición, porque `"page"` y `"true"` son verdaderos. Lee `path`, así que la plantilla, un `computed` o un `effect` que lo usan se actualizan al navegar; en SSR y al hidratar devuelve lo mismo, sin desajustes.

Un layout con barra lateral marca así la sección activa, igual en el HTML del servidor y después de cada navegación:

```html
<!-- app/layouts/default.meeko -->
<script lang="ts">
	const route = useRoute()
	const links = [
		{ to: '/', label: 'Inicio' },
		{ to: '/users', label: 'Usuarios' },
		{ to: '/settings', label: 'Ajustes' },
	] as const
	const inSettings = computed(() => route.isActive('/settings', { prefix: true }) !== false)
</script>

<template>
	<aside>
		<nav>
			<a
				each:of="links"
				each:as="link"
				each:key="link.to"
				bind:href="href(link.to)"
				bind:aria-current="route.isActive(link.to, { prefix: true })"
			>
				{link.label}
			</a>
		</nav>
		<p if:when="inSettings.value">Los cambios se guardan al salir.</p>
	</aside>
	<main><MeekoOutlet /></main>
</template>
```

Los componentes recibidos como props mantienen la dirección del contrato: un componente que exige `label` no satisface un outlet que puede renderizarlo sin `label`. `meeko check` diagnostica la expresión que pasa el componente. Al guardar un módulo TypeScript importado por un `.meeko` abierto, la extensión de VS Code vuelve a comprobar sus diagnósticos y tokens semánticos.
