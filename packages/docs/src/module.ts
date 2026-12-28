import type {} from '@meekojs/i18n/module'
import type { MeekoModuleContext } from '@meekojs/meeko/framework'
import type * as CodeTags from 'meeko-docs-content/content/code-tags'
import type * as Highlight from 'meeko-docs-content/content/highlight'

import { defineMeekoModule } from '@meekojs/meeko/framework'
import { docsLocales } from 'meeko-docs-content/locale'
import { moderationEndpoint } from 'meeko-docs-content/moderation/shared'
import { importTypeScript } from 'meeko-docs/import-typescript'
import { existsSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

import type * as ExampleCode from './example-code'
import type * as ImportedValues from './imported-values'

/** Opciones del módulo en `meeko.config.ts`: `modules: ['meeko-docs']` y `docs: { site: 'ui' }`. */
export interface DocsModuleOptions {
	/**
	 * La web en la base de documentación (`ui` o `i18n`). Con ella, el Shell aplica la moderación
	 * del dashboard (páginas ocultas y destacadas) y muestra sus avisos, leídos de `DATABASE_URL`;
	 * sin ella, o sin base de datos, la web funciona igual sin moderación. También activa las
	 * métricas (vistas, búsquedas del filtro y «¿Te sirvió?»), que `DOCS_METRICS=off` desactiva;
	 * la web declara sus endpoints en `server/api/docs/*.post.ts`.
	 */
	readonly site?: 'i18n' | 'ui'
}

declare module '@meekojs/meeko/framework' {
	interface MeekoConfig {
		/** Opciones de `meeko-docs`, que se registra con `modules: ['meeko-docs']`. */
		readonly docs?: DocsModuleOptions
	}
}

/** Base documental privada del monorepo; no forma parte de los paquetes publicados. */
export default defineMeekoModule<DocsModuleOptions>({
	meta: { name: 'meeko-docs', configKey: 'docs', compatibility: { meeko: '>=2 <3' } },
	setup(options, meeko) {
		meeko.addComponentsDir(new URL('./app/components', import.meta.url), { exclude: ['**/internal/**'] })
		meeko.addStylesheet(new URL('./app/styles/docs.css', import.meta.url))
		addCodeHighlighting(meeko)
		addExamples(meeko)
		const site = options?.site
		if (site !== undefined) {
			if (site !== 'ui' && site !== 'i18n') throw new TypeError(`meeko-docs: site must be "ui" or "i18n", not ${String(site)}`)
			meeko.addPlugin({ src: new URL('./runtime/moderation.server.ts', import.meta.url), options: { site } })
			// La moderación en JSON por idioma (`/en` para el inglés), sin caché, que el navegador vuelve a
			// pedir tras cada navegación.
			for (const locale of docsLocales) meeko.addServerHandler({ route: moderationEndpoint(site, locale), handler: new URL('./runtime/endpoint.ts', import.meta.url) })
			// Vistas por beacon y estado del widget «¿Te sirvió?» (DATABASE_URL, DOCS_METRICS).
			meeko.addPlugin({ src: new URL('./metrics/plugin.ts', import.meta.url) })
			addModeratedSitemap(meeko, site)
		}
	},
})

/**
 * Highlights the code of `<DocsCode>` while building, with the same Shiki as the documentation of
 * the site (`meeko-docs-content`). Shiki stays out of the bundles: it reads the TextMate grammar
 * that `meeko-docs-content` keeps (a copy of the extension's), which a deployed web does not carry. It loads the first
 * time a component uses the tag. The chunk of each page carries the HTML of its own blocks.
 */
function addCodeHighlighting(meeko: MeekoModuleContext): void {
	let tools: ReturnType<typeof loadCodeTools> | undefined
	const highlighted = new Map<string, { html: string; label: string }>()
	meeko.addVitePlugin({
		name: 'meeko-docs:code',
		// `order: 'pre'` runs before Meeko compiles the component: this hook sees the template source.
		transform: {
			order: 'pre',
			async handler(this: { addWatchFile(file: string): void }, code: string, id: string) {
				const file = id.split('?')[0]!
				if (!file.endsWith('.meeko') || !code.includes('<DocsCode')) return undefined
				const { blockLanguage, codeAliases, codeLanguage, createHighlight, importedValues, transformCodeTags } = await (tools ??= loadCodeTools())
				const highlight = await createHighlight()
				const values = await importedValues(
					code,
					file,
					(module, chain) => importTypeScript(module, import.meta.url, chain),
					(source) => this.addWatchFile(source),
				)
				// `const code = locale === 'en' ? englishExamples : examples`: the example in the page's language.
				const aliases = codeAliases(code, file)
				const text = (name: string, key: string): string | undefined => {
					const value = (values.get(name) as Record<string, unknown> | undefined)?.[key]
					return typeof value === 'string' ? value : undefined
				}
				const result = transformCodeTags(code, file, {
					tag: 'DocsCode',
					evaluate(expression) {
						const [name, key] = expression.split('.')
						if (!name || !key) return undefined
						const alias = aliases.get(name)
						if (!alias) return text(name, key)
						const whenTrue = text(alias.whenTrue, key)
						const whenFalse = text(alias.whenFalse, key)
						return whenTrue !== undefined && whenFalse !== undefined ? { condition: alias.condition, whenTrue, whenFalse } : undefined
					},
					highlight(text, label) {
						const cacheKey = `${label ?? ''}\0${text}`
						let block = highlighted.get(cacheKey)
						if (!block) {
							const language = blockLanguage(codeLanguage(text, label), text)
							block = { html: String(highlight(text, language.lang)), label: language.label }
							highlighted.set(cacheKey, block)
						}
						return block
					},
				})
				return result === undefined ? undefined : { code: result, map: null }
			},
		},
	})
}

/**
 * The highlighter and the tag transform of `meeko-docs-content` and the values of `./imported-values`,
 * which `./import-typescript` loads. Only a build or `meeko dev` get here; `meeko start` never transforms a
 * component.
 */
async function loadCodeTools() {
	const parent = import.meta.url
	const [{ blockLanguage, createHighlight }, { codeAliases, codeLanguage, transformCodeTags }, { importedValues }] = (await Promise.all([importTypeScript('meeko-docs-content/content/highlight', parent), importTypeScript('meeko-docs-content/content/code-tags', parent), importTypeScript(new URL('./imported-values.ts', parent).href, parent)])) as [typeof Highlight, typeof CodeTags, typeof ImportedValues]
	return { blockLanguage, codeAliases, codeLanguage, createHighlight, importedValues, transformCodeTags }
}

const examplesModule = 'virtual:meeko-docs/examples/'

/**
 * The code of each `<DocsExample>`, taken while building from the page that shows it (`./example-code`), so the page never
 * writes it twice. An `open` one goes in the page. The others are a module per page and language, which only comes when a
 * reader asks for the code of one: highlighted, the examples of a page weigh more than the page.
 */
function addExamples(meeko: MeekoModuleContext): void {
	const { catalogs = {} } = meeko.config.i18n ?? {}
	const locales = Object.keys(catalogs)
	let tools: ReturnType<typeof loadExampleTools> | undefined

	/** The messages of a language, from the catalogs of the site, and the files they come from. */
	function readTexts(locale: string) {
		const files = (catalogs as Readonly<Record<string, Readonly<Record<string, string>>>>)[locale] ?? {}
		const read = new Map<string, unknown>()
		const text = (key: string): string | undefined => {
			const [namespace] = key.split('.')
			const file = resolve(meeko.rootDir, files[namespace!] ?? files.common ?? '')
			if (!read.has(file)) read.set(file, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
			const value = key.split('.').reduce<unknown>((messages, part) => (messages as Record<string, unknown> | undefined)?.[part], read.get(file))
			return typeof value === 'string' ? value : undefined
		}
		return { files: read, text }
	}

	/** `DemoNotices` is `app/components/Demo/Notices.meeko`. */
	const demoFile = (name: string) => resolve(meeko.rootDir, `app/components/Demo/${name.slice('Demo'.length)}.meeko`)
	const demoComponent: ExampleCode.ExampleComponents = (name) => {
		const filename = demoFile(name)
		return name.startsWith('Demo') && existsSync(filename) ? { filename, source: readFileSync(filename, 'utf8') } : undefined
	}

	async function highlightExample(source: string, file: string, id: string, text: ExampleCode.ExampleText): Promise<string> {
		const { blockLanguage, createHighlight, exampleCode } = await (tools ??= loadExampleTools())
		const code = exampleCode(source, file, id, text, demoComponent)
		return String((await createHighlight())(code, blockLanguage('html', code).lang))
	}

	meeko.addVitePlugin({
		name: 'meeko-docs:examples',
		resolveId: (id: string) => (id.startsWith(examplesModule) ? `\0${id}` : undefined),
		async load(this: { addWatchFile(file: string): void }, id: string) {
			if (!id.startsWith(`\0${examplesModule}`)) return undefined
			const [locale, ...path] = id.slice(examplesModule.length + 1).split('/')
			const file = resolve(meeko.rootDir, `${path.join('/')}.meeko`)
			const source = readFileSync(file, 'utf8')
			const { files, text } = readTexts(locale!)
			const { exampleTags } = await (tools ??= loadExampleTools())
			const examples: Record<string, string> = {}
			for (const tag of exampleTags(source, file)) if (!tag.open) examples[tag.id] = await highlightExample(source, file, tag.id, text)
			const demos = [...source.matchAll(/\bDemo[A-Z]\w*/g)].map(([name]) => demoFile(name)).filter((demo) => existsSync(demo))
			for (const watched of [file, ...files.keys(), ...demos]) this.addWatchFile(watched)
			return `export default ${JSON.stringify(examples)}`
		},
		// Before Meeko compiles the component, as the plugin above.
		transform: {
			order: 'pre',
			async handler(this: { addWatchFile(file: string): void }, code: string, id: string) {
				const file = id.split('?')[0]!
				if (!file.endsWith('.meeko') || !code.includes('<DocsExample')) return undefined
				const { exampleTags } = await (tools ??= loadExampleTools())
				const path = relative(meeko.rootDir, file).replaceAll('\\', '/').slice(0, -'.meeko'.length)
				// What a reader sees is what the page says, without what another plugin (the icons) has already written in `code`.
				const source = readFileSync(file, 'utf8')
				let result = code
				for (const tag of exampleTags(code, file).reverse()) {
					let attribute: string
					if (tag.open) {
						const blocks = await Promise.all(
							locales.map(async (locale) => {
								const { files, text } = readTexts(locale)
								const html = await highlightExample(source, file, tag.id, text)
								for (const watched of files.keys()) this.addWatchFile(watched)
								return `${JSON.stringify(locale)}: ${JSON.stringify(html)}`
							}),
						)
						attribute = `bind:highlighted="${attributeText(`{ ${blocks.join(', ')} }`)}"`
					} else attribute = `bind:load="{ ${locales.map((locale) => `'${locale}': () => import('${examplesModule}${locale}/${path}')`).join(', ')} }"`
					result = `${result.slice(0, tag.attributesAt)} ${attribute}${result.slice(tag.attributesAt)}`
				}
				return result === code ? undefined : { code: result, map: null }
			},
		},
	})
}

const attributeText = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

async function loadExampleTools() {
	const parent = import.meta.url
	const [{ blockLanguage, createHighlight }, { exampleCode, exampleTags }] = (await Promise.all([importTypeScript('meeko-docs-content/content/highlight', parent), importTypeScript(new URL('./example-code.ts', parent).href, parent)])) as [typeof Highlight, typeof ExampleCode]
	return { blockLanguage, createHighlight, exampleCode, exampleTags }
}

const sitemapModule = 'virtual:meeko-docs-sitemap'
const resolvedSitemapModule = `\0${sitemapModule}`

/**
 * `/sitemap.xml` servido con la moderación vigente (`./runtime/sitemap.ts`), con las URL de las rutas
 * sin parámetros. Un archivo de `sitemap: true` se serviría antes que este handler, sin moderación y
 * para siempre, así que la opción es un error. Sin origen público no hay sitemap, como en `meeko build`.
 */
function addModeratedSitemap(meeko: MeekoModuleContext, site: 'i18n' | 'ui'): void {
	if (meeko.config.sitemap) throw new TypeError('meeko-docs: with docs.site, the module serves /sitemap.xml with the moderation in force: remove sitemap from meeko.config.ts')
	const origin = meeko.config.site ?? process.env.MEEKO_PUBLIC_ORIGIN
	if (!origin) return
	const i18n = meeko.config.i18n
	const locales = i18n ? Object.keys(i18n.catalogs) : docsLocales
	let pathnames: readonly string[] = []
	meeko.hooks.hook('routes:resolved', ({ routes }) => {
		pathnames = routes
			.map((route) => route.id)
			.filter((id) => !id.includes('['))
			.sort()
	})
	meeko.addVitePlugin({
		name: 'meeko-docs:sitemap',
		resolveId: (id: string) => (id === sitemapModule ? resolvedSitemapModule : undefined),
		load(id: string) {
			if (id !== resolvedSitemapModule) return undefined
			const values = { site, origin: new URL(origin).origin, locales, defaultLocale: i18n?.defaultLocale ?? 'es', pathnames }
			return Object.entries(values)
				.map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`)
				.join('\n')
		},
	})
	meeko.addServerHandler({ route: '/sitemap.xml', handler: new URL('./runtime/sitemap.ts', import.meta.url) })
}
