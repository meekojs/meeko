import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

const schemas = `const schema = <I, O = I>() => ({ "~standard": { version: 1 as const, types: undefined as unknown as { input: I; output: O }, validate: (value: unknown) => ({ value: value as O }) } });
export const feedbackInput = schema<{ comment: string }>();
export const feedbackSaved = schema<undefined, { id: string }>();
export const postSaved = schema<undefined, { title: string }>();
export const slugSaved = schema<undefined, { slug: string }>();
export const postParams = schema<{ id: string }>();
export const orderInput = schema<{ when: string; size: "s" | "m"; address: { city: string; zip?: string }; tags: string[]; note?: string }>();
export const paymentInput = schema<{ type: "card"; number: string } | { type: "cash"; change: number }>();
`

const api = (options: string, response = 'feedbackSaved', nested = false, body = 'feedbackInput'): string =>
	[
		'import { defineApiRoute } from "@meekojs/meeko/server";',
		`import { ${body}, ${response}${response === 'postSaved' ? ', postParams' : ''} } from "../../${nested ? '../' : ''}shared/schemas/feedback.js";`,
		`export default defineApiRoute({ ${response === 'postSaved' ? 'params: postParams, ' : ''}body: ${body}, response: ${response}, ${options}handler: async () => ({} as never) });`,
		'',
	].join('\n')

const routes: Record<string, string> = {
	'server/api/feedback.post.ts': api('form: true, '),
	'server/api/posts/[id].post.ts': api('form: true, ', 'postSaved', true),
	'server/api/posts/new.post.ts': api('form: true, ', 'slugSaved', true),
	'server/api/order.post.ts': api('form: true, ', 'feedbackSaved', false, 'orderInput'),
	'server/api/payment.post.ts': api('form: true, ', 'feedbackSaved', false, 'paymentInput'),
	'server/api/plain.post.ts': api(''),
	'server/api/export.post.ts': ['import { defineApiRoute } from "@meekojs/meeko/server";', 'import { feedbackInput } from "../../shared/schemas/feedback.js";', 'export default defineApiRoute({ body: feedbackInput, contentType: "response", form: true, handler: async () => new Response("csv") });', ''].join('\n'),
}

/** The helper types and values of every page: `Equal`, a schema whose output differs, and `initial`. */
const prelude = [
	'type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;',
	'const schema = { "~standard": { version: 1 as const, types: undefined as unknown as { input: { comment: string }; output: { comment: string; length: number } }, validate: (value: unknown) => ({ value: value as { comment: string; length: number } }) } };',
	'const initial = { comment: "" };',
]

/** The page whose script is `statements`, one per line, after the prelude. */
const page = (statements: readonly string[]): string => ['<script lang="ts">', ...prelude, ...statements, '</script>', '<template><p>ok</p></template>', ''].join('\n')
/** The line of `index.meeko` where the first statement is: after `<script>` and the prelude. */
const firstLine = prelude.length + 2

async function project(context: { after(fn: () => Promise<void>): void }, files: Record<string, string>): Promise<string> {
	const root = await tempProject(context, 'form-default-submit-types')
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await linkRepositoryPackages(root)
	for (const [name, content] of Object.entries(files)) {
		await mkdir(dirname(join(root, name)), { recursive: true })
		await writeFile(join(root, name), content)
	}
	return root
}

/** A line that is a type error unless the awaited `submit` of `name` resolves to exactly `result`. */
let checks = 0
const resultIs = (name: string, result: string): string => `const ${name}Check${++checks}: true = null as unknown as Equal<Awaited<ReturnType<typeof ${name}.submit>>, ${result}>;`

/** The lines of `index.meeko` that the checker reports, or none when it accepts the project. */
async function errorLines(root: string): Promise<number[]> {
	try {
		await checkFrameworkProject(root)
		return []
	} catch (error) {
		return [...String((error as Error).message).matchAll(/index\.meeko:(\d+):\d+ TS\d+/g)].map((match) => Number(match[1]))
	}
}

type Case = readonly [statement: string, rejected: boolean]

/** Checks `cases` as the statements of one page: the checker must report exactly the rejected lines. */
async function expectCases(root: string, cases: readonly Case[]): Promise<void> {
	await writeFile(join(root, 'app', 'pages', 'index.meeko'), page(cases.map(([statement]) => statement)))
	const expected = cases.flatMap(([, rejected], index) => (rejected ? [firstLine + index] : []))
	assert.deepEqual([...new Set(await errorLines(root))], expected)
}

test('useForm({ action }) makes submit optional and infers its result from the route', { timeout: 240_000 }, async (context) => {
	const root = await project(context, { 'shared/schemas/feedback.ts': schemas, ...routes, 'app/pages/index.meeko': page([]) })
	await expectCases(root, [
		// With an action, `submit` is optional, with or without a schema, and the result comes from the route.
		['const staticRoute = useForm({ schema, initial, action: "/api/feedback" });', false],
		[resultIs('staticRoute', '{ id: string } | undefined'), false],
		['const plainStatic = useForm({ initial, action: "/api/feedback?x=1" });', false],
		[resultIs('plainStatic', '{ id: string } | undefined'), false],
		['const dynamicRoute = useForm({ schema, initial, action: "/api/posts/42" });', false],
		[resultIs('dynamicRoute', '{ title: string } | undefined'), false],
		['const dynamicQuery = useForm({ initial, action: "/api/posts/42?x=1" });', false],
		[resultIs('dynamicQuery', '{ title: string } | undefined'), false],
		['const dynamicTemplate = useForm({ initial, action: `/api/posts/${String(7)}` });', false],
		[resultIs('dynamicTemplate', '{ title: string } | undefined'), false],
		// `/api/posts/new` also matches `/api/posts/[id]`: the static route wins.
		['const staticWins = useForm({ initial, action: "/api/posts/new" });', false],
		[resultIs('staticWins', '{ slug: string } | undefined'), false],
		['const staticWinsQuery = useForm({ initial, action: "/api/posts/new?x=1" });', false],
		[resultIs('staticWinsQuery', '{ slug: string } | undefined'), false],
		// `onSuccess` and the form itself see the inferred result.
		['const onSuccess = useForm({ schema, initial, action: "/api/feedback", onSuccess: (saved, current) => { const id: string = saved.id; const again: { id: string } | undefined = current.submitted.value ? saved : undefined; void [id, again]; } });', false],
		// An explicit `submit` still decides the result, and a response route takes one.
		['const explicit = useForm({ schema, initial, action: "/api/feedback", submit: (values) => values.length });', false],
		[resultIs('explicit', 'number | undefined'), false],
		['const response = useForm({ initial, action: "/api/export", submit: () => "own" });', false],
		[resultIs('response', 'string | undefined'), false],
		['const formOnly = useForm({ initial, submit: () => 1 });', false],
		[resultIs('formOnly', 'number | undefined'), false],
		// The route's `body` does not have to know every field: a UI-only one is fine.
		['const uiOnly = useForm({ initial: { comment: "", confirm: "" }, action: "/api/feedback" });', false],
		['const attrs: { readonly method?: "post"; readonly action?: string; readonly enctype?: "multipart/form-data"; readonly novalidate?: true } = staticRoute.formAttrs.value;', false],
	])
})

test("the default submit compares the form's input with the body of the route", { timeout: 240_000 }, async (context) => {
	const root = await project(context, { 'shared/schemas/feedback.ts': schemas, ...routes, 'app/pages/index.meeko': page([]) })
	const withInput = (type: string, initial: string, action: string): string => `useForm({ schema: null as unknown as { "~standard": { version: 1; types?: { input: ${type}; output: unknown }; validate: (value: unknown) => { value: unknown } } }, initial: ${initial}, action: "${action}" });`
	await expectCases(root, [
		// Without a schema, the type of `initial` is only where each field starts.
		['useForm({ initial: { when: new Date(), size: "", address: { city: "", extra: 1 }, tags: [] }, action: "/api/order" });', false],
		['useForm({ initial: { when: null, size: "s", address: { city: "" }, tags: [""] }, action: "/api/order" });', false],
		['useForm({ initial: { type: "cash", change: 0 }, action: "/api/payment?x=1" });', false],
		['useForm({ initial: { coment: "" }, action: "/api/feedback" });', true],
		['useForm({ initial: { comment: 1 }, action: "/api/feedback" });', true],
		['useForm({ initial: { when: "", size: "", address: { street: "" }, tags: [] }, action: "/api/order" });', true],
		['useForm({ initial: { when: "", size: "", address: { city: "" }, tags: [1] }, action: "/api/order" });', true],
		['useForm({ initial: { type: "cash" }, action: "/api/payment" });', true],
		// With one, its input is what the form may send.
		[withInput('{ comment: string; confirm: string }', '{ comment: "", confirm: "" }', '/api/feedback'), false],
		[withInput('{ text: string }', '{ text: "" }', '/api/feedback'), true],
		[withInput('{ comment: string | null }', '{ comment: "" }', '/api/feedback'), true],
		[withInput('{ comment?: string }', '{ comment: "" }', '/api/feedback'), true],
		// An own `submit` decides what travels.
		['useForm({ initial: { coment: "" }, action: "/api/feedback", submit: () => 1 });', false],
	])
	await writeFile(join(root, 'app', 'pages', 'index.meeko'), page(['useForm({ schema, initial, action: "/api/order" });']))
	await assert.rejects(checkFrameworkProject(root), /FieldsNotAcceptedByAction<"address" \| "size" \| "tags" \| "when">/, 'the error names the fields')
})

test('submit stays required without an action and for a route that answers with a Response, and a wrong result type fails', { timeout: 240_000 }, async (context) => {
	const root = await project(context, { 'shared/schemas/feedback.ts': schemas, ...routes, 'app/pages/index.meeko': page([]) })
	await expectCases(root, [
		['const fine = useForm({ schema, initial, action: "/api/feedback" });', false],
		['useForm({ schema, initial, action: "/api/export" });', true],
		['useForm({ initial, action: "/api/export?x=1" });', true],
		['useForm({ schema, initial });', true],
		['useForm({ initial });', true],
		['useForm({ initial, action: "/api/plain" });', true],
		['useForm({ initial, action: "/api/export", submit: () => 1 });', false],
		[resultIs('fine', '{ title: string } | undefined'), true],
		[resultIs('fine', '{ id: string } | undefined'), false],
		['const readOnly = useForm({ initial, action: "/api/feedback" }); readOnly.formAttrs.value = {};', true],
	])
})

test('without generated form routes, action makes submit optional and the result is unknown', { timeout: 120_000 }, async (context) => {
	const root = await project(context, { 'shared/schemas/feedback.ts': schemas, 'server/api/plain.post.ts': api(''), 'app/pages/index.meeko': page([]) })
	await expectCases(root, [
		['const loose = useForm({ schema, initial, action: "/api/anything" });', false],
		[resultIs('loose', 'unknown'), false],
		['const looseNoSchema = useForm({ initial, action: "/api/anything?x=1" });', false],
		[resultIs('looseNoSchema', 'unknown'), false],
		[resultIs('looseNoSchema', 'string | undefined'), true],
		['useForm({ initial });', true],
		['useForm({ schema, initial });', true],
	])
})
