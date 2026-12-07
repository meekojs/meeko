/**
 * Formato de los comentarios de hidratación que el SSR y cada render del navegador escriben en el
 * HTML, y que la hidratación lee para encontrar los nodos de cada región. Es la única fuente de
 * los nombres: el compilador, el runtime de render, la hidratación, los teleports y el servidor lo
 * importan de aquí. Es interno: sólo lo interpretan el servidor y el navegador del mismo build.
 *
 * Una región es un comentario de apertura y el cierre común `<!--/m-->`, hermanos en el mismo
 * padre: el cierre de una región es el primero que deja equilibradas las aperturas y los cierres
 * entre sus hermanos, así que las regiones anidadas no necesitan repetir su tipo ni su ID. La
 * apertura es `m`, la letra del tipo y el ID que el compilador da a la región en su plantilla:
 *
 * - `mc<id>`: un componente hijo, seguido de su estado en JSON cuando lo transfiere (`mc0{"n":1}`);
 * - `mt<id>`: un texto con una expresión, salvo que ese texto sea todo el contenido de su elemento
 *   y tenga una sola expresión (`<li>{item.label}</li>`): entonces no lleva marcadores y la
 *   hidratación lo encuentra por el `data-meeko` del elemento;
 * - `mi<id>`: una condición (también el hueco de `load:lazy`);
 * - `mf<id>`: una lista, y `mr<id><clave>` cada fila, con el token de su clave (`n…` o `s…`, de
 *   `keyToken` del runtime), salvo que la fila sea un solo elemento (`<li each:of>`): desde 1.16 la
 *   fila es ese elemento, sin marcadores, y la hidratación la reconoce por su posición;
 * - `ms<id>`: el contenido de un snippet en el hijo que lo pinta;
 * - `mp<id>`: el sitio de un `<MeekoTeleport>`, y `mo` o `mo:<clave>` su contenido.
 *
 * Dos comentarios sueltos, sin cierre, completan el formato: `mq:<clave>`, la referencia al contenido
 * de un teleport que el servidor llevó a su destino, y `mw`, un hijo que espera sus datos.
 *
 * Ningún comentario de la aplicación se confunde con un marcador: el HTML de `html="…"` va en un
 * elemento que la hidratación nunca recorre, y el compilador escribe los comentarios de la
 * plantilla con {@link templateCommentData}, que nunca devuelve un marcador.
 */

/** Tipos de región y la letra que los identifica en el HTML. */
export const regionLetters = {
	component: 'c',
	for: 'f',
	if: 'i',
	item: 'r',
	portal: 'o',
	snippet: 's',
	teleport: 'p',
	text: 't',
} as const

/** Tipo de una región de hidratación. */
export type RegionKind = keyof typeof regionLetters

/** Contenido del comentario que cierra cualquier región. */
export const REGION_END = '/m'

/** Comentario que cierra cualquier región. */
export const REGION_END_HTML = `<!--${REGION_END}-->`

/** Contenido del comentario de un hijo que se monta cuando cargan sus datos. */
export const WAITING_MARKER = 'mw'

/** Apertura de una región: `m`, la letra del tipo y el ID; `mo` del contenido de un teleport no lleva ID. */
const regionStartPattern = /^m(?:[cfirspt]\d|o(?::|$))/

const kindsByLetter: Readonly<Record<string, RegionKind>> = Object.fromEntries(Object.entries(regionLetters).map(([kind, letter]) => [letter, kind as RegionKind]))

/** Contenido del comentario que abre la región `kind` con el ID `id` (sin la clave ni el estado). */
export function regionStart(kind: Exclude<RegionKind, 'portal'>, id: number): string {
	return `m${regionLetters[kind]}${id}`
}

/** `content` entre la apertura `start` (el contenido de su comentario) y el cierre común. */
export function regionHtml(start: string, content: string): string {
	return `<!--${start}-->${content}${REGION_END_HTML}`
}

/** Apertura de la fila de clave `key` (un token `n…` o `s…`) de la lista `id`. */
export function itemStart(id: number, key: string): string {
	return `${regionStart('item', id)}${key}`
}

/** Apertura del contenido de un teleport: `mo` en su sitio, `mo:<clave>` en su destino. */
export function portalStart(key?: string): string {
	return key === undefined ? 'mo' : `mo:${key}`
}

/** Comentario que deja en su sitio un teleport cuyo contenido el servidor llevó a su destino. */
export function portalReference(key: string): string {
	return `mq:${key}`
}

/** La clave de la referencia `data` de un teleport, o `undefined` si `data` no es una. */
export function portalReferenceKey(data: string): string | undefined {
	return /^mq:([\w-]+)$/.exec(data)?.[1]
}

/** Si `data` es el contenido de un comentario que abre una región. */
export function isRegionStart(data: string): boolean {
	return regionStartPattern.test(data)
}

/** El tipo de la región que abre `data`, o `undefined` si no abre ninguna. */
export function regionKindOf(data: string): RegionKind | undefined {
	return isRegionStart(data) ? kindsByLetter[data[1]!] : undefined
}

/** Si `data` puede leerse como un marcador de hidratación: una apertura, el cierre o un comentario suelto. */
export function isHydrationMarker(data: string): boolean {
	return isRegionStart(data) || data === REGION_END || data === WAITING_MARKER || data.startsWith('mq:')
}

/**
 * Nombre legible de un marcador para los errores de hidratación (`if 3`, `component 0`, `list
 * item 2`); el propio contenido si no es un marcador.
 */
export function describeMarker(data: string): string {
	const kind = regionKindOf(data)
	if (!kind) return data === REGION_END ? 'region end' : data
	if (kind === 'portal') return data.length > 2 ? `teleport content ${data.slice(3)}` : 'teleport content'
	const id = /^\d+/.exec(data.slice(2))?.[0] ?? ''
	return `${kind === 'item' ? 'list item' : kind === 'for' ? 'list' : kind} ${id}`
}

/**
 * Contenido de un comentario de la plantilla que el HTML escribe tal cual, salvo que pueda leerse
 * como un marcador de hidratación: entonces lleva un espacio delante y la hidratación lo ignora.
 */
export function templateCommentData(data: string): string {
	return isHydrationMarker(data) ? ` ${data}` : data
}
