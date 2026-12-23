import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type { AppManifest } from '../src/framework-server.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { createServerApp, defineApiRoute, defineServerRuntime } from '../src/framework-server.ts'
import { ClientError, useForm } from '../src/framework.ts'
import { createRoot, provideErrorHandler } from '../src/index.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

type Issue = { readonly message: string; readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] }
type Result<O> = { readonly value: O; readonly issues?: undefined } | { readonly issues: readonly Issue[] }

/** A Standard Schema v1 written by hand, with the same shape as a Valibot schema. */
function schema<I, O = I>(validate: (value: I) => Result<O>) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'test',
			validate: (value: unknown) => validate(value as I),
			types: undefined as { readonly input: I; readonly output: O } | undefined,
		},
	}
}

type Feedback = { comment: string; rating: string }
type FeedbackOutput = { comment: string; rating: number }

/** The output differs from the input (trimmed text, a number), so a test can tell which one travels: the input does. */
const feedback = schema<Feedback, FeedbackOutput>((input) => {
	const issues: Issue[] = []
	const comment = input.comment.trim()
	if (!comment) issues.push({ message: 'Escribe un comentario.', path: [{ key: 'comment' }] })
	return issues.length ? { issues } : { value: { comment, rating: Number(input.rating) } }
})

const globals = globalThis as unknown as { document?: unknown; fetch: typeof fetch }

interface Sent {
	readonly url: string
	readonly method: string | undefined
	readonly csrf: string | null
	readonly contentType: string | null
	readonly body: string | undefined
}

/**
 * Runs `work` with a document that holds the CSRF meta and a stubbed `fetch`, as the browser has
 * them: the default `submit` reads both from the globals, like `createBrowserClientOptions`.
 */
async function withBrowser<T>(respond: (request: Sent) => Response | Promise<Response>, work: (sent: Sent[]) => Promise<T>): Promise<T> {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	const meta = browser.document.createElement('meta')
	meta.setAttribute('name', 'meeko-csrf-token')
	meta.setAttribute('content', 'token-1')
	browser.document.head.append(meta)
	const sent: Sent[] = []
	const originalFetch = globals.fetch
	const originalDocument = globals.document
	globals.document = browser.document
	globals.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const headers = new Headers(init?.headers)
		const request: Sent = { url: String(input), method: init?.method, csrf: headers.get('x-meeko-csrf'), contentType: headers.get('content-type'), body: typeof init?.body === 'string' ? init.body : undefined }
		sent.push(request)
		return respond(request)
	}) as typeof fetch
	try {
		return await work(sent)
	} finally {
		globals.fetch = originalFetch
		if (originalDocument === undefined) delete globals.document
		else globals.document = originalDocument
		browser.happyDOM.abort()
	}
}

/** Runs `work` inside a component root with an error observer, as a component script would. */
function withObserver<T>(work: () => T): { value: T; reported: unknown[]; dispose: () => void } {
	const reported: unknown[] = []
	let dispose!: () => void
	const value = createRoot((release) => {
		dispose = release
		provideErrorHandler((error) => {
			reported.push(error)
		})
		return work()
	})
	return { value, reported, dispose }
}

test('formAttrs holds the native form attributes: the route and multipart with an action, novalidate with a schema', () => {
	const both = createRoot(() => useForm({ schema: feedback, initial: { comment: '', rating: '' }, action: '/api/feedback?from=home' }))
	assert.deepEqual({ ...both.formAttrs.value }, { method: 'post', action: '/api/feedback?from=home', enctype: 'multipart/form-data', novalidate: true })

	const actionOnly = createRoot(() => useForm({ initial: { comment: '' }, action: '/api/posts/42', submit: () => 'ok' }))
	assert.deepEqual({ ...actionOnly.formAttrs.value }, { method: 'post', action: '/api/posts/42', enctype: 'multipart/form-data' }, 'multipart with or without files')

	const schemaOnly = createRoot(() => useForm({ schema: feedback, initial: { comment: '', rating: '' }, submit: () => 'ok' }))
	assert.deepEqual({ ...schemaOnly.formAttrs.value }, { novalidate: true })

	const neither = createRoot(() => useForm({ initial: { comment: '' }, submit: () => 'ok' }))
	assert.deepEqual({ ...neither.formAttrs.value }, {})

	for (const attrs of [both.formAttrs.value, actionOnly.formAttrs.value, schemaOnly.formAttrs.value, neither.formAttrs.value]) {
		assert.deepEqual(
			Object.keys(attrs).filter((key) => key.startsWith('on')),
			[],
			'never an event handler',
		)
		assert.equal(Object.isFrozen(attrs), true)
	}
})

test('the default submit posts the validated input as JSON to the action, with the CSRF header, and resolves the parsed result', { timeout: 30_000 }, async () => {
	await withBrowser(
		() => Response.json({ id: 'f1' }),
		async (sent) => {
			const { value: form, dispose } = withObserver(() => useForm({ schema: feedback, initial: { comment: '  Muy bien ', rating: '5' }, action: '/api/feedback' }))
			const result = await form.submit()
			assert.deepEqual(result, { id: 'f1' })
			assert.equal(form.submitted.value, true)
			assert.equal(form.error.value, null)
			assert.equal(sent.length, 1)
			assert.deepEqual(sent[0], { url: '/api/feedback', method: 'POST', csrf: 'token-1', contentType: 'application/json', body: '{"comment":"  Muy bien ","rating":"5"}' }, 'what the user typed: the route transforms it with its own schema')
			const outcome = await form.trySubmit()
			assert.deepEqual(outcome, { ok: true, result: { id: 'f1' } })
			dispose()
		},
	)
})

test('a schema that transforms runs once, on the server, with or without JavaScript', { timeout: 30_000 }, async () => {
	// Like `v.object({ amount: v.pipe(v.string(), v.transform(Number)) })`: a number is not its input.
	const amount = schema<{ amount: string }, { amount: number }>((input) => (typeof input.amount === 'string' && input.amount !== '' ? { value: { amount: Number(input.amount) } } : { issues: [{ message: `Expected string but received ${JSON.stringify(input.amount)}`, path: [{ key: 'amount' }] }] }))
	const saved: unknown[] = []
	const manifest: AppManifest = {
		version: 1,
		routes: [],
		server: { api: [{ kind: 'api', file: '/server/api/amount.post.ts', pathname: '/api/amount', method: 'POST', clientKey: 'amount' }], rpc: [] },
		routeMiddleware: [],
		serverMiddleware: [],
		client: { entry: '/assets/entry.js', css: [], preload: [] },
	}
	const route = defineApiRoute({
		body: amount,
		status: 204,
		form: true,
		handler: ({ body }) => {
			saved.push(body)
		},
	})
	const server = await createServerApp({ manifest, production: false, runtime: defineServerRuntime(() => ({ onError: () => {} })), load: async () => ({ default: route }) })
	const origin = 'https://example.test'
	try {
		await withBrowser(
			({ url, method, csrf, contentType, body }) => server.fetch(new Request(new URL(url, origin), { method: method ?? 'GET', body: body ?? null, headers: { origin, ...(csrf ? { 'x-meeko-csrf': csrf } : {}), ...(contentType ? { 'content-type': contentType } : {}) } })),
			async () => {
				const { value: form, dispose } = withObserver(() => useForm({ schema: amount, initial: { amount: '12.5' }, action: '/api/amount' }))
				assert.deepEqual(await form.trySubmit(), { ok: true, result: undefined })
				assert.deepEqual({ ...form.errors.value }, {})
				dispose()
			},
		)
		const native = await server.fetch(new Request(`${origin}/api/amount`, { method: 'POST', body: 'amount=12.5&return=%2F', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' } }))
		assert.equal(native.status, 303)
		assert.deepEqual(saved, [{ amount: 12.5 }, { amount: 12.5 }], 'the same value with JavaScript and without it')
	} finally {
		await server.close()
	}
})

test('without a schema the default submit sends the field values, and the action keeps its query', { timeout: 30_000 }, async () => {
	await withBrowser(
		() => Response.json({ ok: true }),
		async (sent) => {
			const saved: unknown[] = []
			const { value: form, dispose } = withObserver(() =>
				useForm({
					initial: { email: 'a@b.c', tags: ['x'] },
					action: '/api/posts/42?from=home&tag=a&tag=b&filter[a]=1#top',
					onSuccess: (result) => {
						saved.push(result)
					},
				}),
			)
			assert.deepEqual({ ...form.formAttrs.value }, { method: 'post', action: '/api/posts/42?from=home&tag=a&tag=b&filter[a]=1#top', enctype: 'multipart/form-data' })
			await form.submit()
			assert.deepEqual(saved, [{ ok: true }])
			assert.equal(sent[0]!.url, '/api/posts/42?from=home&tag=a&tag=b&filter%5Ba%5D=1')
			assert.equal(sent[0]!.method, 'POST')
			assert.equal(sent[0]!.csrf, 'token-1')
			assert.equal(sent[0]!.body, '{"email":"a@b.c","tags":["x"]}')
			dispose()
		},
	)
})

test('the default submit maps a 400 with issues to the fields and a 409 to error, like an explicit submit', { timeout: 30_000 }, async () => {
	let status = 400
	const invalidBody = {
		code: 'INVALID_BODY',
		status: 400,
		requestId: 'r',
		issues: [
			{ path: 'comment', message: 'Demasiado corto.' },
			{ path: '', message: 'Revisa los datos.' },
		],
	}
	await withBrowser(
		() => (status === 400 ? Response.json(invalidBody, { status: 400 }) : Response.json({ code: 'DUPLICATE', status: 409, requestId: 'r' }, { status: 409 })),
		async () => {
			const { value: form, reported, dispose } = withObserver(() => useForm({ schema: feedback, initial: { comment: 'Hola', rating: '1' }, action: '/api/feedback' }))
			const invalid = await form.trySubmit()
			assert.equal(invalid.ok, false)
			assert.equal(!invalid.ok && invalid.reason, 'invalid')
			assert.deepEqual({ ...form.errors.value }, { comment: 'Demasiado corto.' })
			assert.equal(form.error.value, 'Revisa los datos.')
			assert.equal(form.failure.value instanceof ClientError && form.failure.value.status, 400)
			assert.equal(form.submitted.value, false)

			status = 409
			const conflict = await form.trySubmit()
			assert.equal(!conflict.ok && conflict.reason, 'error')
			assert.deepEqual({ ...form.errors.value }, {})
			assert.equal(form.error.value, 'DUPLICATE')
			assert.equal(form.failure.value instanceof ClientError && form.failure.value.status, 409)
			assert.deepEqual(reported, [], 'a public server error is an expected answer')
			dispose()
		},
	)
})

test('a network failure of the default submit is the form error and reaches the error observer', { timeout: 30_000 }, async () => {
	await withBrowser(
		() => {
			throw new TypeError('fetch failed')
		},
		async () => {
			const { value: form, reported, dispose } = withObserver(() => useForm({ initial: { comment: 'x' }, action: '/api/feedback' }))
			assert.equal(await form.submit(), undefined)
			assert.equal(form.error.value, 'fetch failed')
			assert.equal(reported.length, 1)
			dispose()
		},
	)
})

test('a 204 resolves undefined and still counts as submitted', { timeout: 30_000 }, async () => {
	await withBrowser(
		() => new Response(null, { status: 204 }),
		async () => {
			const { value: form, dispose } = withObserver(() => useForm({ initial: { comment: 'x' }, action: '/api/feedback' }))
			assert.deepEqual(await form.trySubmit(), { ok: true, result: undefined })
			assert.equal(form.submitted.value, true)
			dispose()
		},
	)
})

test('an explicit submit still wins over the default one', { timeout: 30_000 }, async () => {
	await withBrowser(
		() => Response.json({ never: true }),
		async (sent) => {
			const { value: form, dispose } = withObserver(() => useForm({ initial: { comment: 'x' }, action: '/api/feedback', submit: (values) => `own:${values.comment}` }))
			assert.equal(await form.submit(), 'own:x')
			assert.deepEqual(sent, [])
			dispose()
		},
	)
})

test('an explicit submit next to an action still receives the schema output, and nothing is posted', { timeout: 30_000 }, async () => {
	await withBrowser(
		() => Response.json({ never: true }),
		async (sent) => {
			const received: unknown[] = []
			const { value: form, dispose } = withObserver(() =>
				useForm({
					schema: feedback,
					initial: { comment: '  Muy bien ', rating: '5' },
					action: '/api/feedback',
					submit: (values) => {
						received.push(values)
						return 'own'
					},
				}),
			)
			assert.equal(await form.submit(), 'own')
			assert.deepEqual(received, [{ comment: 'Muy bien', rating: 5 }])
			assert.deepEqual(sent, [])
			dispose()
		},
	)
})

test('a form with neither submit nor action reports a TypeError when submitted', async () => {
	const { value: form, reported, dispose } = withObserver(() => useForm({ initial: { comment: 'x' } } as unknown as Parameters<typeof useForm>[0]))
	assert.equal(await form.submit(), undefined)
	assert.match(form.error.value ?? '', /submit/)
	assert.equal(reported.length, 1)
	assert.equal(reported[0] instanceof TypeError, true)
	dispose()
})

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

const pages = {
	'native.meeko': `<script lang="ts">
import { useForm } from "@meekojs/meeko/framework";
const feedback = {
  "~standard": {
    version: 1 as const,
    vendor: "test",
    types: undefined as { input: { comment: string }; output: { comment: string } } | undefined,
    validate: (value: unknown) => ({ value: value as { comment: string } }),
  },
};
const form = useForm({ schema: feedback, initial: { comment: "" }, action: "/api/feedback?from=home" });
</script>
<template><form class="native" bind="form.formAttrs.value" on:submit="form.submit"><input type="hidden" name="_csrf" bind:value="form.csrfToken"><input name="comment" model="form.fields.comment"></form></template>`,
	'plain.meeko': `<script lang="ts">
import { useForm } from "@meekojs/meeko/framework";
const form = useForm({ initial: { comment: "" }, submit: () => "ok" });
</script>
<template><form class="plain" bind="form.formAttrs.value" on:submit="form.submit"><input name="comment" model="form.fields.comment"></form></template>`,
}

async function loadPages(): Promise<{ components: Record<string, ClientComponent>; cleanup: () => Promise<void> }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'form-default-submit-'))
	const runtimeUrl = (path: string): string => JSON.stringify(fileUrl(path))
	const components: Record<string, ClientComponent> = {}
	for (const [file, source] of Object.entries(pages)) {
		const code = compile(source, join(directory, file))
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtimeUrl('src/internal.ts')}`)
			.replace(`from "@meekojs/meeko/framework"`, `from ${runtimeUrl('src/framework.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtimeUrl('src/index.ts')}`)
		await writeFile(join(directory, file.replace(/\.meeko$/, '.ts')), code)
	}
	for (const file of Object.keys(pages)) components[file] = (await import(pathToFileURL(join(directory, file.replace(/\.meeko$/, '.ts'))).href)) as ClientComponent
	return { components, cleanup: () => removeDirectory(directory) }
}

test('a .meeko form with bind="form.formAttrs.value" renders method, action, enctype and novalidate in SSR', { timeout: 60_000 }, async () => {
	const { components, cleanup } = await loadPages()
	try {
		const { createFrameworkHandler } = (await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes
		const routes: readonly RouteRecord[] = createRouteManifest([
			{ id: '/', file: 'native.meeko', layouts: [] },
			{ id: '/plain', file: 'plain.meeko', layouts: [] },
		])
		const server = createFrameworkHandler({ routes, loadPage: async (file) => components[file]! })
		const html = (await (await server(new Request('https://example.test/', { headers: { accept: 'text/html' } }))).text()).replace(/<!--[\s\S]*?-->/g, '')
		const tag = /<form\b[^>]*class="native"[^>]*>/.exec(html)?.[0] ?? ''
		assert.match(tag, /\smethod="post"/)
		assert.match(tag, /\saction="\/api\/feedback\?from=home"/)
		assert.match(tag, /\senctype="multipart\/form-data"/)
		assert.match(tag, /\snovalidate=""/, 'novalidate is a present boolean attribute')
		assert.doesNotMatch(tag, /\bon[a-z]+=|submit/, 'no handler travels in the attributes')

		const plain = (await (await server(new Request('https://example.test/plain', { headers: { accept: 'text/html' } }))).text()).replace(/<!--[\s\S]*?-->/g, '')
		const plainTag = /<form\b[^>]*class="plain"[^>]*>/.exec(plain)?.[0] ?? ''
		assert.doesNotMatch(plainTag, /method=|action=|enctype=|novalidate/, 'no action and no schema: no attributes')
	} finally {
		await cleanup()
	}
})
