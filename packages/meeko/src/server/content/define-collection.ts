import type { SitemapEntry } from '../../shared/definitions/sitemap'
import type { Output, Schema } from '../../shared/schema'

import { ApiError, publicIssues } from '../errors'
import { parseMarkdown } from './front-matter'

/**
 * Un contenido de una colección de {@link defineCollection}, en un idioma.
 *
 * @typeParam D Datos validados por el esquema.
 * @typeParam L Idiomas de la colección.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { CollectionEntry } from "@meekojs/meeko/server";
 *
 * const link = ({ slug, data }: CollectionEntry<{ title: string }>) => ({ slug, title: data.title });
 * ```
 */
export interface CollectionEntry<D, L extends string = string> {
	/** Ruta del archivo dentro de la colección, sin idioma ni extensión: `"primeros-pasos"` o `"api/rutas"`. */
	readonly slug: string
	/** Idioma del contenido; texto vacío si la colección no declara `locales`. */
	readonly locale: L
	/** Ruta del archivo, como la da `import.meta.glob`. */
	readonly file: string
	/** Salida del esquema: la cabecera del Markdown o lo que exporta el módulo. */
	readonly data: D
	/** El texto Markdown sin su cabecera, sin renderizar; vacío en un módulo TypeScript. */
	readonly body: string
}

/**
 * Opciones de {@link defineCollection}.
 *
 * @typeParam S Esquema de los datos de cada contenido.
 * @typeParam L Idiomas de la colección.
 * @since 2.0.0
 * @example
 * ```ts
 * import * as v from "valibot";
 * import type { CollectionOptions } from "@meekojs/meeko/server";
 *
 * const schema = v.object({ title: v.string(), updated: v.string() });
 * const options: CollectionOptions<typeof schema, "es" | "en"> = {
 *   dir: "./guides",
 *   files: import.meta.glob("./guides/*.md", { query: "?raw", import: "default" }),
 *   schema,
 *   locales: ["es", "en"],
 *   route: "/guides/[slug]",
 *   lastmod: ({ data }) => data.updated,
 * };
 * ```
 */
export interface CollectionOptions<S extends Schema, L extends string = string> {
	/** Carpeta de la colección, escrita igual que en el patrón de `files`: `"./guides"`. */
	readonly dir: string
	/**
	 * Los archivos, con `import.meta.glob`: los Markdown con `{ query: "?raw", import: "default" }` y los
	 * módulos TypeScript con `{ import: "default" }`. Se pueden unir los dos en un objeto. Sin
	 * `eager`, cada archivo es un fragmento del servidor que se carga al usar la colección.
	 */
	readonly files: Readonly<Record<string, unknown>>
	/** Esquema Standard Schema (Valibot, por ejemplo) de la cabecera del Markdown o del valor del módulo. */
	readonly schema: S
	/**
	 * Idiomas de la colección; el primero es el de por defecto. El idioma de un archivo es su primera
	 * carpeta (`guides/en/inicio.md`) o el final de su nombre (`guides/inicio.en.md`).
	 */
	readonly locales?: readonly L[]
	/**
	 * Ruta de la página de un contenido, como `"/guides/[slug]"` o `"/guides/[...path]"` si hay
	 * subcarpetas. Puede llevar también `[locale]`.
	 */
	readonly route: string
	/** Fecha de la última modificación, para el `<lastmod>` del sitemap: un `Date` o `"2026-10-01"`. */
	readonly lastmod?: (entry: CollectionEntry<Output<S>, L>) => Date | string | undefined
	/**
	 * Admite contenidos que no están en todos los `locales`. Sin ella, cada falta es un error. Si la
	 * ruta no lleva `[locale]`, el prerender y el sitemap sólo incluyen los que están en todos.
	 *
	 * @defaultValue `false`
	 */
	readonly partial?: boolean
}

/**
 * Una colección de contenido. La primera llamada carga y valida todos los archivos; las demás usan
 * el resultado.
 *
 * @typeParam D Datos validados por el esquema.
 * @typeParam L Idiomas de la colección.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { Collection } from "@meekojs/meeko/server";
 *
 * const titles = async (guides: Collection<{ title: string }, "es" | "en">) => (await guides.list("es")).map(({ data }) => data.title);
 * ```
 */
export interface Collection<D, L extends string = string> {
	/**
	 * Los contenidos de un idioma, o de todos sin `locale`, ordenados por `slug`. Un idioma que la
	 * colección no tiene devuelve una lista vacía.
	 */
	readonly list: (locale?: L | (string & {})) => Promise<CollectionEntry<D, L>[]>
	/** Un contenido, o `undefined` si no existe. Sin `locale`, el del idioma por defecto. */
	readonly find: (slug: string, locale?: L | (string & {})) => Promise<CollectionEntry<D, L> | undefined>
	/**
	 * Un contenido, para un loader o el código de servidor de una página. Sin `locale`, el del idioma
	 * por defecto.
	 *
	 * @throws {ApiError} `NOT_FOUND` (404) si no existe: la página responde con su página de error.
	 */
	readonly get: (slug: string, locale?: L | (string & {})) => Promise<CollectionEntry<D, L>>
	/** Los parámetros de cada página, para `prerenderEntries` de `definePage`. */
	readonly prerenderEntries: () => Promise<Readonly<Record<string, string>>[]>
	/** Las URL de la colección con su `lastmod`, para `sitemapEntries` de `definePage`. */
	readonly sitemapEntries: () => Promise<SitemapEntry[]>
}

/** Locale of the entries of a collection without `locales`. */
const noLocale = ''

const extension = /\.[^./]+$/

interface RouteParams {
	readonly slug: string
	/** Whether the slug may hold `/`: the parameter is `[...path]`. */
	readonly rest: boolean
	readonly locale: boolean
}

/** The parameters that `route` takes from an entry. */
function routeParams(route: string): RouteParams {
	const params = [...route.matchAll(/\[(\.\.\.)?([A-Za-z_$][\w$]*)\]/g)].map((match) => ({ name: match[2]!, rest: match[1] !== undefined }))
	const slugs = params.filter(({ name }) => name !== 'locale')
	if (!route.startsWith('/') || slugs.length !== 1) throw new TypeError(`defineCollection: route must be a path with one parameter for the slug, such as "/guides/[slug]", not ${JSON.stringify(route)}`)
	return { slug: slugs[0]!.name, rest: slugs[0]!.rest, locale: params.length > 1 }
}

/** The default export of a module loaded without `import: "default"`; any other value stays. */
function defaultExport(value: unknown): unknown {
	return Object.prototype.toString.call(value) === '[object Module]' && 'default' in (value as object) ? (value as { default: unknown }).default : value
}

/** The slug and the locale of a path inside the collection, without its extension. */
function placeOf(path: string, locales: readonly string[] | undefined): { slug: string; locale: string } | undefined {
	if (!locales) return { slug: path, locale: noLocale }
	const folder = path.indexOf('/')
	if (folder > 0 && locales.includes(path.slice(0, folder))) return { slug: path.slice(folder + 1), locale: path.slice(0, folder) }
	const dot = path.lastIndexOf('.')
	if (dot > path.lastIndexOf('/') + 1 && locales.includes(path.slice(dot + 1))) return { slug: path.slice(0, dot), locale: path.slice(dot + 1) }
	return undefined
}

/** The newest date. One that is not a date wins, so the sitemap reports it instead of hiding it. */
function latest(dates: readonly (Date | string | undefined)[]): Date | string | undefined {
	const time = (date: Date | string): number => {
		const value = date instanceof Date ? date.getTime() : Date.parse(date)
		return Number.isNaN(value) ? Infinity : value
	}
	return dates.reduce((newest, date) => (date !== undefined && (newest === undefined || time(date) > time(newest)) ? date : newest), undefined)
}

/**
 * Declara una colección de contenido escrita en archivos Markdown o TypeScript: valida los datos de
 * cada uno con un esquema, comprueba que están en todos los idiomas y da a la página su contenido, su
 * `404`, sus `prerenderEntries` y sus `sitemapEntries`.
 *
 * Es código de servidor: ponla en `server/` y úsala desde el loader o el `<script server>`. Al
 * navegador sólo llega lo que devuelve la página, no la colección.
 *
 * La cabecera del Markdown (entre dos líneas `---`) admite claves de un nivel con textos, números,
 * booleanos y listas de ellos; para datos anidados, usa un módulo TypeScript. Las fechas llegan como
 * texto. Un archivo inválido detiene `meeko build` si la página usa `prerenderEntries` o
 * `sitemapEntries`, y el error nombra cada archivo y cada campo.
 *
 * @param options La carpeta, los archivos, el esquema, los idiomas y la ruta de la página.
 * @returns La colección. Sus métodos se pueden pasar sueltos a `definePage`.
 * @throws {TypeError} Si `route` no tiene un parámetro para el `slug`, o si `locales` está vacío o repite un idioma.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/content/guides.ts
 * import * as v from "valibot";
 * import { defineCollection } from "@meekojs/meeko/server";
 *
 * export const guides = defineCollection({
 *   dir: "./guides",
 *   files: import.meta.glob("./guides/*.md", { query: "?raw", import: "default" }),
 *   schema: v.object({ title: v.pipe(v.string(), v.maxLength(60)), updated: v.string() }),
 *   locales: ["es", "en"],
 *   route: "/guides/[slug]",
 *   lastmod: ({ data }) => data.updated,
 * });
 *
 * // app/pages/guides/[slug].route.ts
 * export const route = definePage({
 *   render: "prerender",
 *   prerenderEntries: guides.prerenderEntries,
 *   sitemapEntries: guides.sitemapEntries,
 *   load: ({ params }) => guides.get(params.slug, "es"),
 * });
 * ```
 */
export function defineCollection<S extends Schema, const L extends string = ''>(options: CollectionOptions<S, L>): Collection<Output<S>, L> {
	type Entry = CollectionEntry<Output<S>, L>
	const { schema, locales, partial = false, lastmod } = options
	const params = routeParams(options.route)
	if (locales && (!locales.length || new Set(locales).size !== locales.length)) throw new TypeError('defineCollection: locales must list each language once')
	const dir = `${options.dir.replace(/\/+$/, '')}/`
	const languages: readonly string[] = locales ?? [noLocale]
	const defaultLocale = languages[0]!

	/** Reads and validates one file. Rejects with a message without its name. */
	const readEntry = async (file: string, source: unknown): Promise<Entry> => {
		if (!file.startsWith(dir)) throw new Error(`the file is not in ${dir}; write dir as in the pattern of import.meta.glob`)
		const place = placeOf(file.slice(dir.length).replace(extension, ''), locales)
		if (!place) throw new Error(`the file has no language: put it in a folder (${defaultLocale}/) or name it with its ending (.${defaultLocale}), one of ${languages.join(', ')}`)
		if (!params.rest && place.slug.includes('/')) throw new Error(`the slug ${place.slug} has folders: the route ${options.route} needs a parameter such as [...path]`)
		const content = defaultExport(typeof source === 'function' ? await (source as () => unknown)() : source)
		const { data, body } = typeof content === 'string' ? parseMarkdown(content) : { data: content, body: '' }
		const result = await schema['~standard'].validate(data)
		if (result.issues) {
			const issues = publicIssues(result.issues).map(({ path, message }) => (path ? `${path}: ${message}` : message))
			throw new Error(issues.join('\n    ') || 'the data does not match the schema')
		}
		return { slug: place.slug, locale: place.locale as L, file, data: result.value as Output<S>, body }
	}

	const load = async (): Promise<ReadonlyMap<string, ReadonlyMap<string, Entry>>> => {
		const problems: string[] = []
		const read = await Promise.all(
			Object.entries(options.files).map(([file, source]) =>
				readEntry(file, source).catch((error: unknown) => {
					problems.push(`${file}: ${error instanceof Error ? error.message : String(error)}`)
					return undefined
				}),
			),
		)
		const bySlug = new Map<string, Map<string, Entry>>()
		for (const entry of read) {
			if (!entry) continue
			const versions = bySlug.get(entry.slug) ?? new Map<string, Entry>()
			const repeated = versions.get(entry.locale)
			if (repeated) problems.push(`${entry.file}: repeats ${repeated.file}`)
			bySlug.set(entry.slug, versions.set(entry.locale, entry))
		}
		// A file that failed would also count as missing: the languages are checked once every file is valid.
		if (!partial && !problems.length) {
			for (const [slug, versions] of bySlug) {
				const missing = languages.filter((locale) => !versions.has(locale))
				if (missing.length) problems.push(`${[...versions.values()][0]!.file}: ${slug} is missing in ${missing.join(', ')}`)
			}
		}
		if (problems.length)
			throw new Error(
				`The collection ${dir} is not valid:\n${problems
					.sort()
					.map((problem) => `  - ${problem}`)
					.join('\n')}`,
			)
		return new Map([...bySlug].sort(([left], [right]) => (left < right ? -1 : 1)))
	}

	let loaded: ReturnType<typeof load> | undefined
	const entries = (): ReturnType<typeof load> => (loaded ??= load())
	const find = async (slug: string, locale: string = defaultLocale): Promise<Entry | undefined> => (await entries()).get(slug)?.get(locale)

	/** The params of each page of the route, with the entries it shows: one per language, or all of them. */
	const pages = async (): Promise<{ params: Record<string, string>; versions: Entry[] }[]> =>
		[...(await entries())].flatMap(([slug, versions]) => {
			if (params.locale) return [...versions].map(([locale, entry]) => ({ params: { locale, [params.slug]: slug }, versions: [entry] }))
			return versions.size === languages.length ? [{ params: { [params.slug]: slug }, versions: [...versions.values()] }] : []
		})

	return {
		list: async (locale) => [...(await entries()).values()].flatMap((versions) => [...versions.values()].filter((entry) => locale === undefined || entry.locale === locale)),
		find,
		async get(slug, locale) {
			const entry = await find(slug, locale)
			if (!entry) throw new ApiError('NOT_FOUND', 404)
			return entry
		},
		prerenderEntries: async () => (await pages()).map((page) => page.params),
		sitemapEntries: async () =>
			(await pages()).map(({ params: pageParams, versions }) => {
				const date = lastmod && latest(versions.map((entry) => lastmod(entry)))
				return { params: pageParams, ...(date === undefined ? {} : { lastmod: date }) }
			}),
	}
}
