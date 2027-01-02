import assert from 'node:assert/strict'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

const manifest = {
	'package.json': '{"private":true,"type":"module"}\n',
	'meeko.config.mjs': 'export default { typescript: { compilerOptions: { noUnusedLocals: true, noUnusedParameters: true } } };\n',
}

/** Everything here is read, in the template or by a parent, or is required by the compiler. */
const component = `<script lang="ts" generic="T extends string">
const props = defineProps<{ rows?: readonly T[] }>()
const emit = defineEmits<{ pick: [] }>()
const route = useRoute()
const open = signal('')
const choose = () => emit('pick')
</script>
<template><div><input model="open" aria-label="open" /><button on:click="choose">{route.path}</button><ul><li each:of="props.rows ?? []" each:as="row" each:key="row">x</li></ul></div></template>
`

/** Names declared in the template inside the content of a component, some of them read only by handlers. */
const content = `<script lang="ts">
const rows = signal([1, 2])
const picked = signal(0)
const pick = (value: number) => (picked.value = value)
</script>
<template><List><ul><li each:of="rows.value" each:as="row"><button on:click="() => pick(row)">{picked.value}</button></li></ul><snippet name="row" params="item"><button on:click="() => pick(item)">x</button></snippet></List></template>
`

const list = `<script lang="ts">
const snippets = defineSnippets<{ default?: []; row?: [number] }>()
</script>
<template><div><render snippet="snippets.default" /><render snippet="snippets.row" args="1" /></div></template>
`

async function check(context: { after(fn: () => Promise<void>): void }, files: Readonly<Record<string, string>>): Promise<string> {
	const root = await tempProject(context, 'check-unused')
	await linkRepositoryPackages(root)
	await writeProjectFiles(root, { ...manifest, ...files })
	return checkFrameworkProject(root).then(
		(warnings) => warnings.map(({ message }) => message).join('\n'),
		(error: Error) => error.message.replaceAll(root, '').replaceAll('\\', '/'),
	)
}

test('noUnusedLocals and noUnusedParameters report nothing for what the compiler generates, the template reads or an installed package declares', { timeout: 240_000 }, async (context) => {
	const output = await check(context, {
		'app/components/Local.meeko': component,
		'app/components/List.meeko': list,
		'app/components/Content.meeko': content,
		// Top-level server code with definePage: its copy declares the request of the route.
		'app/pages/data.meeko': '<script server lang="ts">\nexport const route = definePage({ render: "ssr" })\nconst value = "a"\nexport const name = value\n</script>\n<template><p>{name}</p></template>\n',
		'app/composables/usePanel.ts': 'import { label } from "panel/label"\nexport const usePanel = () => label\n',
		'app/pages/index.meeko': '<script lang="ts">\nimport * as Panel from "panel/Panel.meeko"\n</script>\n<template><main><Local /><Content /><Panel /></main></template>\n',
		'node_modules/panel/package.json': '{"name":"panel","type":"module","exports":{"./Panel.meeko":"./Panel.meeko","./label":"./label.ts"}}\n',
		'node_modules/panel/Panel.meeko': component.replace("const open = signal('')", "const open = signal('')\nconst leftover = 1"),
		'node_modules/panel/Panel.d.meeko.ts': 'declare const component: any\nexport = component\n',
		'node_modules/panel/label.ts': 'const leftover = 1\nexport const label = "panel"\n',
	})

	assert.equal(output, '')
})

test('noUnusedLocals and noUnusedParameters report what the author declares and never reads', { timeout: 240_000 }, async (context) => {
	const output = await check(context, {
		'app/components/Local.meeko': `<script lang="ts" generic="T, Unread">
import type { Component } from '@meekojs/meeko'
const props = defineProps<{ rows?: readonly T[] }>()
const inTemplate = 'read by the template'
const never = 'read by nothing'
const [first, second] = [1, 2]
</script>
<template><button on:click="(event) => first">{inTemplate}{props.rows?.length}</button><List><snippet name="row" params="item, extra"><button on:click="() => item">x</button></snippet></List></template>
`,
		'app/components/List.meeko': list.replace('[number]', '[number, number]').replace('args="1"', 'args="1, 2"'),
		'app/pages/index.meeko': '<script server lang="ts">\nconst forgotten = 1\nexport const name = "a"\n</script>\n<template><main><Local />{name}</main></template>\n',
	})

	const reported = [...output.matchAll(/(?:index|Local)\.meeko[:(](\d+)[^\n]*?TS6(?:133|196): (?:TypeScript generado: )?'(\w+)'/g)].map((match) => `${match[2]}:${match[1]}`).sort()
	assert.deepEqual(reported, ['Component:2', 'Unread:1', 'event:8', 'extra:8', 'forgotten:2', 'never:5', 'second:6'], output)
})
