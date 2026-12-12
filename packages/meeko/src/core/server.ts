import type { HtmlContentNamespace } from './html-content'

import { normalizeHtmlContent } from './html-content'

/** The characters {@link escapeHtml} escapes; most text has none and skips the replacements. */
const htmlUnsafe = /[&<>"']/

/**
 * Escapa texto dinámico antes de insertarlo en HTML escrito a mano, como contenido o como valor de un
 * atributo entre comillas. Una plantilla `.meeko` ya lo hace sola.
 *
 * @param value Valor que se convierte en texto.
 * @returns El texto con `&`, `<`, `>` y las comillas escapados.
 * @since 2.0.0
 * @example
 * ```ts
 * import { escapeHtml } from "@meekojs/meeko/server";
 *
 * const title = `<h1>${escapeHtml(name)}</h1>`;
 * ```
 */
export function escapeHtml(value: unknown): string {
	const text = String(value)
	if (!htmlUnsafe.test(text)) return text
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

/**
 * Contenido SSR de un `<textarea>` o un `<title>` con expresiones: el texto completo escapado, sin
 * marcadores, que el navegador mostraría como texto. En `<textarea>` repite un salto de línea
 * inicial, que el analizador HTML descarta.
 *
 * @internal
 */
export function textElementContent(tag: string, text: string): string {
	return escapeHtml(tag === 'textarea' && text.startsWith('\n') ? `\n${text}` : text)
}

/**
 * Contenido de la directiva `html="expresión"`: el HTML de la expresión **sin escapar**; `null` y
 * `undefined` dejan el elemento vacío. Es inseguro con contenido no confiable, que podría ejecutar
 * scripts en la página (XSS).
 *
 * Con `tag`, el HTML se normaliza en el contexto de ese elemento para que no salga de él al
 * analizar el documento: se cierran las etiquetas abiertas, se descartan los cierres sobrantes y
 * el contenido que el navegador sacaría del elemento (un `<div>` dentro de un `<p>`) deja el
 * elemento vacío, para que el navegador lo llene al hidratar. Véase `normalizeHtmlContent`.
 *
 * @throws {TypeError} Si el valor no es una cadena, `null` ni `undefined`.
 */
export function rawHtml(value: string | null | undefined, tag?: string, namespace?: HtmlContentNamespace): string {
	if (value === null || value === undefined) return ''
	if (typeof value !== 'string') throw new TypeError(`html="..." expects a string of HTML, null or undefined, not ${typeof value}`)
	if (tag === undefined) return value
	const normalized = normalizeHtmlContent(value, tag, namespace)
	renderedHtml?.set(value, normalized !== '' && renderedHtml.get(value) !== false)
	return normalized
}

/** Values of `html` of the server document being rendered; see {@link collectRenderedHtml}. */
let renderedHtml: Map<string, boolean> | undefined

/**
 * @internal Runs a synchronous server render and records in `values` every value of `html`: `true`
 * if all its elements show it in the HTML, `false` if the SSR left any of them empty, for the
 * browser to fill it on hydration from the payload.
 */
export function collectRenderedHtml<T>(values: Map<string, boolean>, render: () => T): T {
	const previous = renderedHtml
	renderedHtml = values
	try {
		return render()
	} finally {
		renderedHtml = previous
	}
}

/**
 * Boolean attributes of the standard: `booleanAttributeNames` of `src/shared/html-data/attribute-names.ts`,
 * which `core` cannot import (it is the lowest layer); `tests/html-attributes.test.ts` keeps both equal.
 */
export const booleanAttributeNames = 'allowfullscreen alpha async autofocus autoplay checked controls credentialless default defer disabled disablepictureinpicture disableremoteplayback formnovalidate headingreset inert ismap itemscope loop multiple muted nomodule novalidate open playsinline readonly required reversed scoped seamless selected shadowrootclonable shadowrootcustomelementregistry shadowrootdelegatesfocus shadowrootserializable switch typemustmatch webkitdirectory'

// Built on first use.
let booleanAttributes: ReadonlySet<string> | undefined

/** Nombre CSS de una clave de objeto: `backgroundColor`, `font-size` o `--custom`. */
function stylePropertyName(name: string): string {
	if (name.startsWith('--')) return name
	if (name === 'cssFloat') return 'float'
	const kebab = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
	return kebab.startsWith('ms-') ? `-${kebab}` : kebab
}

/** Convierte un objeto de estilos en declaraciones estables para SSR, hidratación y actualizaciones. */
function styleObjectValue(value: object): string | null {
	const declarations: string[] = []
	for (const [key, raw] of Object.entries(value)) {
		if (raw === false || raw === null || raw === undefined) continue
		const name = stylePropertyName(key)
		if (!/^(?:--[\w-]+|-?[_a-zA-Z][\w-]*)$/.test(name)) throw new TypeError(`Invalid CSS property name: ${key}`)
		declarations.push(`${name}: ${String(raw)}`)
	}
	return declarations.length ? declarations.join('; ') : null
}

/**
 * Texto de `class` de un valor dinámico, con la semántica de `clsx`: un texto o un número se
 * escriben tal cual; `null`, `undefined` y los booleanos se omiten; un array, también anidado, une
 * sus fragmentos con espacios; un objeto aporta cada clave cuyo valor es verdadero, en su orden.
 * Dentro de un array o un objeto, los fragmentos vacíos se omiten. `null` si no queda ninguna clase.
 */
function classValue(value: unknown): string | null {
	if (value === null || value === undefined || typeof value === 'boolean') return null
	if (typeof value !== 'object') return String(value)
	const classes: string[] = []
	collectClasses(value, classes)
	return classes.length ? classes.join(' ') : null
}

/** Adds the non-empty fragments of a nested `class` value to `classes`, in order. */
function collectClasses(value: unknown, classes: string[]): void {
	if (value === null || value === undefined || typeof value === 'boolean') return
	if (Array.isArray(value)) {
		for (const item of value) collectClasses(item, classes)
		return
	}
	if (typeof value === 'object') {
		for (const [key, enabled] of Object.entries(value)) {
			const name = key.trim()
			if (enabled && name) classes.push(name)
		}
		return
	}
	const text = String(value).trim()
	if (text) classes.push(text)
}

/**
 * Convierte un valor de atributo dinámico en su forma DOM; null lo elimina. Un atributo booleano
 * del estándar (`disabled`, `open`…) se escribe vacío con un valor verdadero. `hidden`, booleano
 * hasta `1.8` y hoy enumerado, conserva esa regla salvo con un texto no vacío, que se escribe tal
 * cual: `"until-found"` lo oculta hasta que la búsqueda de la página lo encuentra.
 *
 * Desde `1.9`, en un atributo que lleva una URL (`href`, `xlink:href`, `src`, `action`,
 * `formaction`, `poster`…) un esquema `javascript:`, `vbscript:` o `data:` (salvo `data:image/*` en
 * `src` y `poster`) se escribe {@link blockedUrl}, igual que la URL de un `content` con la forma de
 * `<meta http-equiv="refresh">`. Desde `1.10`, también los valores de una animación SVG (`to`,
 * `from`, `by` y cada elemento de `values`), que con `attributeName="href"` son una URL.
 *
 * Desde `1.10`, `class` admite arrays anidados y objetos `{ clase: condición }`, como `clsx`, y
 * omite `true`; `style` admite un objeto de declaraciones.
 */
export function attributeValue(name: string, value: unknown): string | null {
	booleanAttributes ??= new Set(booleanAttributeNames.split(' '))
	if (booleanAttributes.has(name)) return value ? '' : null
	if (name === 'hidden') return typeof value === 'string' && value !== '' ? value : value ? '' : null
	if (name === 'class') return classValue(value)
	if (name === 'style' && typeof value === 'object' && value !== null && !Array.isArray(value)) return styleObjectValue(value)
	if (value === null || value === undefined || value === false) return null
	return safeUrlAttribute(name, String(value))
}

/**
 * Valor inerte que sustituye a una URL con un esquema que ejecuta código o crea un documento
 * (`javascript:`, `vbscript:`, `data:`) en un atributo dinámico que lleva una URL.
 *
 * @since 1.9.0
 * @example
 * ```ts
 * attributeValue("href", "javascript:alert(1)") === blockedUrl; // true
 * attributeValue("href", "mailto:ana@example.com"); // "mailto:ana@example.com"
 * ```
 */
export const blockedUrl = 'about:invalid#meeko-unsafe-url'

/** Attributes of HTML, SVG and MathML whose value the browser navigates to or loads as a URL. */
const urlAttributes = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'poster', 'cite', 'background', 'data', 'ping', 'manifest', 'codebase', 'longdesc', 'classid', 'archive', 'profile', 'icon', 'lowsrc', 'dynsrc'])

/** Where `data:image/*` loads an image, which runs no script in the page. */
const imageUrlAttributes = new Set(['src', 'poster'])

/**
 * Values of an SVG animation (`<animate>`, `<set>`…): with `attributeName="href"` they become the
 * URL of the animated attribute. `values` is a list separated by `;`. They hold no URL elsewhere.
 */
const animationValueAttributes = new Set(['to', 'from', 'by', 'values'])

/** The `content` of `<meta http-equiv="refresh">`: a delay, a separator and the URL, with an optional `url=` and quote. */
const refreshContent = /^[\t\n\f\r ]*[\d.]+(?:[\t\n\f\r ]*[;,][\t\n\f\r ]*|[\t\n\f\r ]+)(?:url[\t\n\f\r ]*=[\t\n\f\r ]*)?["']?([\s\S]*)$/i

/** Keys of `${attribute} ${scheme}` already warned about, once per process. */
const warnedUrls = new Set<string>()

/**
 * The scheme the browser reads in `value`, lowercase, or `undefined` for a relative URL. As the URL
 * parser does, it skips leading C0 controls and spaces and drops every tab and line break.
 */
function urlScheme(value: string): string | undefined {
	const normalized = value.replace(/^[\u0000- ]+/, '').replace(/[\t\n\r]/g, '')
	return /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(normalized)?.[1]?.toLowerCase()
}

/** Whether `value`, a URL of the attribute `name`, runs a script or creates a document. */
function unsafeUrl(name: string, value: string): string | undefined {
	const scheme = urlScheme(value)
	if (scheme === 'javascript' || scheme === 'vbscript') return scheme
	if (scheme !== 'data') return undefined
	const image = /^data:image\//i.test(value.replace(/^[\u0000- ]+/, '').replace(/[\t\n\r]/g, ''))
	return image && imageUrlAttributes.has(name) ? undefined : scheme
}

/** Whether this process runs a production build, where the warning stays silent. */
function production(): boolean {
	try {
		// Vite replaces the whole expression in the browser bundle; without it, `process` may not exist.
		return process.env.NODE_ENV === 'production'
	} catch {
		return false
	}
}

/**
 * The value of a dynamic attribute with its URL checked: in an attribute that carries a URL (and in
 * the URL of a `content` shaped like a `<meta http-equiv="refresh">`), a `javascript:`, `vbscript:`
 * or `data:` scheme (but `data:image/*` in `src` and `poster`) becomes {@link blockedUrl}. SSR,
 * hydration and updates all read it from {@link attributeValue}, so they always agree.
 */
function safeUrlAttribute(name: string, value: string): string {
	const lower = name.toLowerCase()
	let scheme: string | undefined
	if (urlAttributes.has(lower)) scheme = unsafeUrl(lower, value)
	// As in `src`, `data:image/*` passes: an animated `href` of an `<image>` may load one.
	else if (animationValueAttributes.has(lower)) scheme = (lower === 'values' ? value.split(';') : [value]).map((item) => unsafeUrl('src', item)).find((item) => item !== undefined)
	else if (lower === 'content') {
		const url = refreshContent.exec(value)?.[1]
		if (url !== undefined) scheme = unsafeUrl('href', url)
	}
	if (scheme === undefined) return value
	const key = `${lower} ${scheme}`
	if (!warnedUrls.has(key) && !production()) {
		warnedUrls.add(key)
		// Only the scheme: the value may be long or come from a visitor.
		console.warn(`Meeko: se ha bloqueado una URL ${scheme}: en el atributo ${lower}; se escribe ${blockedUrl}. Para ejecutar código al pulsar, usa on:click.`)
	}
	return blockedUrl
}

/** Genera un atributo HTML dinámico con escape seguro para SSR. */
export function renderAttribute(name: string, value: unknown): string {
	if (!/^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/.test(name)) throw new TypeError(`Invalid attribute name: ${name}`)
	const resolved = attributeValue(name, value)
	return resolved === null ? '' : ` ${name}="${escapeHtml(resolved)}"`
}

/** The path of a value in the messages of {@link checkJson}: `$` and its keys, as in `$.list.0`. */
function jsonError(problem: string, keys: readonly string[], suffix = ''): TypeError {
	let path = '$'
	for (const key of keys) path += `.${key}`
	return new TypeError(`${problem} at ${path}${suffix}`)
}

/**
 * Checks that JSON carries `value` faithfully. `keys` is the path to it and `ancestors` the objects
 * that contain it; both are stacks shared by the whole walk, and the path text is only built for
 * the message of a failure.
 */
function checkJson(value: unknown, keys: string[], ancestors: object[]): void {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return
	if (typeof value === 'number') {
		if (Number.isFinite(value)) return
		throw jsonError('Non-finite number', keys)
	}
	if (typeof value !== 'object') throw jsonError('Non-serializable value', keys)
	if (ancestors.includes(value)) throw jsonError('Circular reference', keys)
	const array = Array.isArray(value)
	const prototype: unknown = Object.getPrototypeOf(value)
	if (!array && prototype !== Object.prototype && prototype !== null) throw jsonError('Non-plain object', keys)
	if (Object.hasOwn(value, 'toJSON')) throw jsonError('Custom toJSON', keys)
	if (array) {
		for (let index = 0; index < value.length; index++) {
			if (!Object.hasOwn(value, index)) throw jsonError('Sparse array', keys, `[${index}]`)
		}
	}
	ancestors.push(value)
	for (const key of Reflect.ownKeys(value)) {
		if (typeof key !== 'string') throw jsonError('Symbol key', keys)
		const descriptor = Object.getOwnPropertyDescriptor(value, key)
		if (!descriptor?.enumerable) continue
		keys.push(key)
		if (!('value' in descriptor)) throw jsonError('Accessor property', keys)
		checkJson(descriptor.value, keys, ancestors)
		keys.pop()
	}
	ancestors.pop()
}

/**
 * Throws the `TypeError` of {@link serializeJson} when JSON cannot carry `value` faithfully, without
 * writing its text: for a value that is only checked here and serialized later. Internal.
 */
export function assertJson(value: unknown): void {
	checkJson(value, [], [])
}

/**
 * The value a JSON client reads back from {@link serializeJson}: the same checks, and a fresh copy
 * that skips the escaping and the text a same-process caller does not need. Internal.
 */
export function jsonCopy(value: unknown): unknown {
	assertJson(value)
	return JSON.parse(JSON.stringify(value)) as unknown
}

/** The characters {@link serializeJson} escapes; most payloads have none and skip the replacements. */
const scriptUnsafe = /[<>&\u2028\u2029]/

/**
 * Serializa props y estado para enviarlos al navegador dentro de una etiqueta `<script>`. Comprueba
 * que el valor se represente fielmente en JSON (rechaza `undefined`, funciones, números no finitos,
 * ciclos, accesores, `toJSON`, arrays dispersos e instancias de clase) y escapa `<`, `>`, `&`,
 * U+2028 y U+2029.
 *
 * @param value Valor que se envía.
 * @returns JSON seguro para insertar en HTML.
 * @throws {TypeError} Si el valor no se puede representar fielmente en JSON.
 * @example
 * ```ts
 * import { serializeJson } from "@meekojs/meeko";
 * import { renderWithState } from "./Counter.meeko";
 *
 * const props = { initial: 1 };
 * const { html, state } = renderWithState(props);
 * const page = `<div id="counter">${html}</div>
 * <script type="application/json" id="counter-state">${serializeJson({ props, state })}</script>`;
 * ```
 * @see https://meekojs.com/docs/api#módulo-generado
 */
export function serializeJson(value: unknown): string {
	assertJson(value)
	const json = JSON.stringify(value)
	if (json === undefined) throw new TypeError('Value cannot be serialized to JSON')
	if (!scriptUnsafe.test(json)) return json
	return json.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}
