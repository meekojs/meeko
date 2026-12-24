import type { Location, Position, Range, WorkspaceEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { PrepareRenameRequest, ReferencesRequest, RenameRequest } from 'vscode-languageserver/node'

import type { LanguageClient } from './language-server-client.ts'

import { ScriptReferencesRequest, ScriptRenameRequest } from '../src/language-server/rename-requests.ts'
import { referencesAt, renameAt, withClient } from './language-server-client.ts'

type Files = Record<string, string>

/** A place where a source writes the name between `«` and `»`. */
interface Mark {
	readonly file: string
	readonly text: string
	readonly position: Position
}

const markPattern = /«([^»]*)»/g

/** The sources without their marks, and the marks with their positions. */
function unmarked(sources: Files): { files: Files; marks: Mark[] } {
	const marks: Mark[] = []
	const files = Object.fromEntries(
		Object.entries(sources).map(([file, source]) => {
			const text = source.replace(markPattern, '$1')
			const document = TextDocument.create(file, 'meeko', 1, text)
			let removed = 0
			for (const match of source.matchAll(markPattern)) {
				marks.push({ file, text: match[1]!, position: document.positionAt(match.index - removed) })
				removed += 2
			}
			return [file, text]
		}),
	)
	return { files, marks }
}

/** The files that change when every mark takes `newName`, with a capital letter where the old name has it. */
function renamed(sources: Files, newName: string): Files {
	const capital = `${newName[0]!.toUpperCase()}${newName.slice(1)}`
	return Object.fromEntries(
		Object.entries(sources)
			.filter(([, source]) => source.includes('«'))
			.sort(([left], [right]) => (left < right ? -1 : 1))
			.map(([file, source]) => [file, source.replace(markPattern, (_, text: string) => (/^[A-Z]/.test(text) ? capital : newName))]),
	)
}

async function requestAt(client: LanguageClient, { file, position }: Mark, newName: string): Promise<{ edit: WorkspaceEdit | null; found: Location[] | null }> {
	const params = { textDocument: { uri: await client.open(file) }, position }
	const context = { includeDeclaration: true }
	const component = file.endsWith('.meeko')
	return {
		edit: await (component ? client.connection.sendRequest(RenameRequest.type, { ...params, newName }) : client.connection.sendRequest(ScriptRenameRequest, { ...params, newName })),
		found: await (component ? client.connection.sendRequest(ReferencesRequest.type, { ...params, context }) : client.connection.sendRequest(ScriptReferencesRequest, { ...params, context })),
	}
}

const page = (template: string, script = ''): string => `${script ? `<script lang="ts">\n${script}\n</script>\n` : ''}<template>${template}</template>\n`

const cases: ReadonlyArray<readonly [title: string, sources: Files]> = [
	[
		'a ref, with every tag and every read of its component',
		{
			'app/components/Other.meeko': page('<b ref:name></b>', "const other = useElementRef('name')"),
			'app/pages/index.meeko': page('<ul><li each:of="[1]" ref:«name»>{name.value.length}</li></ul><p if="label" ref:«name»></p><Other />', "const name = useElementRef('«name»')\nconst again = useElementRef(`«name»`)\nconst label = 'name'"),
		},
	],
	[
		'a snippet, with its tags and its reads in the component that declares it',
		{
			'app/components/Table.meeko': page('<render snippet="snippets.«name»" args="1" /><render if="snippets[\'«name»\']" snippet="snippets.head" />', "const snippets = defineSnippets<{ «name»: [id: number]; head?: [] }>()\nconst label = 'name'"),
			'app/components/List.meeko': page('<render snippet="snippets.name" />', 'const snippets = defineSnippets<{ name: [] }>()'),
			'app/pages/first.meeko': page('<Table><snippet name="«name»" params="id">{id}</snippet></Table><List><snippet name="name">x</snippet></List>'),
			'app/pages/second.meeko': page('<Table><snippet name="head">x</snippet><snippet name="«name»">x</snippet></Table>'),
		},
	],
	[
		'a snippet that another component takes from the first one',
		{
			'app/components/Card.meeko': page('<render snippet="snippets.«name»" />', 'interface Slots { «name»: []; foot: [] }\nconst snippets = defineSnippets<Slots>()'),
			'app/components/Panel.meeko': page('<Card><snippet name="«name»"><render snippet="snippets.«name»" /></snippet><snippet name="foot">x</snippet></Card>', "const snippets = defineSnippets<Omit<CardSnippets, 'foot'>>()"),
			'app/components/Plain.meeko': page('<render snippet="snippets.foot" />', "const snippets = defineSnippets<Omit<CardSnippets, '«name»'>>()"),
			'app/pages/index.meeko': page('<Panel><snippet name="«name»">x</snippet></Panel>'),
		},
	],
	[
		'an event, with its calls and every tag that listens to it',
		{
			'app/components/Editor.meeko': page('<button on:click="() => emit(\'«name»\', 1)">x</button>', "const emit = defineEmits<{ «name»: [id: number]; close: [] }>()\nconst done = (ok: boolean) => ok ? emit('«name»', 2) : emit(ok ? '«name»' : 'close', ...([] as never))\nconst heard = () => emit.hasListener('«name»')\nconst label = 'name'"),
			'app/components/Other.meeko': page('<p></p>', "const emit = defineEmits<{ name: [] }>()\nemit('name')"),
			'app/pages/first.meeko': page('<Editor on:«name»="(id) => id" /><Other on:name="() => 1" />'),
			'app/pages/second.meeko': page('<Editor bind:on«Name»="(id) => id" on:close="() => 1" />'),
		},
	],
	[
		'an event whose map is a type of a module, also with part of it',
		{
			'app/components/Editor.meeko': page('<p></p>', "const emit = defineEmits<EditorEvents>()\nemit('«name»', 1)"),
			'app/components/Small.meeko': page('<p></p>', "const emit = defineEmits<Pick<EditorEvents, '«name»'>>()\nemit('«name»', 1)"),
			'app/pages/index.meeko': page('<Editor on:«name»="(id) => id" /><Small on:«name»="(id) => id" />'),
			'app/utils/events.ts': 'export interface EditorEvents { «name»: [id: number]; close: [] }\n',
		},
	],
	[
		'a model, with its prop and its event in the tags',
		{
			'app/components/Dialog.meeko': page('<p>{name.value}</p>', "const name = defineModel<boolean>('«name»', { default: false })\nconst label = 'name'"),
			'app/components/Other.meeko': page('<p></p>', 'const { name } = defineProps<{ name?: boolean }>()'),
			'app/components/Wrapper.meeko': page('<Dialog bind:«name»="props.«name»" />', 'const props = defineProps<DialogProps>()'),
			'app/pages/first.meeko': page('<Dialog model:«name»="shown" /><Other bind:name="shown.value" />', 'const shown = signal(false)'),
			'app/pages/second.meeko': page('<Dialog bind:«name»="true" on:update:«name»="(next) => next" /><Dialog «name» bind:onUpdate:«name»="(next) => next" /><Wrapper «name» />'),
		},
	],
	[
		'an event, with the texts that take their type from its map',
		{
			'app/components/Editor.meeko': page('<p></p>', "const emit = defineEmits<{ «name»: []; close: [] }>()\nemit('«name»')"),
			'app/components/Wrapper.meeko': page('<p></p>', "const first: keyof EditorEmits = '«name»'\nconst both: (keyof EditorEmits | 'other')[] = ['«name»', 'other', 'close']\nconst rest: Exclude<keyof EditorEmits, '«name»'> = 'close'\nconst values = null! as EditorEmits['«name»' | 'close']\nconst call = <K extends keyof EditorEmits>(key: K) => key\ncall('«name»')\nconst label: 'name' | 'close' = 'name'\nconst fields: { name: string } = { name: 'name' }"),
		},
	],
	[
		'a snippet, with the texts that look for it in the snippets',
		{
			'app/components/Table.meeko': page('<p></p>', "const snippets = defineSnippets<{ «name»?: []; foot?: [] }>()\nconst has = '«name»' in snippets\nconst other = 'name' in { name: 1 }\nconst rows: (keyof TableSnippets)[] = ['«name»']"),
		},
	],
	[
		'an event, when another component gives its own one as a property',
		{
			'app/components/Editor.meeko': page('<p></p>', 'const emit = defineEmits<{ «name»: [] }>()'),
			'app/components/Other.meeko': page('<p></p>', 'const emit = defineEmits<{ name: [] }>()'),
			'app/pages/index.meeko': page('<Editor on:«name»="() => 1" />', 'const html = Other.renderToString({ onName: () => 1 })'),
		},
	],
	[
		'a model that the tag has to pass',
		{
			'app/components/Dialog.meeko': page('<p>{open.value}</p>', "const open = defineModel<boolean>('«name»')"),
			'app/pages/index.meeko': page('<Dialog model:«name»="shown" /><Dialog bind:«name»="true" />', 'const shown = signal(false)'),
		},
	],
]

describe('a name that the script and the template share is renamed from any of its places, which its references give', () => {
	for (const [title, sources] of cases) {
		test(title, async () => {
			const { files, marks } = unmarked(sources)
			await withClient(files, async (client) => {
				const expected = renamed(sources, 'fresh')
				const places = marks.map(({ file, text }) => `${file}:${text}`).sort()
				for (const mark of marks) {
					const place = `from ${mark.file}:${mark.position.line}:${mark.position.character}`
					const { edit, found } = await requestAt(client, mark, 'fresh')
					assert.deepEqual(client.apply(edit), expected, place)
					// A module gets only the places that TypeScript does not give.
					if (mark.file.endsWith('.meeko')) assert.deepEqual(client.texts(found), places, place)
				}
			})
		})
	}
})

test('the editor asks for the name as each place writes it', async () => {
	const files = {
		'app/components/Editor.meeko': page('<p></p>', 'const emit = defineEmits<{ save: [] }>()\nconst open = defineModel<boolean>("open", { default: false })\nconst snippets = defineSnippets<{ row: [] }>()'),
		'app/pages/index.meeko': page('<Editor on:save="() => 1" on:update:open="() => 1"><snippet name="row">x</snippet></Editor><Editor bind:onSave="() => 1" model:open="shown" /><i ref:mark></i>', "const shown = signal(false)\nconst icon = useElementRef('mark')"),
	}
	const places: ReadonlyArray<readonly [needle: string, delta: number, placeholder: string]> = [
		['on:save', 4, 'save'],
		['bind:onSave', 8, 'Save'],
		['on:update:open', 10, 'open'],
		['model:open', 7, 'open'],
		['name="row', 7, 'row'],
		['ref:mark', 5, 'mark'],
		["'mark'", 2, 'mark'],
	]
	await withClient(files, async (client) => {
		const uri = await client.open('app/pages/index.meeko')
		for (const [needle, delta, placeholder] of places) {
			const position = client.at('app/pages/index.meeko', needle, delta)
			const prepared = (await client.connection.sendRequest(PrepareRenameRequest.type, { textDocument: { uri }, position })) as { range: Range; placeholder: string } | null
			assert.equal(prepared?.placeholder, placeholder, needle)
			assert.deepEqual(client.texts([{ uri, range: prepared!.range }]), [`app/pages/index.meeko:${placeholder}`], needle)
		}
	})
})

describe('a shared name whose places are not all known is rejected with the reason', () => {
	const editor = page('<p></p>', "const emit = defineEmits<{ save: [id: number]; close: [] }>()\nemit('save', 1)")
	const other = page('<p></p>', "const emit = defineEmits<{ save: [] }>()\nemit('save')")
	const events = page('<Editor on:save="() => 1" />')
	const rejected: ReadonlyArray<readonly [title: string, files: Files, needle: string, reason: RegExp, newName?: string]> = [
		['a ref read by a name that is not a literal', { 'app/pages/index.meeko': page('<p ref:save></p>', "const kind = 'save' as const\nconst item = useElementRef(kind)") }, 'ref:save', /cuyo nombre no es un texto literal/],
		['a ref name that another tag has', { 'app/pages/index.meeko': page('<p ref:save></p><p ref:fresh></p>') }, 'ref:save', /ya usa el nombre fresh/],
		['a name that a directive cannot have', { 'app/pages/index.meeko': page('<p ref:save></p>') }, 'ref:save', /no es un nombre válido/, 'not-valid'],
		['an event of a package', { 'app/pages/index.meeko': page('<BaseCard on:save="() => 1" />'), 'meeko.config.ts': 'export default { extends: ["node_modules/base"] }\n', 'node_modules/base/app/components/BaseCard.meeko': other }, 'on:save', /fuera de este proyecto/],
		['an event that no component declares', { 'app/components/Editor.meeko': page('<p></p>'), 'app/pages/index.meeko': events }, 'on:save', /su componente no lo declara/],
		['an event that is a prop of the component', { 'app/components/Editor.meeko': page('<p></p>', 'const props = defineProps<{ onSave: () => void }>()'), 'app/pages/index.meeko': events }, 'on:save', /es la prop onSave/],
		['an event whose name a type computes', { 'app/components/Editor.meeko': page('<p></p>', "const emit = defineEmits<Record<'save' | 'close', []>>()"), 'app/pages/index.meeko': events }, 'on:save', /lo calcula un tipo/],
		['an event with the name of another one', { 'app/components/Editor.meeko': editor, 'app/pages/index.meeko': events }, 'on:save', /ya usa el nombre close/, 'close'],
		['an event emitted by a name that is not a literal', { 'app/components/Editor.meeko': editor.replace("emit('save', 1)", "const send = (kind: 'save' | 'close') => emit(kind, ...([] as never))"), 'app/pages/index.meeko': events }, 'on:save', /emite un evento cuyo nombre no es un texto literal/],
		['an emit that leaves its component', { 'app/components/Editor.meeko': editor.replace("emit('save', 1)", 'watchAll(emit)'), 'app/composables/watchAll.ts': "export const watchAll = (emit: (name: 'save', id: number) => void) => emit('save', 1)\n", 'app/pages/index.meeko': events }, 'on:save', /pasa emit como valor/],
		['an event written as a property', { 'app/components/Editor.meeko': editor, 'app/pages/index.meeko': events, 'app/pages/spread.meeko': page('<p></p>', 'const props: Parameters<typeof Editor.renderToString>[0] = { onSave: () => 1 }') }, 'on:save', /spread\.meeko escribe su evento como la propiedad onSave/],
		['a tag with two components', { 'app/components/Editor.meeko': editor, 'app/components/Other.meeko': other, 'app/pages/index.meeko': events, 'app/pages/two.meeko': page('<component is="ok ? Editor : Other" on:save="() => 1" />', 'const ok = Math.random() > 0.5') }, 'on:save', /two\.meeko lo escribe en una etiqueta que también puede ser otro componente/],
		['a component known only at run time', { 'app/components/Editor.meeko': editor, 'app/pages/index.meeko': events, 'app/pages/any.meeko': page('<component is="current" on:save="() => 1" />', 'const current = null! as import("@meekojs/meeko").Component<{ onSave?: () => void }>') }, 'on:save', /any\.meeko lo escribe en un componente que sólo se conoce al ejecutar/],
		['a component with a syntax error', { 'app/components/Editor.meeko': editor, 'app/pages/index.meeko': events, 'app/pages/broken.meeko': '<template><Editor bind:onSave="() => 1" <p></template>\n' }, 'on:save', /broken\.meeko tiene un error de sintaxis/],
		['an event named in another type, which a type takes', { 'app/components/Editor.meeko': editor, 'app/pages/index.meeko': events, 'app/components/Wrapper.meeko': page('<p></p>', "type Keep = 'save'\nconst emit = defineEmits<Pick<EditorEmits, Keep>>()") }, 'on:save', /Wrapper\.meeko lo toma de otro tipo/],
		['an event named in a type of a module, which a component leaves out', { 'app/components/Editor.meeko': editor, 'app/pages/index.meeko': events, 'app/components/Wrapper.meeko': page('<p></p>', 'const emit = defineEmits<Omit<EditorEmits, Dropped>>()'), 'app/types/dropped.ts': "export type Dropped = 'save'\n" }, 'on:save', /Wrapper\.meeko lo toma de otro tipo/],
		['a snippet read by a name that is not a literal', { 'app/components/Editor.meeko': page('<p></p>', "const snippets = defineSnippets<{ save?: []; foot?: [] }>()\nconst pick = (key: 'save' | 'foot') => snippets[key]"), 'app/pages/index.meeko': page('<Editor><snippet name="save">x</snippet></Editor>') }, 'name="save', /Editor\.meeko lo lee con un nombre que no es un texto literal/],
		['the content outside every snippet', { 'app/components/Editor.meeko': page('<render snippet="snippets.default" />', 'const snippets = defineSnippets<{ default: [] }>()'), 'app/pages/index.meeko': page('<Editor><snippet name="default">x</snippet></Editor>') }, 'name="default', /es el contenido de la etiqueta/],
		['the model without a name', { 'app/components/Editor.meeko': page('<p></p>', 'const value = defineModel<string>()'), 'app/pages/index.meeko': page('<Editor bind:modelValue="\'x\'" />') }, 'bind:modelValue', /no tiene nombre/],
	]
	for (const [title, files, needle, reason, newName = 'fresh'] of rejected) {
		test(title, async () => {
			await withClient(files, async (client) => {
				const delta = needle.search(/[:"]/) + 2
				await assert.rejects(renameAt(client, 'app/pages/index.meeko', needle, newName, delta), reason)
			})
		})
	}
})

test('renaming a prop with the name of a callback keeps `on:` tags working', async () => {
	const files = {
		'app/components/Editor.meeko': page('<p></p>', 'const props = defineProps<{ onSave?: () => void }>()'),
		'app/pages/index.meeko': page('<Editor on:save="() => 1" /><Editor bind:onSave="() => 1" />'),
	}
	await withClient(files, async (client) => {
		assert.deepEqual(client.apply(await renameAt(client, 'app/components/Editor.meeko', 'onSave', 'onStore')), {
			'app/components/Editor.meeko': files['app/components/Editor.meeko'].replace('onSave', 'onStore'),
			'app/pages/index.meeko': page('<Editor on:store="() => 1" /><Editor bind:onStore="() => 1" />'),
		})
		assert.deepEqual(client.texts(await referencesAt(client, 'app/components/Editor.meeko', 'onSave', false)), ['app/pages/index.meeko:on:save', 'app/pages/index.meeko:onSave'])
		assert.equal(client.apply(await renameAt(client, 'app/components/Editor.meeko', 'onSave', 'saved'))['app/pages/index.meeko'], page('<Editor bind:saved="() => 1" /><Editor bind:saved="() => 1" />'))
	})
})

describe('a file that writes the name and has a syntax error rejects it, wherever the error is', () => {
	const editor = (script = ''): string => page('<render if="snippets.row" snippet="snippets.row" />', `const open = defineModel<boolean>('open', { default: false })\nconst snippets = defineSnippets<{ row?: [] }>()\nconst emit = defineEmits<{ save: [n: number] }>()\nemit('save', 1)\n${script}`)
	const home = (attribute = '', script = ''): string => page(`<Editor model:open="shown" on:save="(n) => n"${attribute}><snippet name="row">x</snippet></Editor>`, `const shown = signal(false)\n${script}`)
	const broken: ReadonlyArray<readonly [title: string, editor: string, home: string]> = [
		['an event with a hyphen', editor(), home(' on:row-click="() => 1"')],
		['an unfinished expression', editor(), home(' bind:label="a +"')],
		['a parenthesis that closes nothing', editor(), home(' bind:label="foo)"')],
		['a brace without its end', editor(), home(' on:close="() => {"')],
		['a directive without a name', editor(), home(' bind:')],
		['a brace without its end in the script', editor(), home('', 'const z = {')],
		['a text without its end in the script', editor(), home('', 'const z = `abc')],
		['a brace without its end in the script that declares it', editor('const z = {'), home()],
		['a text without its end in the script that declares it', editor('const z = `abc'), home()],
	]
	for (const [title, declaring, using] of broken) {
		test(title, async () => {
			const files = { 'app/components/Editor.meeko': declaring, 'app/pages/index.meeko': using, 'app/pages/other.meeko': page('<Editor on:save="(n) => n" model:open="shown"><snippet name="row">x</snippet></Editor>', 'const shown = signal(false)') }
			await withClient(files, async (client) => {
				for (const [needle, delta] of [
					['on:save', 4],
					['model:open', 7],
					['name="row', 7],
				] as const) {
					for (const from of ['app/pages/other.meeko', 'app/pages/index.meeko']) await assert.rejects(renameAt(client, from, needle, 'fresh', delta), /tiene un error de sintaxis/, `${needle} from ${from}`)
				}
			})
		})
	}

	test('but not one that has it and does not write the name', async () => {
		const files = { 'app/components/Editor.meeko': editor(), 'app/pages/index.meeko': home().replace(/ model:open="shown"/, ''), 'app/pages/broken.meeko': page('<p>{a + }</p>') }
		await withClient(files, async (client) => {
			assert.deepEqual(Object.keys(client.apply(await renameAt(client, 'app/pages/index.meeko', 'on:save', 'fresh', 4))), ['app/components/Editor.meeko', 'app/pages/index.meeko'])
		})
	})
})

test('a prop whose only other use is in a file with a syntax error is rejected', async () => {
	const files = { 'app/components/Editor.meeko': page('<p>{label}</p>', 'const { label } = defineProps<{ label: string }>()'), 'app/pages/index.meeko': page('<p>{ [ }</p><Editor label="x" />') }
	await withClient(files, async (client) => {
		await assert.rejects(renameAt(client, 'app/components/Editor.meeko', 'label: string', 'title'), /index\.meeko tiene un error de sintaxis/)
	})
})
