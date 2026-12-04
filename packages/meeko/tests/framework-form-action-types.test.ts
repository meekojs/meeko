import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

const schemas = `const schema = <I, O = I>() => ({ "~standard": { version: 1 as const, types: undefined as unknown as { input: I; output: O }, validate: (value: unknown) => ({ value: value as O }) } });
export const feedbackInput = schema<{ comment: string }>();
export const feedbackSaved = schema<undefined, { id: string }>();
export const postParams = schema<{ id: string }>();
`

const route = (options: string, params = false): string =>
	[
		'import { defineApiRoute } from "@meekojs/meeko/server";',
		`import { feedbackInput, feedbackSaved${params ? ', postParams' : ''} } from "../../${params ? '../' : ''}shared/schemas/feedback.js";`,
		`export default defineApiRoute({ ${params ? 'params: postParams, ' : ''}body: feedbackInput, response: feedbackSaved, ${options}handler: async () => ({ id: "1" }) });`,
		'',
	].join('\n')

const apiRoutes: Record<string, string> = {
	'server/api/feedback.post.ts': route('form: true, '),
	'server/api/upload.post.ts': route('form: { files: true }, '),
	'server/api/posts/[id].post.ts': route('form: true, ', true),
	'server/api/plain.post.ts': route(''),
	'server/api/search.get.ts': 'import { defineApiRoute } from "@meekojs/meeko/server";\nimport { feedbackSaved } from "../../shared/schemas/feedback.js";\nexport default defineApiRoute({ response: feedbackSaved, form: true, handler: async () => ({ id: "1" }) });\n',
}

const page = (action: string): string => ['<script lang="ts">', `const form = useForm({ initial: { comment: '' }, action: ${action}, submit: () => 'ok' });`, '</script>', '<template><p>{String(form.pending.value)}</p></template>', ''].join('\n')

async function project(context: { after(fn: () => Promise<void>): void }, files: Record<string, string>): Promise<string> {
	const root = await tempProject(context, 'form-action-types')
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await linkRepositoryPackages(root)
	for (const [name, content] of Object.entries(files)) {
		await mkdir(dirname(join(root, name)), { recursive: true })
		await writeFile(join(root, name), content)
	}
	return root
}

test('useForm({ action }) accepts the API routes that declare form, with params and a query, and rejects any other', { timeout: 180_000 }, async (context) => {
	const root = await project(context, { 'shared/schemas/feedback.ts': schemas, ...apiRoutes, 'app/pages/index.meeko': page("'/api/feedback'") })
	const accepted = ["'/api/feedback'", "'/api/feedback?from=home'", "'/api/upload'", "'/api/posts/42'", "'/api/posts/42?x=1'", '`/api/posts/${String(7)}`']
	for (const action of accepted) {
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), page(action))
		await assert.doesNotReject(checkFrameworkProject(root), `action ${action} is accepted`)
	}
	// Not a route, a route without form, a GET route and another prefix.
	for (const action of ["'/api/nope'", "'/api/plain'", "'/api/search'", "'/feedback'", "'/api/feedbackish'"]) {
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), page(action))
		await assert.rejects(checkFrameworkProject(root), /index\.meeko:2:\d+ TS2769[\s\S]*is not assignable to type/, `action ${action} is rejected`)
	}
})

test('useForm({ action }) accepts any string while no route declares form', { timeout: 120_000 }, async (context) => {
	const root = await project(context, { 'shared/schemas/feedback.ts': schemas, 'server/api/plain.post.ts': route(''), 'app/pages/index.meeko': page("'/api/anything'") })
	await assert.doesNotReject(checkFrameworkProject(root))
})
