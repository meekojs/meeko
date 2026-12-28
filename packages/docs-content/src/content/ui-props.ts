import { existsSync, readdirSync, readFileSync } from 'node:fs'

import type { UIComponentMember, UIComponentMembers, UILanguage, UISourceProp } from './ui-package'

import { currentLocale, repositoryRoot, sourceCache } from './repository'
import { readUIComponents, uiComponentNames } from './ui-package'

/*
 * The props, snippets and events of the components of the installed packages (./ui-package): the type, the default, the
 * description and the version come from their `api.json`, which each package generates from its JSDoc (the same text the
 * editor shows). Each package writes it in one language; the text in the other one lives in
 * apps/ui/translations/props/<Component>.json next to the one it translates, so a changed JSDoc shows as an outdated
 * translation. The site of UI shows the tables with <DocsApi>; scripts/ui-props.ts writes them to apps/ui before its
 * dev, build and check, and the guide of the components gets its reference when it is rendered (see
 * {@link withUIApiReference}), so that no table is written by hand.
 */

/** A row of the props table of a component, the shape <DocsApi> takes. */
export type UIPropRow = UISourceProp

/** The languages of the site of UI. */
export type UIPropLocale = UILanguage

const locales = ['es', 'en'] as const satisfies readonly UIPropLocale[]

/**
 * The descriptions of each component in both languages, by prop (`aria-label`), snippet (`snippet:footer`) or event
 * (`on:close`). The text in the language of its package is the one the other was translated from. Those of `shared` are of
 * the props that mean the same in every component, such as `class`.
 */
export type UIPropTranslations = Readonly<Record<string, Readonly<Record<string, Readonly<Record<UIPropLocale, string>>>>>>

/**
 * The tables and the snippets and events of each component in every language, and the props that every alternative of its
 * type requires. `missing` lists the descriptions without a translation, `outdated` those translated from another text and
 * `stale` the translations of what no component given describes.
 */
export interface UIPropTables {
	readonly tables: Readonly<Record<UIPropLocale, Readonly<Record<string, readonly UIPropRow[]>>>>
	readonly members: Readonly<Record<UIPropLocale, Readonly<Record<string, UIComponentMembers>>>>
	readonly required: Readonly<Record<string, readonly string[]>>
	readonly missing: readonly string[]
	readonly outdated: readonly string[]
	readonly stale: readonly string[]
}

/** Where scripts/ui-props.ts writes the tables, from the repository root; ignored by git, like every `*.generated.ts`. */
export const uiPropsModulePath = 'apps/ui/app/utils/ui-props.generated.ts'

/** The translated descriptions, one file per component (`UIPage.json`), from the repository root. */
export const uiPropsTranslationsPath = 'apps/ui/translations/props'

/** The descriptions of every component, from their files in uiPropsTranslationsPath. */
export function readUIPropTranslations(): UIPropTranslations {
	const folder = `${repositoryRoot()}/${uiPropsTranslationsPath}`
	if (!existsSync(folder)) return {}
	const translations: Record<string, UIPropTranslations[string]> = {}
	for (const file of readdirSync(folder).filter((name) => name.endsWith('.json'))) translations[file.replace(/\.json$/, '')] = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) as UIPropTranslations[string]
	return translations
}

/** The rows and the words the generator writes itself, in each language. */
const generatedText: Record<UIPropLocale, { required: string; model: (binding: string) => string; attributes: UIPropRow }> = {
	es: {
		required: 'Obligatoria.',
		model: (binding) => `Modelo: enlaza una señal con \`${binding}\`.`,
		attributes: { name: 'atributos', type: 'HTML', description: 'Se admiten los demás atributos de su elemento HTML, como `lang` o `autocomplete`.' },
	},
	en: {
		required: 'Required.',
		model: (binding) => `Model: bind a signal with \`${binding}\`.`,
		attributes: { name: 'attributes', type: 'HTML', description: 'The other attributes of its HTML element, such as `lang` or `autocomplete`, are also accepted.' },
	},
}

/**
 * The props table of each component and its snippets and events, in Spanish and English: what the package declares, in
 * the order of its type, with one row for the attributes of its element. What has no description needs no translation;
 * without a current one, a text stays in the language of its package: ui-props.test.ts rejects that.
 */
export function uiPropTables(components: readonly string[], translations: UIPropTranslations): UIPropTables {
	const sources = Object.entries(readUIComponents(components))
	const missing: string[] = []
	const outdated: string[] = []
	const used = new Set<string>()
	const tables = { es: {}, en: {} } as Record<UIPropLocale, Record<string, UIPropRow[]>>
	const members = { es: {}, en: {} } as Record<UIPropLocale, Record<string, UIComponentMembers>>

	for (const [component, { language, rows, members: declared }] of sources) {
		/** The description of one thing of the component in both languages. */
		const describe = (key: string, description: string): Record<UIPropLocale, string> => {
			const texts = { es: description, en: description }
			if (!description) return texts
			const id = `${component}.${key}`
			const shared = translations.shared?.[key]
			const isShared = !translations[component]?.[key] && shared?.[language] === description
			const translation = isShared ? shared : translations[component]?.[key]
			used.add(isShared ? `shared.${key}` : id)
			if (!translation) missing.push(id)
			else if (translation[language] !== description) outdated.push(id)
			const other = language === 'es' ? 'en' : 'es'
			return { ...texts, [other]: translation?.[other] ?? description }
		}
		// Each row and member is described once, and then written in each language.
		const rowsIn = rows.map((row): ((locale: UIPropLocale) => UIPropRow) => {
			if (row.kind === 'attributes') return (locale) => generatedText[locale].attributes
			if (row.kind === 'model') {
				const { kind: _kind, ...model } = row
				return (locale) => ({ ...model, description: generatedText[locale].model(model.name) })
			}
			const { kind: _kind, required, ...prop } = row
			const texts = describe(prop.name, prop.description)
			// A required prop says so: the table has no column for it.
			return (locale) => ({ ...prop, description: [required ? generatedText[locale].required : '', texts[locale]].filter(Boolean).join(' ') })
		})
		const membersIn = (kind: 'on' | 'snippet', list: readonly UIComponentMember[]): ((locale: UIPropLocale) => UIComponentMember[]) => {
			const described = list.map((entry) => ({ entry, texts: entry.description ? describe(`${kind}:${entry.name}`, entry.description) : undefined }))
			return (locale) => described.map(({ entry, texts }) => (texts ? { ...entry, description: texts[locale] } : entry))
		}
		const [snippetsIn, eventsIn] = [membersIn('snippet', declared.snippets), membersIn('on', declared.events)]

		for (const locale of locales) {
			tables[locale][component] = rowsIn.map((rowIn) => rowIn(locale))
			members[locale][component] = { snippets: snippetsIn(locale), events: eventsIn(locale) }
		}
	}

	const stale = Object.entries(translations).flatMap(([component, keys]) =>
		Object.keys(keys)
			.map((key) => `${component}.${key}`)
			.filter((id) => !used.has(id)),
	)
	return { tables, members, required: Object.fromEntries(sources.map(([name, { required }]) => [name, required])), missing, outdated, stale }
}

/** A string as a TypeScript literal with the quotes Prettier chooses: single, unless that takes more escapes. */
const quote = (text: string): string => {
	const mark = text.split("'").length > text.split('"').length ? '"' : "'"
	return `${mark}${text.replaceAll('\\', '\\\\').replaceAll(mark, `\\${mark}`)}${mark}`
}

/** The members of each component as the module of the site writes them: the signature in place of the name and the parameters. */
const memberRows = (list: readonly UIComponentMember[]) => list.map(({ name, params, description, since }) => ({ signature: uiMemberSignature({ name, params }), description, since }))

/** The module with the tables, formatted as Prettier and Perfectionist leave it: keys in order, one row per line. */
export function uiPropsModule({ tables, members }: Pick<UIPropTables, 'members' | 'tables'>): string {
	const rows = (list: readonly object[], indent: string): string =>
		list
			.map((row) => {
				const fields = Object.entries(row)
					.filter(([, value]) => value !== undefined)
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([key, value]) => `${key}: ${quote(String(value))}`)
				return `${indent}{ ${fields.join(', ')} },\n`
			})
			.join('')
	const array = (list: readonly object[], indent: string): string => (list.length ? `[\n${rows(list, `${indent}\t`)}${indent}]` : '[]')
	const byLocale = <T>(values: Record<UIPropLocale, Readonly<Record<string, T>>>, component: (value: T) => string): string =>
		(['en', 'es'] as const)
			.map(
				(locale) =>
					`\t${locale}: {\n${Object.keys(values[locale])
						.sort((a, b) => a.localeCompare(b))
						.map((name) => `\t\t${name}: ${component(values[locale][name]!)},\n`)
						.join('')}\t},\n`,
			)
			.join('')
	return [
		'// Generado a partir del JSDoc de @meekojs/ui y @meekojs/editor y de apps/ui/translations por `bun run --filter meeko-docs-content ui-props`,',
		'// que ejecutan dev, build y check de apps/ui; git lo ignora. Para cambiar una tabla, cambia el JSDoc en el repositorio del',
		'// componente y su traducción.',
		`export const uiComponentProps = {\n${byLocale(tables, (list) => array(list, '\t\t'))}} as const\n`,
		'/** A snippet or an event of a component, as it is written: `row(row, index)`. */',
		'export interface UIMemberRow {\n\tdescription?: string\n\tsignature: string\n\tsince?: string\n}\n',
		'/** The snippets and the events of each component. */',
		`export const uiComponentMembers: Record<'en' | 'es', Record<string, { events: UIMemberRow[]; snippets: UIMemberRow[] }>> = {\n${byLocale(members, ({ snippets, events }) => `{\n\t\t\tevents: ${array(memberRows(events), '\t\t\t')},\n\t\t\tsnippets: ${array(memberRows(snippets), '\t\t\t')},\n\t\t}`)}}\n`,
	].join('\n')
}

/**
 * Where `docs/ui-api.md` and its translation take the reference of the components: a comment on its own line.
 * The document holds only this marker; {@link withUIApiReference} replaces it with the generated tables when
 * the guide is rendered, so no table is stored in the guide.
 */
export const uiApiMarker = '<!-- ui-props -->'

const referenceText: Record<UIPropLocale, { heading: (component: string) => string; header: readonly string[]; snippets: string; events: string }> = {
	es: {
		heading: (component) => `### Props de ${component}`,
		header: ['Prop', 'Tipo', 'Por defecto', 'Descripción'],
		snippets: 'Snippets',
		events: 'Eventos',
	},
	en: {
		heading: (component) => `### ${component} props`,
		header: ['Prop', 'Type', 'Default', 'Description'],
		snippets: 'Snippets',
		events: 'Events',
	},
}

/** A table cell: the pipe escaped, as GitHub Markdown asks inside a table, also in code. */
const cell = (text: string): string => text.replaceAll('|', '\\|')
/** Inline code that may hold a backtick, as a template literal type does. */
const code = (text: string): string => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``)
/** A description as Markdown: an element it names outside code, such as `<img>`, is text and not HTML. */
const prose = (text: string): string =>
	text
		.split('`')
		.map((part, index) => (index % 2 === 1 ? part : part.replaceAll('<', '&lt;')))
		.join('`')

/** A snippet or an event as it is called: `item(item, current)`, `close`. */
export const uiMemberSignature = (entry: Pick<UIComponentMember, 'name' | 'params'>): string => (entry.params.length ? `${entry.name}(${entry.params.join(', ')})` : entry.name)

/** The snippets or the events of a component: in a line, or in a list when some of them say what they are. */
function memberReference(title: string, list: readonly UIComponentMember[]): string {
	if (!list.length) return ''
	if (!list.some((entry) => entry.description)) return `${title}: ${list.map((entry) => code(uiMemberSignature(entry))).join(', ')}.`
	return [`${title}:`, '', ...list.map((entry) => `- ${code(uiMemberSignature(entry))}${entry.description ? `: ${prose(entry.description)}` : ''}`)].join('\n')
}

/**
 * The reference of every component in one language, which replaces the {@link uiApiMarker} of its guide: a
 * table of props and models (type, default and description), then its snippets and events.
 */
export function uiApiReference({ tables, members }: Pick<UIPropTables, 'members' | 'tables'>, locale: UIPropLocale): string {
	const text = referenceText[locale]
	return Object.keys(tables[locale])
		.sort((a, b) => a.localeCompare(b))
		.map((component) => {
			const rows = tables[locale][component]!.map((row) => `| ${[code(row.name), code(row.type), row.default === undefined ? '' : code(row.default), prose(row.description)].map(cell).join(' | ')} |`)
			const { snippets = [], events = [] } = members[locale][component] ?? {}
			const sections = [memberReference(text.snippets, snippets), memberReference(text.events, events)].filter(Boolean)
			return [text.heading(component), '', `| ${text.header.join(' | ')} |`, `| ${text.header.map(() => '---').join(' | ')} |`, ...rows, ...sections.flatMap((section) => ['', section])].join('\n')
		})
		.join('\n\n')
}

/**
 * The catalog `transform` of the guide of the components: replaces its {@link uiApiMarker} with the reference
 * in the language of the current context. A guide without the marker is returned as it is. The reference is
 * computed once per context and language, not per page.
 */
export function withUIApiReference(markdown: string): string {
	if (!markdown.includes(uiApiMarker)) return markdown
	const locale = currentLocale()
	const reference = sourceCache(`ui-props:reference:${locale}`, () => uiApiReference(uiPropTables(uiComponentNames(), readUIPropTranslations()), locale))
	// A replacer function: the reference has `$` in its types, which a string replacement would read as patterns.
	return markdown.replace(uiApiMarker, () => reference)
}
