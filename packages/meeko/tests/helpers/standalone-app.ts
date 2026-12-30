import { writeFrameworkApp } from './framework-app.ts'
import { linkRepositoryPackages, writeProjectFiles } from './temp-project.ts'

/** Text that would end or swallow an inline script written as it is. */
export const hostileText = '</script><!--<script>'

/** An application with a panel that counts clicks, a child component, an image and a lazy module. */
export async function writeStandaloneApp(root: string, files: Readonly<Record<string, string>> = {}): Promise<void> {
	await writeFrameworkApp(root)
	await linkRepositoryPackages(root)
	await writeProjectFiles(root, {
		'app/views/Panel.meeko': `<script lang="ts">
import logo from './logo.svg'
import * as Badge from './Badge.meeko'
import { hostile } from './hostile'

const props = defineProps<{ start: number; note: string }>()
const count = signal(props.start)
const late = signal('')
async function add() {
	count.value++
	late.value = (await import('./late')).late
}
</script>

<template>
	<button id="add" on:click="add">Pedidos: {count.value}</button>
	<p id="note">{props.note}</p>
	<p id="hostile">{hostile}</p>
	<p id="late">{late.value}</p>
	<img id="logo" bind:src="logo" alt="" />
	<Badge label="nuevo" />
</template>

<style scoped>
button { color: rgb(1, 2, 3); }
</style>
`,
		'app/views/Badge.meeko': `<script lang="ts">
const props = defineProps<{ label: string }>()
</script>

<template><b id="badge">{props.label}</b></template>

<style scoped>
b { color: rgb(4, 5, 6); }
</style>
`,
		'app/views/hostile.ts': `export const hostile = 'aa'.replace(/(?<script>a)\\k<script>/, ${JSON.stringify(hostileText)})\n`,
		'app/views/late.ts': "export const late = 'cargado'\n",
		'app/views/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>\n',
		...files,
	})
}
