import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { compile } from '../../src/compiler.ts'
import { removeDirectory } from './remove-directory.ts'

/** The module of a compiled page, as the tests use it. */
export interface SvgTemplatePage {
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: Record<string, unknown>, state: Record<string, unknown>): () => void
}

/** Namespace of the marks of each case: only a browser parses the content of `<foreignObject>` and `<math>` by its rules. */
export const svgTemplateNamespaces = { svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML', html: 'http://www.w3.org/1999/xhtml' }

/** `Group` paints its content inside a `<g>`, and `Dot` is a component that paints one SVG element. */
const components = {
	Group: '<script lang="ts">const snippets = defineSnippets<{ default?: []; mark?: [size: number] }>()</script>\n<template><g class="group"><render snippet="snippets.default" /><render if="snippets.mark" snippet="snippets.mark" args="4" /></g></template>',
	Dot: '<script lang="ts">const props = defineProps<{ r: number }>()</script>\n<template><circle class="mark" bind:r="props.r"></circle></template>',
}

const page = (template: string): string => `<script lang="ts">
import { signal } from '@meekojs/meeko'
import * as Group from './Group.meeko'
import * as Dot from './Dot.meeko'
const step = signal(0)
const rows = signal([1, 2])
const views = { Group, Dot }
</script>
<template><main bind:data-views="Object.keys(views).length">${template}<button type="button" on:click="() => { step.value++; rows.value = [...rows.value, step.value + 2] }"></button></main></template>`

/** Compiles a page with `template` and its components inside the repository, and runs `use` with the file of the page. */
export async function withSvgTemplatePage(template: string, use: (file: string) => Promise<void>): Promise<void> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'svg-template-'))
	try {
		for (const [name, source] of Object.entries({ ...components, Page: page(template) })) {
			// Relative specifiers: Node, Bun and esbuild resolve them alike, as one instance of the runtime.
			const { code } = compile(source, join(directory, `${name}.meeko`))
			const linked = code.replace(/from (['"])@meekojs\/meeko(\/internal)?\1/g, (_match, _quote, internal) => `from "../../src/${internal ? 'internal' : 'index'}.ts"`)
			await writeFile(join(directory, `${name}.ts`), linked.replace(/from (['"])\.\/([\w-]+)\.meeko\1/g, 'from "./$2.ts"'))
		}
		await use(join(directory, 'Page.ts'))
	} finally {
		await removeDirectory(directory)
	}
}

/**
 * Each template marks with `class="mark"` what it paints. `marks` is what the marks read, by their
 * attribute `d`, `r` or their text, first and after each click on the button, which advances `step` and adds a row.
 */
export const svgTemplateCases: ReadonlyArray<{ name: string; template: string; namespace?: keyof typeof svgTemplateNamespaces; marks: readonly string[][] }> = [
	{
		name: 'if',
		template: '<svg viewBox="0 0 1 1"><template if="step.value !== 1"><path class="mark" d="M0 0" /></template></svg>',
		marks: [['M0 0'], [], ['M0 0']],
	},
	{
		name: 'if, else-if and else',
		template: '<svg><template if="step.value === 0"><path class="mark" d="M0 0" /></template><template else-if="step.value === 1"><path class="mark" bind:d="`M0 ${step.value}`" /></template><template else><path class="mark" d="M0 2" /><path class="mark" d="M0 3" /></template></svg>',
		marks: [['M0 0'], ['M0 1'], ['M0 2', 'M0 3']],
	},
	{
		name: 'each:of',
		template: '<svg><template each:of="rows.value" each:as="row" each:key="row"><path class="mark" bind:d="`M0 ${row}`" /><text class="mark">{row}</text></template></svg>',
		marks: [
			['M0 1', '1', 'M0 2', '2'],
			['M0 1', '1', 'M0 2', '2', 'M0 3', '3'],
		],
	},
	{
		name: 'a template without directives',
		template: '<svg><template><path class="mark" d="M0 0" /></template></svg>',
		marks: [['M0 0'], ['M0 0']],
	},
	{
		name: 'text with expressions',
		template: '<svg><text class="mark">a<template if="step.value"> {step.value} b</template></text></svg>',
		marks: [['a'], ['a 1 b'], ['a 2 b']],
	},
	{
		name: 'nested templates inside <g>',
		template: '<svg><g><template each:of="rows.value" each:as="row" each:key="row"><g><template if="row > step.value"><path class="mark" bind:d="`M0 ${row}`" /></template><template else><circle class="mark" bind:r="row" /></template></g></template></g></svg>',
		marks: [
			['M0 1', 'M0 2'],
			['1', 'M0 2', 'M0 3'],
		],
	},
	{
		name: 'an HTML template with the SVG inside',
		template: '<template if="step.value"><svg><template each:of="rows.value" each:as="row" each:key="row"><path class="mark" bind:d="`M0 ${row}`" /></template></svg></template>',
		marks: [[], ['M0 1', 'M0 2', 'M0 3']],
	},
	{
		name: 'HTML inside <foreignObject>',
		template: '<svg><template if="step.value !== 1"><foreignObject><template if="step.value !== 3"><p class="mark">{step.value}</p></template><template else><b class="mark">tres</b></template></foreignObject></template></svg>',
		namespace: 'html',
		marks: [['0'], [], ['2'], ['tres']],
	},
	{
		name: '<title> with a comparison',
		template: '<svg><title class="mark">{step.value < 2 ? "<uno>" : "dos"}<template if="step.value"> más</template></title><path d="M0 0" /></svg>',
		marks: [['<uno>'], ['<uno> más'], ['dos más']],
	},
	{
		name: 'a component inside <title>',
		template: '<svg><g><title><Dot bind:r="step.value" /></title></g></svg>',
		namespace: 'html',
		marks: [['0'], ['1']],
	},
	{
		name: 'MathML',
		template: '<math><template if="step.value !== 1"><mi class="mark">x</mi></template><template else><mn class="mark">{step.value}</mn></template></math>',
		namespace: 'math',
		marks: [['x'], ['1'], ['x']],
	},
	{
		name: 'what follows a component inside <mi> or <foreignObject>',
		template: '<math><mi><Dot bind:r="step.value" /></mi><mo>+</mo></math><p class="mark">{step.value}</p><svg><template if="step.value"><foreignObject><Dot r="9" /></foreignObject></template></svg><b class="mark">fin</b>',
		namespace: 'html',
		marks: [
			['0', '0', 'fin'],
			['1', '1', '9', 'fin'],
		],
	},
	{
		name: 'components and their snippets',
		template: '<svg><template if="step.value !== 1"><Dot bind:r="step.value" /><Group><template if="step.value"><path class="mark" d="M0 9" /></template><snippet name="mark" params="size"><template each:of="[size]" each:as="r"><Dot bind:r="r" /></template></snippet></Group></template></svg>',
		marks: [['0', '4'], [], ['2', 'M0 9', '4']],
	},
]
