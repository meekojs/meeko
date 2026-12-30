import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, Schema, ServerApp } from '../src/framework-server.ts'
import type { Form } from '../src/framework.ts'

import { collectMounted } from '../src/app/runtime/lifecycle.ts'
import { hydrateWithStateStore, StateStore } from '../src/app/runtime/state.ts'
import { ApiError, createServerApp, defineApiRoute, defineServerRuntime, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { useFieldArray, useForm } from '../src/framework.ts'
import { echoForm, echoValues, formFlashCookie, maxFormDepth, planFormConversion, urlencodedEntries } from '../src/server/forms/index.ts'
import { maxFlashDepth, parseFormFlash } from '../src/shared/form-flash.ts'

type Issue = { readonly message: string; readonly path?: readonly { readonly key: PropertyKey }[] }
type Feedback = { page: string; rating: number; helpful: boolean; comment: string; tags: string[] }

/** A Standard Schema written by hand, shaped like Valibot's: typed fields, no conversion of its own. */
const feedbackInput: Schema<Partial<Feedback>, Feedback> = {
	'~standard': {
		version: 1,
		validate(value) {
			const input = (value ?? {}) as Record<string, unknown>
			const issues: Issue[] = []
			if (typeof input.page !== 'string' || !input.page) issues.push({ message: 'Falta la página.', path: [{ key: 'page' }] })
			if (typeof input.rating !== 'number' || input.rating < 1 || input.rating > 5) issues.push({ message: 'Elige de 1 a 5.', path: [{ key: 'rating' }] })
			if (input.helpful !== undefined && typeof input.helpful !== 'boolean') issues.push({ message: 'Sí o no.', path: [{ key: 'helpful' }] })
			if (input.comment !== undefined && typeof input.comment !== 'string') issues.push({ message: 'Escribe texto.', path: [{ key: 'comment' }] })
			if (input.tags !== undefined && !(Array.isArray(input.tags) && input.tags.every((tag) => typeof tag === 'string'))) issues.push({ message: 'Etiquetas no válidas.', path: [{ key: 'tags' }] })
			if (issues.length) return { issues }
			return { value: { page: input.page as string, rating: input.rating as number, helpful: (input.helpful as boolean | undefined) ?? false, comment: (input.comment as string | undefined) ?? '', tags: (input.tags as string[] | undefined) ?? [] } }
		},
	},
}
const savedSchema: Schema<{ id: string }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { id: string } }) } }
const uploadInput: Schema<{ file: File }> = {
	'~standard': {
		version: 1,
		validate(value) {
			const file = (value as { file?: unknown } | undefined)?.file
			return file instanceof File ? { value: { file } } : { issues: [{ message: 'Adjunta un archivo.', path: [{ key: 'file' }] }] }
		},
	},
}

/** An asynchronous schema with a side effect, as a uniqueness check against a database would have. */
const asyncChecks: unknown[] = []
const asyncInput: Schema<{ rating: number }> = {
	'~standard': {
		version: 1,
		async validate(value) {
			asyncChecks.push(value)
			const rating = (value as { rating?: unknown } | undefined)?.rating
			return typeof rating === 'number' ? { value: { rating } } : { issues: [{ message: 'Un número.', path: [{ key: 'rating' }] }] }
		},
	},
}

type Order = { customer: string; address: { city: string }; items: { name: string; qty: number }[] }
/** A nested schema written by hand: an object, and an array of rows with a typed number. */
const orderInput: Schema<unknown, Order> = {
	'~standard': {
		version: 1,
		validate(value) {
			const input = (value ?? {}) as { customer?: unknown; address?: { city?: unknown }; items?: { name?: unknown; qty?: unknown }[] }
			const issues: Issue[] = []
			if (typeof input.customer !== 'string' || !input.customer) issues.push({ message: 'Falta el cliente.', path: [{ key: 'customer' }] })
			if (typeof input.address?.city !== 'string' || !input.address.city) issues.push({ message: 'Falta la ciudad.', path: [{ key: 'address' }, { key: 'city' }] })
			if (!Array.isArray(input.items) || !input.items.length) issues.push({ message: 'Añade una línea.', path: [{ key: 'items' }] })
			else
				input.items.forEach((item, index) => {
					if (typeof item?.name !== 'string' || !item.name) issues.push({ message: 'Falta el nombre.', path: [{ key: 'items' }, { key: index }, { key: 'name' }] })
					if (typeof item?.qty !== 'number') issues.push({ message: 'Una cantidad.', path: [{ key: 'items' }, { key: index }, { key: 'qty' }] })
				})
			if (issues.length) return { issues }
			return { value: value as Order }
		},
	},
}

type Outline = { title: string; sections: { entries: { name: string }[] }[] }
/** An array inside the rows of another: the name of its fields has five segments, the most that `Paths` allows. */
const outlineInput: Schema<unknown, Outline> = {
	'~standard': {
		version: 1,
		validate(value) {
			const input = (value ?? {}) as Partial<Outline>
			const issues: Issue[] = []
			for (const [at, section] of (input.sections ?? []).entries()) {
				for (const [index, entry] of (section.entries ?? []).entries()) {
					if (!entry.name) issues.push({ message: 'Falta el nombre.', path: [{ key: 'sections' }, { key: at }, { key: 'entries' }, { key: index }, { key: 'name' }] })
				}
			}
			return issues.length ? { issues } : { value: value as Outline }
		},
	},
}

type Campus = { org: { site: { building: { floor: { rooms: { name: string; tags?: string[] }[] } } } } }
/** An array at the end of the longest path `useFieldArray` takes: its fields have seven segments, the most a typed form names. */
const campusInput: Schema<unknown, Campus> = {
	'~standard': {
		version: 1,
		validate(value) {
			const rooms = (value as Partial<Campus> | undefined)?.org?.site?.building?.floor?.rooms ?? []
			const issues: Issue[] = rooms.flatMap((room, index) => (room.name ? [] : [{ message: 'Falta el nombre.', path: ['org', 'site', 'building', 'floor', 'rooms', index, 'name'].map((key) => ({ key })) }]))
			return issues.length ? { issues } : { value: value as Campus }
		},
	},
}

type Project = { name: string; notify?: boolean; qty?: number; tags?: string[]; options?: { news?: boolean }; rows?: { title: string; done?: boolean; qty?: number }[]; meta?: { agree?: boolean } }
/** Optional typed fields that reject their text, as `v.optional(v.boolean())` and `v.optional(v.number())` do. */
const projectInput: Schema<unknown, Project> = {
	'~standard': {
		version: 1,
		validate(value) {
			const input = (value ?? {}) as { name?: unknown; notify?: unknown; qty?: unknown; tags?: unknown; options?: { news?: unknown }; meta?: { agree?: unknown }; rows?: { done?: unknown; qty?: unknown }[] }
			const issues: Issue[] = []
			const optional = (found: unknown, type: 'boolean' | 'number', ...path: PropertyKey[]) => {
				if (found !== undefined && typeof found !== type) issues.push({ message: `Se esperaba ${type}.`, path: path.map((key) => ({ key })) })
			}
			if (typeof input.name !== 'string' || !input.name) issues.push({ message: 'Falta el nombre.', path: [{ key: 'name' }] })
			optional(input.notify, 'boolean', 'notify')
			optional(input.qty, 'number', 'qty')
			optional(input.options?.news, 'boolean', 'options', 'news')
			optional(input.meta?.agree, 'boolean', 'meta', 'agree')
			if (input.tags !== undefined && !Array.isArray(input.tags)) issues.push({ message: 'Una lista.', path: [{ key: 'tags' }] })
			for (const [index, row] of (input.rows ?? []).entries()) {
				optional(row.done, 'boolean', 'rows', index, 'done')
				optional(row.qty, 'number', 'rows', index, 'qty')
			}
			return issues.length ? { issues } : { value: value as Project }
		},
	},
}

type Contact = { name: string; email?: string; when?: string | null; tags?: string[]; meta?: { note?: string }; rows?: { note?: string; qty?: number; done?: boolean }[] }
/** Optional fields that read an empty text as not given, as a transform of `""` to `undefined` does. */
const contactInput: Schema<unknown, Contact> = {
	'~standard': {
		version: 1,
		validate(value) {
			const input = (value ?? {}) as { email?: unknown; when?: unknown; tags?: unknown; meta?: { note?: unknown }; rows?: { note?: unknown; qty?: unknown }[] }
			const issues: Issue[] = []
			const reject = (found: unknown, ...path: PropertyKey[]) => {
				if (found === '') issues.push({ message: 'Vacío.', path: path.map((key) => ({ key })) })
			}
			reject(input.email, 'email')
			reject(input.when, 'when')
			reject(input.tags, 'tags')
			reject(input.meta?.note, 'meta', 'note')
			for (const [index, row] of (input.rows ?? []).entries()) {
				reject(row.note, 'rows', index, 'note')
				reject(row.qty, 'rows', index, 'qty')
			}
			return issues.length ? { issues } : { value: value as Contact }
		},
	},
}
const contactInitial = { name: '', email: '', when: null as string | null, tags: [] as string[], meta: { note: '' }, rows: [{ note: '', qty: 1 as number | undefined }] }
/** A page that reads the length of its text and list fields, as a character counter does. */
const contactPage = {
	renderWithState() {
		const form = useForm({ initial: contactInitial, action: '/api/contact', submit: async () => undefined })
		const { email, when, tags, meta, rows } = form.fields
		const lengths = [email.value.length, tags.value.length, meta.value.note.length, ...rows.value.map((row) => row.note.length)]
		return { html: `<p id="values">${JSON.stringify({ email: email.value, when: when.value, tags: tags.value, meta: meta.value, rows: rows.value, lengths })}</p>`, state: {} }
	},
}

const origin = 'http://local.test'
const received: unknown[] = []

const manifest: AppManifest = {
	version: 1,
	routes: [
		{ id: '/docs', file: '/app/pages/docs.meeko', layouts: [] },
		{ id: '/filters/[...path]', file: '/app/pages/filters.meeko', layouts: [] },
		{ id: '/other', file: '/app/pages/other.meeko', layouts: [] },
		{ id: '/nested', file: '/app/pages/nested.meeko', layouts: [] },
		{ id: '/outline', file: '/app/pages/outline.meeko', layouts: [] },
		{ id: '/campus', file: '/app/pages/campus.meeko', layouts: [] },
		{ id: '/project', file: '/app/pages/project.meeko', layouts: [] },
		{ id: '/contact', file: '/app/pages/contact.meeko', layouts: [] },
	],
	server: {
		api: [
			{ kind: 'api', file: '/server/api/feedback.post.ts', pathname: '/api/feedback', method: 'POST', clientKey: 'feedback' },
			{ kind: 'api', file: '/server/api/thanks.post.ts', pathname: '/api/thanks', method: 'POST', clientKey: 'thanks' },
			{ kind: 'api', file: '/server/api/plain.post.ts', pathname: '/api/plain', method: 'POST', clientKey: 'plain' },
			{ kind: 'api', file: '/server/api/upload.post.ts', pathname: '/api/upload', method: 'POST', clientKey: 'upload' },
			{ kind: 'api', file: '/server/api/login.post.ts', pathname: '/api/login', method: 'POST', clientKey: 'login' },
			{ kind: 'api', file: '/server/api/limited.post.ts', pathname: '/api/limited', method: 'POST', clientKey: 'limited' },
			{ kind: 'api', file: '/server/api/checked.post.ts', pathname: '/api/checked', method: 'POST', clientKey: 'checked' },
			{ kind: 'api', file: '/server/api/order.post.ts', pathname: '/api/order', method: 'POST', clientKey: 'order' },
			{ kind: 'api', file: '/server/api/nested.post.ts', pathname: '/api/nested', method: 'POST', clientKey: 'nested' },
			{ kind: 'api', file: '/server/api/outline.post.ts', pathname: '/api/outline', method: 'POST', clientKey: 'outline' },
			{ kind: 'api', file: '/server/api/campus.post.ts', pathname: '/api/campus', method: 'POST', clientKey: 'campus' },
			{ kind: 'api', file: '/server/api/project.post.ts', pathname: '/api/project', method: 'POST', clientKey: 'project' },
			{ kind: 'api', file: '/server/api/contact.post.ts', pathname: '/api/contact', method: 'POST', clientKey: 'contact' },
			{ kind: 'api', file: '/server/api/small.post.ts', pathname: '/api/small', method: 'POST', clientKey: 'small' },
			{ kind: 'api', file: '/server/api/zero.post.ts', pathname: '/api/zero', method: 'POST', clientKey: 'zero' },
			{ kind: 'api', file: '/server/api/fraction.post.ts', pathname: '/api/fraction', method: 'POST', clientKey: 'fraction' },
			{ kind: 'api', file: '/server/api/few.post.ts', pathname: '/api/few', method: 'POST', clientKey: 'few' },
			{ kind: 'api', file: '/server/api/no-fields.post.ts', pathname: '/api/no-fields', method: 'POST', clientKey: 'noFields' },
			{ kind: 'api', file: '/server/api/half-field.post.ts', pathname: '/api/half-field', method: 'POST', clientKey: 'halfField' },
		],
		rpc: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

/** The page of the form: what `useForm({ action })` shows in the server render. */
const docsPage = {
	renderWithState() {
		const form = useForm({
			schema: feedbackInput,
			initial: { page: '/docs', rating: undefined, helpful: undefined, comment: '', tags: undefined },
			action: '/api/feedback',
			submit: async () => undefined,
			errorMessage: (failure) => `fallo ${(failure as { code?: string }).code}`,
		})
		const values = { rating: form.fields.rating.value, comment: form.fields.comment.value, tags: form.fields.tags.value }
		return {
			html: `<p id="errors">${JSON.stringify(form.errors.value)}</p><p id="error">${form.error.value ?? ''}</p><p id="values">${JSON.stringify(values)}</p><p id="sent">${form.submitted.value}</p><p id="csrf">${form.csrfToken ?? ''}</p>`,
			state: {},
		}
	},
}

/** `address.street` is not in the schema: `initial` keeps it, and the values that come back are placed over it. A variable, because a literal would fail the excess property check. */
const nestedInitial = { customer: '', address: { city: '', street: 'Sol' }, items: [{ name: '', qty: 1 }] }
/** A form with nested fields: the values that come back are placed at their paths over `initial`. */
const nestedPage = {
	renderWithState() {
		const form = useForm({
			schema: orderInput as Schema<Partial<Order>, Order>,
			initial: nestedInitial,
			action: '/api/nested',
			submit: async () => undefined,
		})
		const items = useFieldArray(form, 'items')
		const values = { customer: form.fields.customer.value, address: form.fields.address.value, items: form.fields.items.value }
		return {
			html: `<p id="values">${JSON.stringify(values)}</p><p id="keys">${JSON.stringify(items.rows.value.map((row) => row.key))}</p><p id="errors">${JSON.stringify(form.errors.value)}</p>`,
			state: {},
		}
	},
}

/** A form whose deepest fields come from `row.array`: the page shows the names that the typed API gives them. */
const outlinePage = {
	renderWithState() {
		const form = useForm({
			schema: outlineInput as Schema<Partial<Outline>, Outline>,
			initial: { title: '', sections: [{ entries: [{ name: '' }] }] },
			action: '/api/outline',
			submit: async () => undefined,
		})
		const names = useFieldArray(form, 'sections').rows.value.flatMap((section) => section.array('entries').rows.value.map((entry) => entry.field('name').attrs.value.name))
		return {
			html: `<p id="values">${JSON.stringify(form.fields.sections.value)}</p><p id="names">${JSON.stringify(names)}</p><p id="errors">${JSON.stringify(form.errors.value)}</p>`,
			state: {},
		}
	},
}

/** The same for the rows of `useFieldArray` over a path of five segments. */
const campusPage = {
	renderWithState() {
		const form = useForm({
			schema: campusInput as Schema<Partial<Campus>, Campus>,
			initial: { org: { site: { building: { floor: { rooms: [{ name: '' }] } } } } },
			action: '/api/campus',
			submit: async () => undefined,
		})
		const names = useFieldArray(form, 'org.site.building.floor.rooms').rows.value.map((room) => room.field('name').attrs.value.name)
		return {
			html: `<p id="values">${JSON.stringify(form.fields.org.value)}</p><p id="names">${JSON.stringify(names)}</p><p id="errors">${JSON.stringify(form.errors.value)}</p>`,
			state: {},
		}
	},
}

/** Every box starts checked and every list with something, so what a native form leaves out shows. */
const projectInitial = {
	name: '',
	notify: true,
	qty: 5 as number | undefined,
	tags: ['x'],
	options: { news: true, label: 'Semanal' },
	rows: [{ title: '', done: true, qty: 1 as number | undefined }],
	meta: { agree: true, source: 'web' },
}
const projectValues = (form: Form<typeof projectInitial, unknown>) => Object.fromEntries(Object.entries(form.fields).map(([key, field]) => [key, (field as { value: unknown }).value]))
const projectPage = {
	renderWithState() {
		const form = useForm({ schema: projectInput as Schema<typeof projectInitial, typeof projectInitial>, initial: projectInitial, action: '/api/project', submit: async () => undefined })
		return { html: `<p id="values">${JSON.stringify(projectValues(form as never))}</p>`, state: {} }
	},
}

/** A native submission of the project form: its flash, what the server render shows and the hydrated form. */
async function submitProject(body: string, { schema = true } = {}) {
	const server = await app()
	const response = await server.fetch(post('/api/project', `${body}&return=%2Fproject`))
	assert.equal(response.status, 303)
	const page = await (await server.fetch(new Request(`${origin}/project`, { headers: { cookie: flashCookie(response) } }))).text()
	const flash = flashOf(flashCookie(response))
	await server.close()
	const sent: unknown[] = []
	return { flash, ssr: JSON.parse(/<p id="values">(.*?)<\/p>/.exec(page)![1]!) as Record<string, unknown>, form: hydrateProject(flash, sent, schema), sent }
}

function hydrateProject(flash: unknown, sent: unknown[], schema = true): Form<typeof projectInitial, unknown> {
	let form!: Form<typeof projectInitial, unknown>
	const options = { initial: projectInitial, action: '/api/project', submit: async (values: unknown) => void sent.push(values) } as const
	hydrateWithStateStore(new StateStore({ 'meeko:form:/api/project': flash }), () => {
		form = collectMounted([], () => (schema ? useForm({ ...options, schema: projectInput as Schema<typeof projectInitial, typeof projectInitial> }) : useForm(options))) as unknown as Form<typeof projectInitial, unknown>
		return () => {}
	})
	return form
}

const modules: Record<string, unknown> = {
	'/app/pages/contact.meeko': contactPage,
	'/server/api/contact.post.ts': {
		default: defineApiRoute({
			body: contactInput,
			status: 204,
			form: { echo: ['name', 'email', 'when', 'tags', 'meta', 'rows'] },
			handler: () => {
				throw new ApiError('TAKEN', 409)
			},
		}),
	},
	'/app/pages/project.meeko': projectPage,
	'/server/api/project.post.ts': {
		default: defineApiRoute({
			body: projectInput,
			status: 204,
			form: { echo: ['name', 'notify', 'qty', 'tags', 'options', 'rows', 'meta.agree'] },
			handler: ({ body }) => {
				if (body.name === 'Web') throw new ApiError('NAME_TAKEN', 409, { issues: [{ path: 'name', message: 'Ya existe.' }] })
			},
		}),
	},
	'/app/pages/campus.meeko': campusPage,
	'/server/api/campus.post.ts': {
		default: defineApiRoute({
			body: campusInput,
			status: 204,
			form: { echo: ['org'] },
			handler: ({ body }) => {
				received.push(body)
			},
		}),
	},
	'/app/pages/outline.meeko': outlinePage,
	'/server/api/outline.post.ts': {
		default: defineApiRoute({
			body: outlineInput,
			status: 204,
			form: { echo: ['title', 'sections'] },
			handler: ({ body }) => {
				received.push(body)
			},
		}),
	},
	'/app/pages/nested.meeko': nestedPage,
	'/server/api/nested.post.ts': {
		default: defineApiRoute({
			body: orderInput,
			status: 204,
			// `address.token` is a credential by its name: it is never echoed.
			form: { echo: ['customer', 'address.city', 'items', 'address.token'] },
			handler: () => {},
		}),
	},
	'/app/pages/docs.meeko': docsPage,
	'/app/pages/filters.meeko': docsPage,
	'/app/pages/other.meeko': { renderWithState: () => ({ html: '<p>other</p>', state: {} }) },
	'/server/api/feedback.post.ts': {
		default: defineApiRoute({
			body: feedbackInput,
			response: savedSchema,
			// `password` is listed only to show that a credential never travels back.
			form: { echo: ['rating', 'comment', 'tags', 'password'] },
			handler: ({ body }) => {
				if (body.comment === 'dup') throw new ApiError('DUPLICATE', 409, { issues: [{ path: 'comment', message: 'Ya lo enviaste.' }] })
				received.push(body)
				return { id: 'f1' }
			},
		}),
	},
	'/server/api/thanks.post.ts': {
		default: defineApiRoute({
			body: feedbackInput,
			response: savedSchema,
			form: { redirect: (saved, { request }) => new URL(request.url).searchParams.get('to') ?? `/gracias?id=${saved.id}` },
			handler: () => ({ id: 't1' }),
		}),
	},
	'/server/api/plain.post.ts': { default: defineApiRoute({ body: feedbackInput, response: savedSchema, handler: () => ({ id: 'p1' }) }) },
	'/server/api/upload.post.ts': {
		default: defineApiRoute({
			body: uploadInput,
			status: 204,
			form: { files: true, maxBytes: 4096 },
			handler: async ({ body }) => {
				received.push(await body.file.text())
			},
		}),
	},
	'/server/api/login.post.ts': {
		default: defineApiRoute({
			contentType: 'response',
			async handler({ context }) {
				const session = await context.session.create({ user: 'ada' })
				return Response.json({ csrf: session.csrfToken })
			},
		}),
	},
	'/server/api/limited.post.ts': {
		default: defineApiRoute({
			body: feedbackInput,
			status: 204,
			form: true,
			rateLimit: { limit: 1, window: '1m', key: () => 'one' },
			handler: () => {},
		}),
	},
	'/server/api/order.post.ts': {
		default: defineApiRoute({
			body: orderInput,
			status: 204,
			form: { echo: ['customer'] },
			handler: ({ body }) => {
				received.push(body)
			},
		}),
	},
	'/server/api/small.post.ts': { default: defineApiRoute({ body: orderInput, status: 204, form: { maxIndex: 1 }, handler: () => {} }) },
	'/server/api/zero.post.ts': { default: defineApiRoute({ body: orderInput, status: 204, form: { maxIndex: 0 }, handler: () => {} }) },
	'/server/api/fraction.post.ts': { default: defineApiRoute({ body: orderInput, status: 204, form: { maxIndex: 1.5 }, handler: () => {} }) },
	'/server/api/few.post.ts': { default: defineApiRoute({ body: orderInput, status: 204, form: { maxFields: 4, files: true }, handler: () => {} }) },
	'/server/api/no-fields.post.ts': { default: defineApiRoute({ body: orderInput, status: 204, form: { maxFields: 0 }, handler: () => {} }) },
	'/server/api/half-field.post.ts': { default: defineApiRoute({ body: orderInput, status: 204, form: { maxFields: 2.5 }, handler: () => {} }) },
	'/server/api/checked.post.ts': {
		default: defineApiRoute({
			body: asyncInput,
			status: 204,
			form: true,
			handler: () => {},
		}),
	},
}

async function app(): Promise<ServerApp> {
	const runtime = defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), onError: () => {} }))
	return createServerApp({ manifest, production: false, runtime, load: async (key) => modules[key] })
}

function post(path: string, body: BodyInit, headers: Record<string, string> = {}): Request {
	const init: RequestInit = { method: 'POST', body, headers: { origin, ...headers } }
	if (typeof body === 'string' && !('content-type' in headers)) (init.headers as Record<string, string>)['content-type'] = 'application/x-www-form-urlencoded'
	return new Request(`${origin}${path}`, init)
}

/** The content of a flash cookie. */
function flashOf(cookie: string): Record<string, unknown> {
	return JSON.parse(Buffer.from(cookie.slice(cookie.indexOf('=') + 1), 'base64url').toString('utf8')) as Record<string, unknown>
}

/** The flash cookie of a `303`, as the browser sends it back. */
function flashCookie(response: Response): string {
	const cookie = response.headers.getSetCookie().find((value) => value.startsWith('meeko-form='))
	assert.ok(cookie, 'the 303 sets the flash cookie')
	assert.match(cookie, /; Path=\/; Max-Age=60; HttpOnly; SameSite=Lax$/)
	return cookie.split(';')[0]!
}

test('a urlencoded form is validated with the body schema, converted where the text fails, and answers 303 to return', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=4&helpful=on&comment=42&tags%5B%5D=a&tags%5B%5D=b&return=%2Fdocs%3Ftab%3Done'))
	assert.equal(response.status, 303)
	assert.equal(response.headers.get('location'), '/docs?tab=one')
	assert.equal(response.headers.get('cache-control'), 'no-store')
	flashCookie(response)
	// "42" stays text (the schema wants text); rating and helpful are read as a number and a boolean.
	assert.deepEqual(received, [{ page: '/docs', rating: 4, helpful: true, comment: '42', tags: ['a', 'b'] }])
	await server.close()
})

test('a multipart form answers the same, and a declared redirect wins over return', async () => {
	received.length = 0
	const server = await app()
	const data = new FormData()
	data.set('page', '/docs')
	data.set('rating', '5')
	data.set('return', '/docs')
	const response = await server.fetch(post('/api/feedback', data))
	assert.equal(response.status, 303)
	assert.equal(response.headers.get('location'), '/docs')
	assert.deepEqual(received, [{ page: '/docs', rating: 5, helpful: false, comment: '', tags: [] }])
	const thanks = await server.fetch(post('/api/thanks', 'page=%2Fdocs&rating=3&return=%2Fdocs'))
	assert.equal(thanks.headers.get('location'), '/gracias?id=t1')
	// Files only reach a route that accepts them, within its size limit.
	const upload = new FormData()
	upload.set('file', new File(['hola'], 'a.txt', { type: 'text/plain' }))
	upload.set('return', '/docs')
	const uploaded = await server.fetch(post('/api/upload', upload))
	assert.equal(uploaded.status, 303)
	assert.deepEqual(received.at(-1), 'hola')
	const withFile = new FormData()
	withFile.set('page', '/docs')
	withFile.set('rating', '2')
	withFile.set('comment', new File(['x'], 'x.txt'))
	withFile.set('return', '/docs')
	const rejected = await server.fetch(post('/api/feedback', withFile))
	assert.equal(rejected.status, 303)
	const page = await server.fetch(new Request(`${origin}/docs`, { headers: { cookie: flashCookie(rejected) } }))
	assert.match(await page.text(), /<p id="error">fallo FILES_NOT_ALLOWED<\/p>/)
	const big = new FormData()
	big.set('file', new File(['x'.repeat(8192)], 'big.txt'))
	const tooLarge = await server.fetch(post('/api/upload', big, { referer: `${origin}/docs` }))
	assert.equal(tooLarge.headers.get('location'), '/docs', 'without return, the Referer of this site')
	assert.deepEqual(flashOf(flashCookie(tooLarge)), { v: 1, p: '/docs', action: '/api/upload', ok: false, code: 'BODY_TOO_LARGE', status: 413, requestId: flashOf(flashCookie(tooLarge)).requestId })
	await server.close()
})

test('a hostile return or redirect never leaves the site', async () => {
	const server = await app()
	for (const hostile of ['//evil.example/x', 'https://evil.example/x', '/\\evil.example', 'javascript:alert(1)', '/.//evil.example', 'evil']) {
		const response = await server.fetch(post('/api/feedback', `page=%2Fdocs&rating=1&return=${encodeURIComponent(hostile)}`))
		assert.equal(response.status, 303)
		assert.equal(response.headers.get('location'), '/', hostile)
		const redirected = await server.fetch(post(`/api/thanks?to=${encodeURIComponent(hostile)}`, 'page=%2Fdocs&rating=1'))
		assert.equal(redirected.headers.get('location'), '/', `redirect ${hostile}`)
	}
	const foreignReferer = await server.fetch(post('/api/feedback', 'rating=9', { referer: 'https://evil.example/form' }))
	assert.equal(foreignReferer.headers.get('location'), '/')
	const sameOriginAbsolute = await server.fetch(post('/api/feedback', `page=%2Fdocs&rating=1&return=${encodeURIComponent(`${origin}/docs#f`)}`))
	assert.equal(sameOriginAbsolute.headers.get('location'), '/docs#f')
	await server.close()
})

test('return arrives the same raw, encoded, multipart or absolute; a Windows path rewritten by the shell is not a path', async () => {
	const server = await app()
	const expect = async (response: Response, location: string, label: string) => {
		assert.equal(response.status, 303, label)
		assert.equal(response.headers.get('location'), location, label)
		assert.equal(flashOf(flashCookie(response)).p, new URL(location, origin).pathname, `${label} (flash)`)
	}
	// A `/` without encoding is what curl and many clients send; browsers send `%2F`.
	await expect(await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=1&return=/docs?tab=one')), '/docs?tab=one', 'urlencoded raw')
	await expect(await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=1&return=%2Fdocs%3Ftab%3Done')), '/docs?tab=one', 'urlencoded encoded')
	await expect(await server.fetch(post('/api/feedback', 'rating=9&return=/docs')), '/docs', 'urlencoded raw, failed')
	const multipart = new FormData()
	multipart.set('page', '/docs')
	multipart.set('rating', '1')
	multipart.set('return', '/docs')
	await expect(await server.fetch(post('/api/feedback', multipart)), '/docs', 'multipart')
	await expect(await server.fetch(post('/api/feedback', `page=%2Fdocs&rating=1&return=${origin}/docs`)), '/docs', 'absolute raw')
	// Git Bash rewrites `return=/docs` into this before curl sends it: a `c:` scheme, so `/`.
	for (const hostile of ['C:/Program Files/Git/docs', '//evil.example/x', '/\\evil.example', '/./docs/../..//evil.example', '/%2e%2e//evil.example', 'https:evil.example']) {
		await expect(await server.fetch(post('/api/feedback', `page=%2Fdocs&rating=1&return=${hostile}`)), '/', hostile)
	}
	await server.close()
})

test('a long return keeps the errors of the form, and only its own page shows them', async () => {
	const server = await app()
	const page = (path: string, cookie: string) => server.fetch(new Request(`${origin}${path}`, { headers: { cookie } })).then((response) => response.text())
	const long = 'a'.repeat(3000)
	for (const to of [`/docs?filter=${long}`, `/filters/${long}`, `/filters/${encodeURIComponent('ñ'.repeat(500))}`]) {
		const response = await server.fetch(post('/api/feedback', `page=%2Fdocs&rating=9&comment=hola&return=${encodeURIComponent(to)}`))
		assert.equal(response.headers.get('location'), to)
		const cookie = flashCookie(response)
		assert.ok(cookie.length < 4096, `the browser keeps the cookie: ${cookie.length}`)
		const html = await page(to, cookie)
		assert.match(html, /<p id="errors">\{"rating":"Elige de 1 a 5\."\}<\/p>/)
		assert.match(html, /"comment":"hola"/)
		assert.match(await page(`/filters/${long}b`, cookie), /<p id="errors">\{\}<\/p>/, 'another long page does not take it')
	}
	await server.close()
})

test('a validation error returns with its issues and values, the SSR page shows them once, and hydration keeps them', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=9&comment=hola&tags=a&tags=b&password=secret1&return=%2Fdocs'))
	assert.equal(response.status, 303)
	assert.equal(response.headers.get('location'), '/docs')
	assert.deepEqual(received, [], 'the handler never ran')
	const cookie = flashCookie(response)
	// Another page does not take it.
	const other = await server.fetch(new Request(`${origin}/other`, { headers: { cookie } }))
	assert.equal(
		other.headers.getSetCookie().some((value) => value.startsWith('meeko-form=')),
		false,
	)
	const page = await server.fetch(new Request(`${origin}/docs`, { headers: { cookie } }))
	assert.equal(page.status, 200)
	const html = await page.text()
	assert.match(html, /<p id="errors">\{"rating":"Elige de 1 a 5\."\}<\/p>/)
	// A field that still fails comes back as the user wrote it.
	assert.match(html, /<p id="values">\{"rating":"9","comment":"hola","tags":\["a","b"\]\}<\/p>/)
	assert.doesNotMatch(html, /secret1/, 'a password never travels back')
	// The payload carries the same state, so hydration paints the same form.
	assert.match(html, /"meeko:form:\/api\/feedback":\{"action":"\/api\/feedback","ok":false,"code":"INVALID_BODY","status":400/)
	assert.ok(page.headers.getSetCookie().includes('meeko-form=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'), 'the page deletes the cookie: single use')
	assert.equal(page.headers.get('cache-control'), 'no-store')
	const again = await (await server.fetch(new Request(`${origin}/docs`))).text()
	assert.match(again, /<p id="errors">\{\}<\/p>/)
	// An ApiError with issues comes back the same way; a success marks the form as submitted.
	const duplicate = await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=2&comment=dup&return=%2Fdocs'))
	const duplicatePage = await (await server.fetch(new Request(`${origin}/docs`, { headers: { cookie: flashCookie(duplicate) } }))).text()
	assert.match(duplicatePage, /<p id="errors">\{"comment":"Ya lo enviaste\."\}<\/p>/)
	const ok = await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=2&return=%2Fdocs'))
	const okPage = await (await server.fetch(new Request(`${origin}/docs`, { headers: { cookie: flashCookie(ok) } }))).text()
	assert.match(okPage, /<p id="sent">true<\/p>/)
	await server.close()
})

test('without form.echo no submitted value travels back: only the code and the issues', async () => {
	const server = await app()
	// /api/thanks declares form without echo; a card number or a PIN with a name no list knows stays out.
	const response = await server.fetch(post('/api/thanks', 'page=%2Fdocs&rating=9&cardNumber=4111111111111111&pin=1234&contrasena=clave1&return=%2Fdocs'))
	assert.equal(response.status, 303)
	const flash = flashOf(flashCookie(response))
	assert.equal(flash.code, 'INVALID_BODY')
	assert.deepEqual(flash.issues, [{ path: 'rating', message: 'Elige de 1 a 5.' }])
	assert.equal(flash.values, undefined)
	// The request id is a random UUID, which can contain 4111 or 1234 by chance.
	assert.match(String(flash.requestId), /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
	assert.doesNotMatch(JSON.stringify({ ...flash, requestId: undefined }), /4111|1234|clave1/)
	await server.close()
})

test('rateLimit is checked before the body of a form is read', async () => {
	const server = await app()
	let pulls = 0
	const streamed = (): Request =>
		new Request(`${origin}/api/limited`, {
			method: 'POST',
			duplex: 'half',
			headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
			body: new ReadableStream<Uint8Array>(
				{
					pull(controller) {
						pulls++
						controller.enqueue(new TextEncoder().encode('page=%2Fdocs&rating=2&return=%2Fdocs'))
						controller.close()
					},
				},
				{ highWaterMark: 0 },
			),
		} as RequestInit)
	const first = await server.fetch(streamed())
	assert.equal(first.status, 303)
	assert.equal(flashOf(flashCookie(first)).ok, true)
	const read = pulls
	const limited = await server.fetch(streamed())
	assert.equal(limited.status, 303)
	assert.equal(flashOf(flashCookie(limited)).code, 'RATE_LIMITED')
	assert.equal(pulls, read, "the limited submission's body was never read")
	await server.close()
})

test('an asynchronous body schema runs once: its fields get no second, converted attempt', async () => {
	asyncChecks.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/checked', 'rating=4&return=%2Fdocs'))
	assert.equal(response.status, 303)
	assert.equal(flashOf(flashCookie(response)).code, 'INVALID_BODY')
	assert.deepEqual(
		asyncChecks.map((value) => ({ ...(value as object) })),
		[{ rating: '4' }],
		'the schema saw the text once',
	)
	await server.close()
})

test('the values of a flash are a null-prototype object that has no reserved key: __proto__ is dropped, never a prototype', () => {
	const flash = parseFormFlash(JSON.parse('{"action":"/api/feedback","ok":false,"values":{"__proto__":["x"],"name":"Ada"}}'))
	assert.ok(flash?.values)
	assert.equal(Object.getPrototypeOf(flash.values), null)
	assert.equal(Object.hasOwn(flash.values, '__proto__'), false)
	assert.deepEqual(Object.keys(flash.values), ['name'])
})

test('the browser reads the flash from the page state once', async () => {
	const flash = { action: '/api/feedback', ok: false, code: 'INVALID_BODY', status: 400, issues: [{ path: 'rating', message: 'Elige de 1 a 5.' }], values: { rating: 9 } }
	const store = new StateStore({ 'meeko:form:/api/feedback': flash })
	const make = () => {
		let form!: Form<{ rating: unknown }, unknown>
		// As hydration runs it: the root lives on, with the effects of the form.
		hydrateWithStateStore(store, () => {
			form = collectMounted([], () => useForm({ initial: { rating: 0 as unknown }, action: '/api/feedback?from=docs', submit: async () => undefined }))
			return () => {}
		})
		return form
	}
	const hydrated = make()
	assert.deepEqual(hydrated.errors.value, { rating: 'Elige de 1 a 5.' })
	assert.equal(hydrated.fields.rating.value, 9)
	assert.equal((hydrated.failure.value as { status?: number } | null)?.status, 400)
	// A field with a server message loses it when it changes, as after a submission with JavaScript.
	hydrated.fields.rating.value = 3
	await new Promise((resolve) => setImmediate(resolve))
	assert.deepEqual(hydrated.errors.value, {})
	const later = make()
	assert.deepEqual(later.errors.value, {}, 'a later mount starts from initial')
	assert.equal(later.fields.rating.value, 0)
})

test('a foreign or missing Origin and a session without the CSRF token get 403; the _csrf field passes', async () => {
	const server = await app()
	const foreign = await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=2', { origin: 'https://evil.example' }))
	assert.equal(foreign.status, 403)
	assert.equal(((await foreign.json()) as { code: string }).code, 'INVALID_ORIGIN')
	const missing = await server.fetch(new Request(`${origin}/api/feedback`, { method: 'POST', body: 'page=%2Fdocs&rating=2', headers: { 'content-type': 'application/x-www-form-urlencoded' } }))
	assert.equal(missing.status, 403)
	const login = await server.fetch(new Request(`${origin}/api/login`, { method: 'POST', headers: { origin } }))
	const session = login.headers.get('set-cookie')!.split(';')[0]!
	const { csrf } = (await login.json()) as { csrf: string }
	const withoutToken = await server.fetch(post('/api/feedback', 'page=%2Fdocs&rating=2&return=%2Fdocs', { cookie: session }))
	assert.equal(withoutToken.status, 403)
	assert.equal(((await withoutToken.json()) as { code: string }).code, 'INVALID_CSRF')
	const withToken = await server.fetch(post('/api/feedback', `page=%2Fdocs&rating=2&return=%2Fdocs&_csrf=${csrf}`, { cookie: session }))
	assert.equal(withToken.status, 303)
	// The page gives the token to the form for its hidden _csrf field.
	const page = await (await server.fetch(new Request(`${origin}/docs`, { headers: { cookie: session } }))).text()
	assert.match(page, new RegExp(`<p id="csrf">${csrf}</p>`))
	await server.close()
})

test('JSON is unchanged, and a route without form still answers 415 to a form', async () => {
	const server = await app()
	const json = await server.fetch(post('/api/feedback', JSON.stringify({ page: '/docs', rating: 3 }), { 'content-type': 'application/json' }))
	assert.equal(json.status, 200)
	assert.deepEqual(await json.json(), { id: 'f1' })
	const invalid = await server.fetch(post('/api/feedback', JSON.stringify({ page: '/docs', rating: '3' }), { 'content-type': 'application/json' }))
	assert.equal(invalid.status, 400, 'JSON is never converted')
	const plain = await server.fetch(post('/api/plain', 'page=%2Fdocs&rating=3'))
	assert.equal(plain.status, 415)
	assert.equal(((await plain.json()) as { code: string }).code, 'UNSUPPORTED_MEDIA_TYPE')
	const multipart = new FormData()
	multipart.set('page', '/docs')
	assert.equal((await server.fetch(post('/api/plain', multipart))).status, 415)
	await server.close()
})

const validOrder = 'customer=Ada&address.city=Lima&items.0.name=Pan&items.0.qty=2&items.1.name=Vino&items.1.qty=1.5'

test('dotted names reach the handler as the nested object the schema expects, with the numbers of the second pass', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/order', `${validOrder}&return=%2Fdocs`))
	assert.equal(response.status, 303)
	assert.equal(response.headers.get('location'), '/docs')
	assert.equal(flashOf(flashCookie(response)).ok, true)
	assert.deepEqual(JSON.parse(JSON.stringify(received)), [
		{
			customer: 'Ada',
			address: { city: 'Lima' },
			items: [
				{ name: 'Pan', qty: 2 },
				{ name: 'Vino', qty: 1.5 },
			],
		},
	])
	const multipart = new FormData()
	for (const [name, value] of new URLSearchParams(validOrder)) multipart.append(name, value)
	received.length = 0
	assert.equal(flashOf(flashCookie(await server.fetch(post('/api/order', multipart)))).ok, true)
	assert.equal(received.length, 1)
	await server.close()
})

test('a nested field whose conversion still fails keeps the messages of its text, by path', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/order', 'customer=Ada&address.city=Lima&items.0.name=Pan&items.0.qty=muchas&items.1.name=Vino&items.1.qty=2&return=%2Fdocs'))
	const flash = flashOf(flashCookie(response))
	assert.equal(flash.code, 'INVALID_BODY')
	assert.deepEqual(flash.issues, [{ path: 'items.0.qty', message: 'Una cantidad.' }])
	assert.deepEqual(flash.values, { customer: 'Ada' }, 'echo is top-level only')
	assert.equal(received.length, 0)
	await server.close()
})

test('a structure that cannot be built answers 400 INVALID_FORM through the flash and a 303 back to return', async () => {
	received.length = 0
	const server = await app()
	const cases: Record<string, string> = {
		gap: 'customer=Ada&address.city=Lima&items.0.name=Pan&items.2.name=Vino',
		'index over the default': 'customer=Ada&items.1001.name=Pan',
		'too deep': 'customer=Ada&a.b.c.d.e.f.g.h=1',
		'object and array': 'customer=Ada&items.0.name=Pan&items.x=1',
		'field and container': 'customer=Ada&address=Lima&address.city=Lima',
		'container and field': 'customer=Ada&address.city=Lima&address=Lima',
		'list and container': 'customer=Ada&items[]=1&items.0.name=Pan',
	}
	for (const [label, body] of Object.entries(cases)) {
		// `return` comes last: the 303 still goes back to it.
		const response = await server.fetch(post('/api/order', `${body}&return=%2Fdocs%3Ffrom%3D${encodeURIComponent(label)}`))
		assert.equal(response.status, 303, label)
		assert.equal(response.headers.get('location'), `/docs?from=${encodeURIComponent(label)}`, label)
		const flash = flashOf(flashCookie(response))
		assert.equal(flash.code, 'INVALID_FORM', label)
		assert.equal(flash.status, 400, label)
	}
	assert.equal(received.length, 0)
	await server.close()
})

const outlineRows = (last: string): string => `title=Plan&sections.0.entries.0.name=a&sections.0.entries.1.name=b&sections.0.entries.2.name=${last}&return=%2Foutline`

test('a field of an array inside a row, five segments deep, reaches the handler of a native POST', async () => {
	received.length = 0
	const server = await app()
	const blank = await (await server.fetch(new Request(`${origin}/outline`))).text()
	assert.match(blank, /<p id="names">\["sections\.0\.entries\.0\.name"\]<\/p>/, 'the name that row.array gives the field')
	const response = await server.fetch(post('/api/outline', outlineRows('c')))
	assert.equal(response.status, 303)
	assert.equal(response.headers.get('location'), '/outline')
	assert.equal(flashOf(flashCookie(response)).ok, true)
	assert.deepEqual(JSON.parse(JSON.stringify(received)), [{ title: 'Plan', sections: [{ entries: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] }] }])
	await server.close()
})

test('a schema error in a field five segments deep comes back to its row with what was sent', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/outline', outlineRows('')))
	assert.equal(response.status, 303)
	const flash = flashOf(flashCookie(response))
	assert.equal(flash.code, 'INVALID_BODY')
	assert.deepEqual(flash.issues, [{ path: 'sections.0.entries.2.name', message: 'Falta el nombre.' }])
	const sections = [{ entries: [{ name: 'a' }, { name: 'b' }, { name: '' }] }]
	assert.deepEqual(flash.values, { title: 'Plan', sections })
	assert.equal(received.length, 0, 'the handler never ran')
	const html = await (await server.fetch(new Request(`${origin}/outline`, { headers: { cookie: flashCookie(response) } }))).text()
	assert.deepEqual(JSON.parse(/<p id="values">(.*?)<\/p>/.exec(html)![1]!), sections)
	assert.match(html, /<p id="names">\["sections\.0\.entries\.0\.name","sections\.0\.entries\.1\.name","sections\.0\.entries\.2\.name"\]<\/p>/)
	assert.match(html, /<p id="errors">\{"sections\.0\.entries\.2\.name":"Falta el nombre\."\}<\/p>/)
	await server.close()
})

const campusRooms = (second: string): string => `org.site.building.floor.rooms.0.name=Aula&org.site.building.floor.rooms.0.tags[]=norte&org.site.building.floor.rooms.0.tags[]=wifi&org.site.building.floor.rooms.1.name=${second}&return=%2Fcampus`
const campus = (second: string): Campus => ({ org: { site: { building: { floor: { rooms: [{ name: 'Aula', tags: ['norte', 'wifi'] }, { name: second }] } } } } })

test('a field of an array at the end of a path of five segments, seven segments deep, reaches the handler of a native POST', async () => {
	received.length = 0
	const server = await app()
	const blank = await (await server.fetch(new Request(`${origin}/campus`))).text()
	assert.match(blank, /<p id="names">\["org\.site\.building\.floor\.rooms\.0\.name"\]<\/p>/, 'the name that the row of useFieldArray gives the field')
	const response = await server.fetch(post('/api/campus', campusRooms('Taller')))
	assert.equal(response.status, 303)
	assert.equal(response.headers.get('location'), '/campus')
	assert.equal(flashOf(flashCookie(response)).ok, true)
	assert.deepEqual(JSON.parse(JSON.stringify(received)), [campus('Taller')])
	await server.close()
})

test('a schema error in a field seven segments deep comes back to its row with what was sent, a list at that depth too', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/campus', campusRooms('')))
	assert.equal(response.status, 303)
	const flash = flashOf(flashCookie(response))
	assert.equal(flash.code, 'INVALID_BODY')
	assert.deepEqual(flash.issues, [{ path: 'org.site.building.floor.rooms.1.name', message: 'Falta el nombre.' }])
	assert.deepEqual(flash.values, campus(''))
	assert.equal(received.length, 0, 'the handler never ran')
	const html = await (await server.fetch(new Request(`${origin}/campus`, { headers: { cookie: flashCookie(response) } }))).text()
	assert.deepEqual(JSON.parse(/<p id="values">(.*?)<\/p>/.exec(html)![1]!), campus('').org)
	assert.match(html, /<p id="names">\["org\.site\.building\.floor\.rooms\.0\.name","org\.site\.building\.floor\.rooms\.1\.name"\]<\/p>/)
	assert.match(html, /<p id="errors">\{"org\.site\.building\.floor\.rooms\.1\.name":"Falta el nombre\."\}<\/p>/)
	await server.close()
})

test('form.maxIndex lowers or raises the highest index; an invalid one is a server fault', async () => {
	const server = await app()
	const rows = (last: number): string => `customer=Ada&address.city=Lima&${Array.from({ length: last + 1 }, (_, index) => `items.${index}.name=n&items.${index}.qty=1`).join('&')}`
	assert.equal(flashOf(flashCookie(await server.fetch(post('/api/small', `${rows(1)}&return=%2Fdocs`)))).ok, true)
	assert.equal(flashOf(flashCookie(await server.fetch(post('/api/small', `${rows(2)}&return=%2Fdocs`)))).code, 'INVALID_FORM')
	assert.equal(flashOf(flashCookie(await server.fetch(post('/api/order', `${rows(1000)}&return=%2Fdocs`)))).ok, true, 'the default allows index 1000')
	for (const path of ['/api/zero', '/api/fraction']) {
		const response = await server.fetch(post(path, `${rows(0)}&return=%2Fdocs`))
		assert.equal(response.status, 303)
		const flash = flashOf(flashCookie(response))
		assert.equal(flash.code, 'INVALID_FORM_OPTIONS', path)
		assert.equal(flash.status, 500, path)
	}
	await server.close()
})

test('a submission with more fields than form.maxFields answers 400 INVALID_FORM and goes back to its page', async () => {
	const server = await app()
	const fits = 'customer=Ada&address.city=Lima&items.0.name=Pan&items.0.qty=1'
	const multipart = (extra: Record<string, string>): FormData => {
		const form = new FormData()
		for (const [name, value] of Object.entries({ customer: 'Ada', 'address.city': 'Lima', 'items.0.name': 'Pan', 'items.0.qty': '1', ...extra, return: '/docs' })) form.append(name, value)
		return form
	}
	// `_csrf` and `return` are not fields, and `return` is read although it comes after the limit.
	for (const body of [`_csrf=x&${fits}&return=%2Fdocs`, multipart({})]) {
		assert.equal(flashOf(flashCookie(await server.fetch(post('/api/few', body)))).ok, true)
	}
	for (const body of [`${fits}&note=x&return=%2Fdocs`, multipart({ note: 'x' })]) {
		const response = await server.fetch(post('/api/few', body))
		assert.equal(response.status, 303)
		assert.equal(response.headers.get('location'), '/docs')
		const flash = flashOf(flashCookie(response))
		assert.equal(flash.code, 'INVALID_FORM')
		assert.equal(flash.status, 400)
	}
	for (const path of ['/api/no-fields', '/api/half-field']) {
		const flash = flashOf(flashCookie(await server.fetch(post(path, `${fits}&return=%2Fdocs`))))
		assert.equal(flash.code, 'INVALID_FORM_OPTIONS', path)
		assert.equal(flash.status, 500, path)
	}
	await server.close()
})

test('a reserved segment at any depth is ignored and never reaches a prototype', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/order', `${validOrder}&__proto__.polluted=1&address.__proto__.polluted=1&items.0.constructor.prototype.polluted=1&constructor.prototype.polluted=1&return=%2Fdocs`))
	assert.equal(flashOf(flashCookie(response)).ok, true)
	assert.equal(({} as Record<string, unknown>).polluted, undefined)
	assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false)
	await server.close()
})

/** A copy with the usual prototypes, to compare with a literal. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const nestedBody = 'customer=Ada&address.city=Lima&address.token=zz&items.0.name=Pan&items.0.qty=muchas&items.1.name=Vino&items.1.qty=2&return=%2Fnested'

test('a nested echo travels as a nested object and the form shows it at its paths, in SSR and in hydration, with the same row keys', async () => {
	received.length = 0
	const server = await app()
	const response = await server.fetch(post('/api/nested', nestedBody))
	assert.equal(response.status, 303)
	const flash = flashOf(flashCookie(response))
	// `items.1.qty` was converted to a number by the second pass and comes back typed; the failing one keeps its text.
	assert.deepEqual(flash.values, {
		customer: 'Ada',
		address: { city: 'Lima' },
		items: [
			{ name: 'Pan', qty: 'muchas' },
			{ name: 'Vino', qty: 2 },
		],
	})
	const page = await server.fetch(new Request(`${origin}/nested`, { headers: { cookie: flashCookie(response) } }))
	const html = await page.text()
	const expected = {
		customer: 'Ada',
		address: { city: 'Lima', street: 'Sol' },
		items: [
			{ name: 'Pan', qty: 'muchas' },
			{ name: 'Vino', qty: 2 },
		],
	}
	const shown = /<p id="values">(.*?)<\/p>/.exec(html)
	assert.deepEqual(JSON.parse(shown![1]!), expected, 'initial.address.street survives the merge')
	assert.match(html, /<p id="keys">\["r0","r1"\]<\/p>/)
	assert.match(html, /<p id="errors">\{"items\.0\.qty":"Una cantidad\."\}<\/p>/)
	assert.doesNotMatch(html, /zz/, 'a credential-like name never travels back')
	// Hydration reads the same flash from the page state and paints the same.
	const store = new StateStore({ 'meeko:form:/api/nested': flash })
	let form!: Form<Order, unknown>
	let keys: string[] = []
	hydrateWithStateStore(store, () => {
		form = collectMounted([], () => {
			const created = useForm({ schema: orderInput as Schema<Partial<Order>, Order>, initial: nestedInitial, action: '/api/nested', submit: async () => undefined })
			keys = useFieldArray(created, 'items').rows.value.map((row) => row.key)
			return created
		}) as unknown as Form<Order, unknown>
		return () => {}
	})
	assert.deepEqual({ customer: form.fields.customer.value, address: form.fields.address.value, items: form.fields.items.value }, expected)
	assert.deepEqual(keys, ['r0', 'r1'], 'the keys of the restored rows are the same as in SSR')
	assert.deepEqual(nestedInitial, { customer: '', address: { city: '', street: 'Sol' }, items: [{ name: '', qty: 1 }] }, 'initial is untouched')
	await server.close()
})

test('the echoed rows of a path through an index fill only rows that initial has, and nothing is mutated', () => {
	const flash = parseFormFlash({ action: '/api/nested', ok: false, values: { items: { 0: { name: 'Pan' }, 5: { name: 'lejos' } }, address: { city: 'Lima' } } })
	const initial = {
		customer: '',
		address: { city: '', street: 'Sol' },
		items: [
			{ name: '', qty: 1 },
			{ name: 'x', qty: 2 },
		],
	}
	const frozen = structuredClone(initial)
	const store = new StateStore({ 'meeko:form:/api/nested': flash })
	let form!: Form<typeof initial, unknown>
	hydrateWithStateStore(store, () => {
		form = collectMounted([], () => useForm({ initial, action: '/api/nested', submit: async () => undefined })) as unknown as Form<typeof initial, unknown>
		return () => {}
	})
	assert.deepEqual(form.fields.items.value, [
		{ name: 'Pan', qty: 1 },
		{ name: 'x', qty: 2 },
	])
	assert.deepEqual(form.fields.address.value, { city: 'Lima', street: 'Sol' })
	assert.deepEqual(initial, frozen)
})

test('echoValues: paths with dots, whole arrays and top-level names', () => {
	const form = {
		customer: 'Ada',
		address: { city: 'Lima', zip: 15001 },
		items: [
			{ name: 'Pan', qty: 2 },
			{ name: 'Vino', qty: true },
		],
		tags: ['a', 'b'],
		nothing: 'x',
	}
	const before = structuredClone(form)
	assert.deepEqual(plain(echoValues(form, ['customer', 'tags'])), { customer: 'Ada', tags: ['a', 'b'] }, 'top-level names behave as before')
	assert.deepEqual(plain(echoValues(form, ['address.city', 'items'])), { address: { city: 'Lima' }, items: form.items })
	assert.deepEqual(plain(echoValues(form, ['address', 'address.city'])), { address: { city: 'Lima', zip: 15001 } })
	assert.deepEqual(plain(echoValues(form, ['items.1.name', 'items.0.name'])), { items: { 0: { name: 'Pan' }, 1: { name: 'Vino' } } }, 'a path through an index is an object keyed by index')
	assert.deepEqual(plain(echoValues(form, ['items', 'items.0.name'])), { items: form.items }, 'a whole array already covers its rows')
	assert.deepEqual(plain(echoValues(form, ['address.missing', 'items.7.name', 'customer.length', 'a..b', '', 'nothing.deeper'])), {})
	assert.equal(Object.getPrototypeOf(echoValues(form, ['address.city']).address), null)
	assert.deepEqual(form, before, 'the form is not mutated')
})

test('echoValues leaves out an entry with a credential name at any level, a file, or a value that is not text, number or boolean', () => {
	const file = new File(['x'], 'a.txt')
	const form = {
		password: 'p1',
		account: { token: 't1', name: 'Ada' },
		user: { secretQuestion: { answer: 'a' }, nick: 'ada' },
		rows: [{ cvv: '123', ok: 'y' }],
		files: { avatar: file },
		list: [file],
		holder: { deep: { deeper: { cvc: '999' } } },
		nan: { n: Number.NaN },
		date: { d: new Date(0) },
		nil: { n: null },
		ok: { fine: 'yes', n: 1.5, b: false },
	}
	// A credential name in the path itself, or inside the value, skips that entry only.
	assert.deepEqual(plain(echoValues(form, ['password', 'account.token', 'user.secretQuestion.answer', 'rows.0.cvv'])), {})
	assert.deepEqual(plain(echoValues(form, ['account', 'user', 'rows', 'holder'])), {}, 'a credential key inside the value skips it')
	assert.deepEqual(plain(echoValues(form, ['account.name', 'user.nick', 'rows.0.ok'])), { account: { name: 'Ada' }, user: { nick: 'ada' }, rows: { 0: { ok: 'y' } } })
	assert.deepEqual(plain(echoValues(form, ['files', 'files.avatar', 'list', 'nan', 'date', 'nil'])), {}, 'files and other values never come back')
	assert.deepEqual(plain(echoValues(form, ['ok'])), { ok: { fine: 'yes', n: 1.5, b: false } })
	assert.deepEqual(plain(echoValues(form, ['__proto__', 'constructor.name', 'account.__proto__'])), {})
})

test('echoValues keeps within the depth of the flash', () => {
	assert.equal(maxFlashDepth, maxFormDepth + 1, 'the deepest name of a form, and the elements of its list')
	const seven = { a: { b: { c: { d: { e: { f: { g: ['x'] } } } } } } }
	assert.deepEqual(plain(echoValues(seven, ['a.b.c.d.e.f.g'])), seven, 'a list at seven levels fits')
	assert.deepEqual(plain(echoValues(seven, ['a'])), seven, 'and so does the whole entry that holds it')
	assert.deepEqual(plain(echoValues({ a: { b: { c: { d: { e: { f: { g: [['x']] } } } } } } }, ['a.b.c.d.e.f.g'])), {}, 'a ninth level does not')
	assert.deepEqual(plain(echoValues({ a: { b: { c: { d: { e: { f: { g: { h: { i: 'x' } } } } } } } } }, ['a.b.c.d.e.f.g.h.i'])), {}, 'a path of nine segments')
})

test('when the cookie does not fit, echo entries go from the last to the first and then the issues', () => {
	const request = new Request(`${origin}/api/nested`, { method: 'POST' })
	const big = 'x'.repeat(1000)
	const issues = Array.from({ length: 6 }, (_, index) => ({ path: `f${index}`, message: `m${index}` }))
	const cookie = (flash: Parameters<typeof formFlashCookie>[1]): Record<string, unknown> => flashOf(formFlashCookie(request, flash, '/nested').split(';')[0]!)
	const base = { action: '/api/nested', ok: false, code: 'INVALID_BODY', status: 400 }
	// The last value goes first, down to the leaf of a nested one.
	const trimmed = cookie({ ...base, issues, values: { first: big, address: { city: big, zip: big } } })
	assert.deepEqual(Object.keys(trimmed.values as object), ['first', 'address'])
	assert.deepEqual(Object.keys((trimmed.values as { address: object }).address), ['city'], 'zip, the last, went first')
	assert.equal((trimmed.issues as unknown[]).length, 6, 'the issues are untouched while values can go')
	const fewer = cookie({ ...base, issues, values: { first: big, second: big, third: big, fourth: big } })
	assert.deepEqual(Object.keys(fewer.values as object), ['first', 'second'])
	// An emptied container goes with its last leaf.
	const emptied = cookie({ ...base, issues, values: { first: big, address: { zip: big }, third: big } })
	assert.deepEqual(Object.keys(emptied.values as object), ['first', 'address'])
	const gone = cookie({ ...base, issues, values: { first: 'x'.repeat(3700), address: { zip: 'y' } } })
	assert.equal(gone.values, undefined, 'a first value that alone does not fit goes too')
	assert.equal((gone.issues as unknown[]).length, 6)
	// Only when no value is left do the issues go, also from the last.
	const many = Array.from({ length: 12 }, (_, index) => ({ path: `f${index}`, message: 'm'.repeat(400) }))
	const last = cookie({ ...base, issues: many, values: { first: 'a' } })
	assert.equal(last.values, undefined)
	assert.ok((last.issues as unknown[]).length < 12 && (last.issues as { path: string }[])[0]!.path === 'f0')
	assert.equal(last.code, 'INVALID_BODY')
	// What fits is untouched.
	assert.deepEqual(cookie({ ...base, values: { a: { b: 'c' } } }).values, { a: { b: 'c' } })
})

test('parseFormFlash keeps nested values safely and drops anything else', () => {
	const parse = (values: unknown) => parseFormFlash({ action: '/api/feedback', ok: false, values })?.values
	const nested = parse({ customer: 'Ada', address: { city: 'Lima' }, items: [{ name: 'Pan', qty: 2 }], on: true })
	assert.deepEqual(plain(nested), { customer: 'Ada', address: { city: 'Lima' }, items: [{ name: 'Pan', qty: 2 }], on: true })
	assert.equal(Object.getPrototypeOf(nested), null)
	assert.equal(Object.getPrototypeOf((nested as { address: object }).address), null, 'a nested object has no prototype either')
	// Reserved keys, at any depth, are dropped; their siblings stay.
	const hostile = parse(JSON.parse('{"__proto__":["x"],"constructor":"c","prototype":"p","name":"Ada","a":{"__proto__":{"polluted":"1"},"constructor":{"prototype":{"polluted":"1"}},"ok":"y"},"rows":[{"__proto__":"z","k":"v"}]}'))
	assert.deepEqual(plain(hostile), { name: 'Ada', a: { ok: 'y' }, rows: [{ k: 'v' }] })
	assert.equal(({} as Record<string, unknown>).polluted, undefined)
	// Depth: eight levels are kept, a ninth drops the whole entry (never half of it).
	assert.deepEqual(plain(parse({ a: { b: { c: { d: 'x' } } } })), { a: { b: { c: { d: 'x' } } } })
	const deepest = { a: { b: { c: { d: { e: { f: { g: ['x'] } } } } } } }
	assert.deepEqual(plain(parse({ ...deepest, keep: 'k' })), { ...deepest, keep: 'k' }, 'a name of seven segments and its list')
	assert.deepEqual(plain(parse({ a: { b: { c: { d: { e: { f: { g: { h: { i: 'x' } } } } } } } }, keep: 'k' })), { keep: 'k' })
	assert.deepEqual(plain(parse({ a: { b: { c: { d: { e: { f: { g: [['x']] } } } } } }, keep: 'k' })), { keep: 'k' })
	// Anything that is not text, a finite number or a boolean, anywhere in the entry, drops it.
	const notScalar = { a: { n: null }, b: [1, null], c: { f: undefined }, d: { x: Number.POSITIVE_INFINITY }, e: [{ ok: 1 }, 'x', () => 1], date: new Date(0), nan: Number.NaN, fn: () => 1, sym: Symbol('s'), big: 1n, keep: 'k' }
	assert.deepEqual(plain(parse(notScalar)), { keep: 'k' })
	class Boxed {
		value = 'x'
	}
	assert.deepEqual(plain(parse({ boxed: new Boxed(), keep: 'k' })), { keep: 'k' }, 'an instance of a class is not a plain object')
	assert.equal(parse([1, 2]), undefined)
	assert.equal(parse('text'), undefined)
	assert.equal(parse(null), undefined)
	// A very long chain of nesting is rejected at its ninth level without recursing further.
	let chain: unknown = 'x'
	for (let level = 0; level < 5000; level++) chain = { c: chain }
	assert.deepEqual(plain(parse({ chain, keep: 'k' })), { keep: 'k' })
})

test('after a native failure echo returns each value as the server read it, and what was left unchecked or unchosen comes back empty', async (t) => {
	const untouched = { options: { news: false, label: 'Semanal' }, meta: { agree: false, source: 'web' } }
	const cases: [string, string, Record<string, unknown>][] = [
		['a checked box is true, not "on"', 'name=Web&notify=on&qty=3&tags[]=a&options.news=on&rows.0.title=a&rows.0.done=on&rows.0.qty=2&meta.agree=on', { name: 'Web', notify: true, qty: 3, tags: ['a'], options: { news: true, label: 'Semanal' }, rows: [{ title: 'a', done: true, qty: 2 }], meta: { agree: true, source: 'web' } }],
		[
			'unchecked boxes are false and a list with nothing chosen is empty, at any depth',
			'name=Web&qty=3&rows.0.title=a&rows.0.qty=2&rows.1.title=b',
			{
				...untouched,
				name: 'Web',
				notify: false,
				qty: 3,
				tags: [],
				rows: [
					{ title: 'a', done: false, qty: 2 },
					{ title: 'b', done: false },
				],
			},
		],
		['a text that is not a number stays as written', 'name=Web&qty=abc&rows.0.title=a&rows.0.qty=muchas', { ...untouched, name: 'Web', notify: false, qty: 'abc', tags: [], rows: [{ title: 'a', done: false, qty: 'muchas' }] }],
		['an emptied optional field is undefined and its row survives', 'name=Web&qty=&options.news=&rows.0.title=a&rows.0.qty=', { ...untouched, name: 'Web', notify: false, tags: [], rows: [{ title: 'a', done: false }] }],
	]
	for (const [label, body, expected] of cases)
		await t.test(label, async () => {
			const { ssr, form } = await submitProject(body)
			assert.deepEqual(plain(projectValues(form)), expected)
			assert.deepEqual(ssr, expected, 'the server render and the hydration paint the same')
			assert.deepEqual(plain(projectValues((await submitProject(body, { schema: false })).form)), expected, 'the same without a client schema')
		})
})

test('after a 409 the corrected form passes the schema of the browser, with the box checked or unchecked', async (t) => {
	for (const [label, body, notify] of [
		['checked', 'name=Web&notify=on', true],
		['unchecked, although it starts checked', 'name=Web', false],
	] as const)
		await t.test(label, async () => {
			const { form, sent } = await submitProject(body)
			form.fields.name.value = 'Otro'
			await form.submit()
			assert.deepEqual(plain(form.errors.value), {})
			assert.equal((sent[0] as { notify: unknown }).notify, notify)
		})
})

test('a failure before the schema, which converts nothing, still reads "on" as a checked box', () => {
	const form = hydrateProject({ action: '/api/project', ok: false, code: 'UNAUTHENTICATED', status: 401, values: { notify: 'on', name: 'on' }, echo: ['notify', 'name'] }, [])
	assert.equal(form.fields.notify.value, true)
	assert.equal(form.fields.name.value, 'on', 'a text field keeps its text')
})

test('a submitted value of another shape than initial does not break an entry listed inside it', () => {
	// The route lists `meta` and `meta.agree`, and `meta` arrived as a text: nothing can be written in it.
	const form = hydrateProject({ action: '/api/project', ok: false, values: { meta: 'x' }, echo: ['meta', 'meta.agree'] }, [])
	assert.equal(form.fields.meta.value, 'x')
})

test('a value dropped because the cookie does not fit is not taken for one that was never sent', () => {
	const request = new Request(`${origin}/api/project`, { method: 'POST' })
	const big = 'x'.repeat(2000)
	const flash = flashOf(formFlashCookie(request, { action: '/api/project', ok: false, values: { name: big, options: { label: big } }, echo: ['name', 'notify', 'options'], blank: ['qty'] }, '/project').split(';')[0]!)
	assert.deepEqual(flash.echo, ['name', 'notify'])
	assert.deepEqual(flash.blank, ['qty'])
})

test('a field sent empty comes back empty the way initial says, inside objects and rows too', async () => {
	const server = await app()
	const response = await server.fetch(post('/api/contact', 'name=Web&email=&when=&tags=&meta.note=&rows.0.note=&rows.0.qty=&rows.1.note=&rows.1.qty=&return=%2Fcontact'))
	const page = await server.fetch(new Request(`${origin}/contact`, { headers: { cookie: flashCookie(response) } }))
	assert.equal(page.status, 200)
	const shown = JSON.parse(/<p id="values">(.*?)<\/p>/.exec(await page.text())![1]!) as unknown
	assert.deepEqual(shown, { email: '', when: null, tags: [], meta: { note: '' }, rows: [{ note: '' }, { note: '' }], lengths: [0, 0, 0, 0, 0] })
	await server.close()
})

test('the flash names only the entries of echo that the form has to complete', () => {
	const echoed = echoForm({ text: 'a', flag: true, count: 3, box: 'on', list: ['x'], group: { a: 'b' }, emptied: undefined }, ['text', 'flag', 'count', 'box', 'list', 'group', 'emptied', 'missing', 'group.missing', 'group.a'])
	assert.deepEqual(echoed.echo, ['box', 'list', 'group', 'missing', 'group.missing'])
	assert.deepEqual(echoed.blank, ['emptied'])
})

test('the values that fit in the cookie are found at once, and they are the first ones', async (t) => {
	const small = (count: number, value: unknown = 'v') => Object.fromEntries(Array.from({ length: count }, (_, index) => [`k${index}`, value]))
	const paths = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix}.k${index}`)
	const huge = 'x'.repeat(5000)
	type Flash = { values?: Record<string, unknown>; echo?: string[]; blank?: string[]; issues?: { path: string; message: string }[] }
	/** The cookie of `flash`, and how many times it had to be encoded. */
	const fit = (flash: Flash) => {
		const stringify = JSON.stringify
		let encodings = 0
		JSON.stringify = ((...args: Parameters<typeof stringify>) => {
			if ((args[0] as { v?: unknown } | null)?.v === 1) encodings++
			return stringify(...args)
		}) as typeof stringify
		try {
			const cookie = formFlashCookie(new Request(`${origin}/api/project`, { method: 'POST' }), { action: '/api/project', ok: false, ...flash }, '/project').split(';')[0]!
			return { sent: flashOf(cookie) as Flash, length: cookie.length - cookie.indexOf('=') - 1, encodings }
		} finally {
			JSON.stringify = stringify
		}
	}
	const cases: [string, Flash, (sent: Flash, length: number) => void][] = [
		...['profile', 'name'].map((name): [string, Flash, (sent: Flash, length: number) => void] => [
			`many keys under the entry ${name}`,
			{ values: { [name]: small(3000) }, echo: [name, 'box'] },
			(sent, length) => {
				const kept = Object.keys(sent.values![name] as object)
				assert.deepEqual(kept, Object.keys(small(kept.length)), 'the first keys')
				assert.ok(length > 3580 && length <= 3600, `as many as fit: ${length}`)
				assert.deepEqual(sent.echo, ['box'], 'the entry that lost values no longer answers for what it lacks')
			},
		]),
		['a first value too big and many small ones', { values: { first: huge, profile: small(3000) }, echo: ['first', 'profile', 'box'] }, (sent) => assert.deepEqual([sent.values, sent.echo], [undefined, ['box']])],
		['many small values and a last one too big', { values: { profile: small(50), big: huge }, echo: ['profile', 'big'] }, (sent) => assert.deepEqual([plain(sent.values), sent.echo], [{ profile: small(50) }, ['profile']])],
		['many lists', { values: small(3000, ['a', 'b']) }, (sent, length) => assert.ok(length > 3560 && length <= 3600 && Object.keys(sent.values!)[0] === 'k0', `as many as fit: ${length}`)],
		['many paths sent empty under an entry', { values: { profile: {} }, echo: ['profile', 'box'], blank: paths(3000, 'profile') }, (sent) => assert.deepEqual([sent.values, sent.echo, sent.blank], [undefined, ['box'], undefined])],
		['many paths sent empty under no value', { values: { a: '1' }, echo: ['box'], blank: paths(3000, 'other') }, (sent) => assert.deepEqual([sent.values, sent.echo, sent.blank], [undefined, undefined, undefined])],
		['a first issue too big, with many others and values', { values: { a: '1' }, echo: ['a'], issues: [{ path: 'a', message: huge }, ...Array.from({ length: 19 }, () => ({ path: 'b', message: 'No.' }))] }, (sent) => assert.deepEqual([sent.values, sent.issues], [undefined, []])],
	]
	for (const [label, flash, check] of cases)
		await t.test(label, () => {
			const { sent, length, encodings } = fit(flash)
			check(sent, length)
			assert.ok(encodings <= 20, `${encodings} encodings`)
		})
})

test('a list is converted once, however many of its items the schema rejects', () => {
	const tags = ['a', 'b', 'c']
	let reads = 0
	tags.map = ((...args: Parameters<typeof Array.prototype.map>) => {
		reads++
		return Array.prototype.map.apply(tags, args)
	}) as typeof tags.map
	assert.equal(planFormConversion({ tags }, ['tags.0', 'tags.1', 'tags.2']), undefined)
	assert.equal(reads, 1)
})

test('a long text that is not a number is read at once', () => {
	const started = performance.now()
	assert.equal(planFormConversion({ qty: `${'1'.repeat(200_000)}x` }, ['qty']), undefined)
	assert.ok(performance.now() - started < 5000)
})

test('an urlencoded body with many names without = is read at once, and each one is an empty field', () => {
	assert.deepEqual([...urlencodedEntries('a&b=1=2&&+c%41&=x&d=')], [...new URLSearchParams('a&b=1=2&&+c%41&=x&d=')])
	const started = performance.now()
	assert.equal(urlencodedEntries('a&'.repeat(2_000_000)).size, 2_000_000)
	assert.ok(performance.now() - started < 10_000)
})
