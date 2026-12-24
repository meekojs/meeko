import { existsSync, readdirSync, readFileSync } from 'node:fs'

import type { UIComponentMember, UIComponentMembers, UIComponentStyles, UISourceProp } from './ui-package'

import { currentLocale, repositoryRoot, sourceCache } from './repository'
import { readUIComponents, uiComponentNames } from './ui-package'

/*
 * The props of the components of the installed `@meekojs/ui` (./ui-package): the type, the default, the description
 * and the version come from its `api.json`, which the package generates from `UI<Name>Props` and its JSDoc (the same
 * text the editor shows). The JSDoc is in Spanish; the English text of
 * each description lives in apps/ui/translations/props/<Component>.json next to the Spanish it translates, so a
 * changed JSDoc shows as an outdated translation. The site of UI shows the tables with <DocsApi>;
 * scripts/ui-props.ts writes them to apps/ui before its dev, build and check, and the guide of the components
 * gets its reference when it is rendered (see {@link withUIApiReference}), so that no table is written by hand.
 */

/** A row of the props table of a component, the shape <DocsApi> takes. */
export type UIPropRow = UISourceProp

/** The languages of the site of UI: Spanish, from the JSDoc, and English, from the translations. */
export type UIPropLocale = 'en' | 'es'

/** The English text of each prop description, with the Spanish it was translated from: `UIPage.layout`. */
export type UIPropTranslations = Readonly<Record<string, Readonly<Record<string, { readonly es: string; readonly en: string }>>>>

/**
 * The tables in every language; the descriptions whose English is missing or was written for another text; the
 * snippets and events of each component; the props that every alternative of its type requires; the shape of the
 * props that are arrays of objects; and its classes and CSS variables.
 */
export interface UIPropTables {
	readonly tables: Readonly<Record<UIPropLocale, Readonly<Record<string, readonly UIPropRow[]>>>>
	readonly missing: readonly string[]
	readonly outdated: readonly string[]
	readonly members: Readonly<Record<string, UIComponentMembers>>
	readonly required: Readonly<Record<string, readonly string[]>>
	/** The short shape of the props that are arrays of objects, by component and prop: `{title, description?, …}[]`. */
	readonly shapes: Readonly<Record<string, Readonly<Record<string, string>>>>
	readonly styles: Readonly<Record<string, UIComponentStyles>>
}

/** Where scripts/ui-props.ts writes the tables, from the repository root; ignored by git, like every `*.generated.ts`. */
export const uiPropsModulePath = 'apps/ui/app/utils/ui-props.generated.ts'

/** The English descriptions, one file per component (`UIPage.json`), from the repository root. */
export const uiPropsTranslationsPath = 'apps/ui/translations/props'

/** The English descriptions of every component, from their files in uiPropsTranslationsPath. */
export function readUIPropTranslations(): UIPropTranslations {
	const folder = `${repositoryRoot()}/${uiPropsTranslationsPath}`
	if (!existsSync(folder)) return {}
	const translations: Record<string, UIPropTranslations[string]> = {}
	for (const file of readdirSync(folder).filter((name) => name.endsWith('.json'))) translations[file.replace(/\.json$/, '')] = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) as UIPropTranslations[string]
	return translations
}

/** The rows the generator writes itself, in each language. */
const generatedText: Record<UIPropLocale, { required: string; model: (binding: string) => string; parts: (names: string) => string; attributes: UIPropRow }> = {
	es: {
		required: 'Obligatoria.',
		model: (binding) => `Modelo: enlaza una señal con \`${binding}\`.`,
		parts: (names) => `Clases adicionales de cada parte: ${names}.`,
		attributes: { name: 'atributos', type: 'HTML', description: 'Los demás atributos, como `lang` o `dir`, llegan a la raíz.' },
	},
	en: {
		required: 'Required.',
		model: (binding) => `Model: bind a signal with \`${binding}\`.`,
		parts: (names) => `Additional classes of each part: ${names}.`,
		attributes: { name: 'attributes', type: 'HTML', description: 'The other attributes, such as `lang` or `dir`, reach the root.' },
	},
}

/**
 * The props table of each component in Spanish and English: the props that `@meekojs/ui` declares, in the order
 * of its type, then `ui` with the names of its parts and one row for the attributes the root receives. A prop
 * without JSDoc has an empty description, and one without a current translation keeps its Spanish text in the
 * English table: ui-props.test.ts rejects both.
 */
export function uiPropTables(components: readonly string[], translations: UIPropTranslations): UIPropTables {
	const sources = Object.entries(readUIComponents(components))
	const byComponent = <T>(value: (component: (typeof sources)[number][1]) => T): Record<string, T> => Object.fromEntries(sources.map(([name, component]) => [name, value(component)]))
	const missing: string[] = []
	const outdated: string[] = []
	const tables = { es: {}, en: {} } as Record<UIPropLocale, Record<string, UIPropRow[]>>
	for (const locale of ['es', 'en'] as const) {
		for (const [component, { rows }] of sources) {
			tables[locale][component] = rows.map((row): UIPropRow => {
				if (row.kind === 'attributes') return generatedText[locale].attributes
				if (row.kind === 'model') return { name: row.name, type: row.type, description: generatedText[locale].model(row.name), ...(row.default === undefined ? {} : { default: row.default }) }
				if (row.kind === 'ui') return { name: 'ui', type: `{ ${row.parts.map((part) => `${part}?`).join(', ')} }`, description: generatedText[locale].parts(row.parts.map((part) => `\`${part}\``).join(', ')) }
				const { kind: _kind, required, ...prop } = row
				const translation = translations[component]?.[prop.name]
				if (locale === 'en' && !translation) missing.push(`${component}.${prop.name}`)
				else if (locale === 'en' && translation!.es !== prop.description) outdated.push(`${component}.${prop.name}`)
				// A required prop says so: the table has no column for it.
				const description = locale === 'en' ? (translation?.en ?? prop.description) : prop.description
				return { ...prop, description: required ? `${generatedText[locale].required} ${description}` : description }
			})
		}
	}
	return {
		tables,
		missing,
		outdated,
		members: byComponent(({ members }) => members),
		required: byComponent(({ required }) => required),
		shapes: byComponent(({ shapes }) => shapes),
		styles: byComponent(({ styles }) => styles),
	}
}

/** A string as a single-quoted TypeScript literal. */
const quote = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

/** The module with the tables and the classes, formatted as Prettier and Perfectionist leave it: keys in order, one row per line. */
export function uiPropsModule(tables: UIPropTables['tables'], styles: UIPropTables['styles']): string {
	const rows = (list: readonly object[]): string =>
		list
			.map((row) => {
				const fields = Object.entries(row)
					.filter(([, value]) => value !== undefined)
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([key, value]) => `${key}: ${quote(String(value))}`)
				return `\t\t\t{ ${fields.join(', ')} },\n`
			})
			.join('')
	const locale = (name: UIPropLocale): string =>
		`\t${name}: {\n${Object.keys(tables[name])
			.sort((a, b) => a.localeCompare(b))
			.map((component) => `\t\t${component}: [\n${rows(tables[name][component]!)}\t\t],\n`)
			.join('')}\t},\n`
	const list = (key: string, values: readonly object[]): string => (values.length ? `\t\t${key}: [\n${rows(values)}\t\t],\n` : `\t\t${key}: [],\n`)
	const stylesOf = Object.keys(styles)
		.sort((a, b) => a.localeCompare(b))
		.map((component) => `\t${component}: {\n${list('parts', styles[component]!.parts)}${list('variables', styles[component]!.variables)}\t},\n`)
		.join('')
	return [
		'// Generado a partir del JSDoc de @meekojs/ui y de apps/ui/translations por `bun run --filter meeko-docs-content ui-props`, que',
		'// ejecutan dev, build y check de apps/ui; git lo ignora. Para cambiar una tabla, cambia el JSDoc de las props del',
		'// componente (su types.ts) y su traducción.',
		`export const uiComponentProps = {\n${locale('en')}${locale('es')}} as const\n`,
		'/** The class of each part of `ui` and the CSS variables of each component. */',
		`export const uiComponentStyles: Record<string, { parts: { class: string; name: string }[]; variables: { default?: string; name: string }[] }> = {\n${stylesOf}}\n`,
	].join('\n')
}

/**
 * Where `docs/ui-api.md` and its translation take the reference of the components: a comment on its own line.
 * The document holds only this marker; {@link withUIApiReference} replaces it with the generated tables when
 * the guide is rendered, so no table is stored in the guide.
 */
export const uiApiMarker = '<!-- ui-props -->'

const referenceText: Record<UIPropLocale, { heading: (component: string) => string; header: readonly string[]; snippets: string; events: string; classes: string; variables: string }> = {
	es: {
		heading: (component) => `### Props de ${component}`,
		header: ['Prop', 'Tipo', 'Por defecto', 'Descripción'],
		snippets: 'Snippets',
		events: 'Eventos',
		classes: 'Clases',
		variables: 'Variables CSS',
	},
	en: {
		heading: (component) => `### ${component} props`,
		header: ['Prop', 'Type', 'Default', 'Description'],
		snippets: 'Snippets',
		events: 'Events',
		classes: 'Classes',
		variables: 'CSS variables',
	},
}

/** A table cell: the pipe escaped, as GitHub Markdown asks inside a table, also in code. */
const cell = (text: string): string => text.replaceAll('|', '\\|')
/** Inline code that may hold a backtick, as a template literal type does. */
const code = (text: string): string => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``)
/** A snippet or an event as it is called: `item(item, current)`, `close`. */
export const uiMemberSignature = (entry: UIComponentMember): string => (entry.params.length ? `${entry.name}(${entry.params.join(', ')})` : entry.name)
const member = (entry: UIComponentMember): string => code(uiMemberSignature(entry))

/**
 * The reference of every component in one language, which replaces the {@link uiApiMarker} of its guide: a
 * table of props and models (type, default and description), then its snippets and events, its classes and its variables.
 */
export function uiApiReference({ tables, members, styles }: Pick<UIPropTables, 'members' | 'styles' | 'tables'>, locale: UIPropLocale): string {
	const text = referenceText[locale]
	return Object.keys(tables[locale])
		.sort((a, b) => a.localeCompare(b))
		.map((component) => {
			const rows = tables[locale][component]!.map((row) => `| ${[code(row.name), code(row.type), row.default === undefined ? '' : code(row.default), row.description].map(cell).join(' | ')} |`)
			const { snippets = [], events = [] } = members[component] ?? {}
			const { parts = [], variables = [] } = styles[component] ?? {}
			const lines = [
				snippets.length ? `${text.snippets}: ${snippets.map(member).join(', ')}.` : '',
				events.length ? `${text.events}: ${events.map(member).join(', ')}.` : '',
				parts.length ? `${text.classes}: ${parts.map((part) => code(`.${part.class}`)).join(', ')}.` : '',
				variables.length ? `${text.variables}: ${variables.map((variable) => code(variable.name)).join(', ')}.` : '',
			].filter(Boolean)
			return [text.heading(component), '', `| ${text.header.join(' | ')} |`, `| ${text.header.map(() => '---').join(' | ')} |`, ...rows, ...(lines.length ? ['', lines.join(' ')] : [])].join('\n')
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
