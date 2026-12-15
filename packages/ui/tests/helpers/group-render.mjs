import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { routeKey } from '../../../meeko/dist/app/runtime/navigation.js'
import { reactiveProps } from '../../../meeko/dist/app/runtime/props.js'
import { compile } from '../../../meeko/dist/compiler.js'
import { createRoot, provide } from '../../../meeko/dist/index.js'
import { Window } from '../../../meeko/node_modules/happy-dom/lib/index.js'
import { uiDefaultsKey } from '../../dist/app/utils/defaults.js'
import { uiMessagesKey } from '../../dist/app/utils/messages.js'
import { importedCopies, readComponent, relink } from './ui-source.mjs'

/** The key under which `@meekojs/i18n` gives the locale of the document. */
const i18nKey = Symbol.for('meeko.i18n')

/**
 * The values that an app auto-imports (`builtins()` of the autoimport registry of `@meekojs/meeko`), by the module that
 * exports them. This compilation has no app, so {@link withAutoImports} imports the ones a component calls. Each name
 * is checked against the built module when the first group compiles, so a renamed export fails here instead of at render.
 */
const autoImports = {
	'@meekojs/meeko': ['signal', 'computed', 'effect', 'batch', 'untrack', 'onCleanup', 'onMounted', 'provide', 'inject', 'createContext', 'provideErrorHandler', 'useId', 'createId', 'createRoot'],
	'@meekojs/meeko/framework': ['useState', 'useRoute', 'useNavigation'],
}

let autoImportsChecked
/** Fails when a name of {@link autoImports} is no longer exported by its module. */
function checkAutoImports() {
	autoImportsChecked ??= Promise.all(
		Object.entries(autoImports).map(async ([specifier, names]) => {
			const exports = await import(new URL(`../../../meeko/dist/${specifier === '@meekojs/meeko' ? 'index' : 'framework'}.js`, import.meta.url).href)
			for (const name of names) if (!(name in exports)) throw new Error(`${specifier} does not export the autoimport ${name}`)
		}),
	)
	return autoImportsChecked
}

/** The component source with an import for each auto-imported value its code calls and neither imports nor declares. */
function withAutoImports(source) {
	const imports = Object.entries(autoImports)
		.map(([specifier, names]) => {
			const missing = names.filter((name) => new RegExp(`(?<![\\w$.])${name}\\(`).test(source) && !new RegExp(`import\\s*\\{[^}]*\\b${name}\\b|(?:const|let|var|function)\\s+${name}\\b`).test(source))
			return missing.length > 0 ? `import { ${missing.join(', ')} } from "${specifier}"` : ''
		})
		.filter(Boolean)
	return imports.length > 0 ? source.replace(/(<script[^>]*>)/, `$1\n${imports.join('\n')}`) : source
}

/**
 * Compiles the real components and a page with `template` (and the `script` it needs), and gives the module of the
 * page. `components` are the names of the components the page uses, `Icon` and the rest of what they import
 * included: `Toggle` is `UIToggle` on the page.
 */
async function compileGroup(context, components, template, script) {
	await checkAutoImports()
	const parent = fileURLToPath(new URL('../../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'group-render-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko/framework"', `from ${runtime('framework.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	// The components that a component imports are compiled beside it.
	const names = new Set(['Icon', ...components])
	for (const name of names) {
		const source = await readComponent(name)
		for (const imported of importedCopies(name, source)) names.add(imported)
		await write(name, withAutoImports(source))
	}
	const imports = components.map((name) => `import * as UI${name} from "./${name}.meeko"`).join('; ')
	// Not `Page`: that is the copy of <UIPage>.
	await write('TestPage', `<script lang="ts">import { signal } from "@meekojs/meeko"; ${imports}; ${script}</script><template>${template}</template>`)
	return import(pathToFileURL(`${directory}/TestPage.ts`).href)
}

/** Renders in SSR the page of {@link compileGroup}, with the `defaults` of `ui.defaults`, the `locale` of the document and the `messages` of the UI if given. */
export async function renderGroup(context, components, template, { defaults, locale, messages, script = '' } = {}) {
	const page = await compileGroup(context, components, template, script)
	return createRoot(() => {
		provide(routeKey, {})
		if (defaults) provide(uiDefaultsKey, defaults)
		if (locale) provide(i18nKey, { locale })
		if (messages) provide(uiMessagesKey, messages)
		return page
			.renderToString({})
			.replace(/<!--.*?-->/g, '')
			.replace(/ data-meeko="\d+"/g, '')
	})
}

/**
 * Renders in SSR the page of {@link compileGroup} with `props` and hydrates that HTML in a happy-dom document. The page
 * reads its props from a reactive view, as the router keeps them: `update` gives it new props in place, as a refresh
 * of its data does. `release` releases the page. With `attach`, the root is in the body of the document before it hydrates.
 */
export async function hydrateGroup(context, components, template, { props = {}, script = '', attach = false } = {}) {
	const page = await compileGroup(context, components, template, script)
	const window = new Window()
	context.after(() => window.happyDOM.abort())
	const root = window.document.createElement('div')
	// Attached, `isConnected` is true and a trigger is found by its id, as in a page.
	if (attach) window.document.body.append(root)
	const source = reactiveProps(props)
	const release = createRoot(() => {
		provide(routeKey, {})
		const { html, state } = page.renderWithState(props)
		root.innerHTML = html
		return page.hydrate(root, source.props, state)
	})
	return { release, root, update: source.update }
}

/** The opening tags of the elements whose markup matches. */
export const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))

/** The first opening tag that matches, or a failure. */
export function tag(html, pattern) {
	const found = tags(html, pattern)[0]
	if (!found) throw new Error(`no tag matches ${pattern} in ${html}`)
	return found
}

/** The value of an attribute of an opening tag. */
export const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]

/** The classes of an opening tag. */
export const classes = (markup) => (attribute(markup, 'class') ?? '').split(' ')

/** The opening tag closest before `text`: the element that wraps it, when nothing else comes before it inside. */
export function wrapperOf(html, text) {
	const before = [...html.slice(0, html.indexOf(text)).matchAll(/<[a-z][^>]*>/g)]
	if (before.length === 0) throw new Error(`nothing wraps ${text}`)
	return before.at(-1)[0]
}
