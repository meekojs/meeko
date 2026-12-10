import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { routeKey } from '../../../meeko/dist/app/runtime/navigation.js'
import { reactiveProps } from '../../../meeko/dist/app/runtime/props.js'
import { compile } from '../../../meeko/dist/compiler.js'
import { createRoot, provide } from '../../../meeko/dist/index.js'
import { Window } from '../../../meeko/node_modules/happy-dom/lib/index.js'
import { uiDefaultsKey } from '../../dist/app/utils/defaults.js'
import { readComponent, relink } from './ui-source.mjs'

/**
 * Compiles the real components and a page with `template` (and the `script` it needs), and gives the module of the
 * page. `components` are the names of the components the page uses, `Icon` and the rest of what they import
 * included: `Toggle` is `UIToggle` on the page.
 */
async function compileGroup(context, components, template, script) {
	const parent = fileURLToPath(new URL('../../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'group-render-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	// The internal components that a component imports (`internal/MenuButton.meeko`) are compiled beside it.
	const names = new Set(['Icon', ...components])
	for (const name of names) {
		const source = await readComponent(name)
		for (const [, internal] of source.matchAll(/from '(?:\.\.?\/)+internal\/(\w+)\.meeko'/g)) names.add(internal)
		// useId is an auto-import of the app; this compilation has no app, so it imports it.
		await write(name, source.includes('useId') && !/import \{[^}]*useId/.test(source) ? source.replace(/(<script[^>]*>)/, '$1\nimport { useId } from "@meekojs/meeko"') : source)
	}
	const imports = components.map((name) => `import * as UI${name} from "./${name}.meeko"`).join('; ')
	await write('Page', `<script lang="ts">import { signal } from "@meekojs/meeko"; ${imports}; ${script}</script><template>${template}</template>`)
	return import(pathToFileURL(`${directory}/Page.ts`).href)
}

/** Renders in SSR the page of {@link compileGroup}, with the `defaults` of `ui.defaults` if given. */
export async function renderGroup(context, components, template, { defaults, script = '' } = {}) {
	const page = await compileGroup(context, components, template, script)
	return createRoot(() => {
		provide(routeKey, {})
		if (defaults) provide(uiDefaultsKey, defaults)
		return page
			.renderToString({})
			.replace(/<!--.*?-->/g, '')
			.replace(/ data-meeko="\d+"/g, '')
	})
}

/**
 * Renders in SSR the page of {@link compileGroup} with `props` and hydrates that HTML in a happy-dom document. The page
 * reads its props from a reactive view, as the router keeps them: `update` gives it new props in place, as a refresh
 * of its data does. `release` releases the page.
 */
export async function hydrateGroup(context, components, template, { props = {}, script = '' } = {}) {
	const page = await compileGroup(context, components, template, script)
	const window = new Window()
	context.after(() => window.happyDOM.abort())
	const root = window.document.createElement('div')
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
