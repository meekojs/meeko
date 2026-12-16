import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type { FormField } from '../src/framework.ts'
import type { ReadonlySignal, Signal } from '../src/index.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { provideBrowserWindow } from '../src/app/composables/useStorage.ts'
import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { ClientError, useField, useForm } from '../src/framework.ts'
import { createRoot, effect } from '../src/index.ts'

type Issue = { readonly message: string; readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] }
type Result<O> = { readonly value: O; readonly issues?: undefined } | { readonly issues: readonly Issue[] }

/** A Standard Schema v1 written by hand, with the same shape as a Valibot schema. */
function schema<I, O = I>(validate: (value: I) => Result<O> | Promise<Result<O>>) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'test',
			validate: (value: unknown) => validate(value as I),
			types: undefined as { readonly input: I; readonly output: O } | undefined,
		},
	}
}

type Order = {
	title: string
	address: { city: string; zip: string; geo: { lat: number; lng: number } }
	items: { name: string; qty: number; tags: string[] }[]
	note: { text: string } | undefined
	meta: { label: string } | null
	extras: { name: string }[] | undefined
}

const blank = (): Order => ({
	title: 'Pedido',
	address: { city: 'Lima', zip: '15001', geo: { lat: 1, lng: 2 } },
	items: [
		{ name: 'uno', qty: 1, tags: ['x'] },
		{ name: 'dos', qty: 2, tags: [] },
	],
	note: undefined,
	meta: null,
	extras: undefined,
})

const rules = (input: Order): Issue[] => {
	const issues: Issue[] = []
	if (!input.title) issues.push({ message: 'Escribe un título.', path: [{ key: 'title' }] })
	if (!input.address.city) issues.push({ message: 'Escribe una ciudad.', path: [{ key: 'address' }, { key: 'city' }] })
	if (!/^\d{5}$/.test(input.address.zip)) issues.push({ message: 'Código postal inválido.', path: [{ key: 'address' }, { key: 'zip' }] })
	input.items.forEach((item, index) => {
		if (!item.name) issues.push({ message: 'Escribe un nombre.', path: [{ key: 'items' }, { key: index }, { key: 'name' }] })
	})
	return issues
}

const order = schema<Order>((input) => {
	const issues = rules(input)
	return issues.length ? { issues } : { value: input }
})

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Runs `work` with `NODE_ENV` set to `mode` (unset for `undefined`). */
function inMode<T>(mode: string | undefined, work: () => T): T {
	const previous = process.env.NODE_ENV
	if (mode === undefined) delete process.env.NODE_ENV
	else process.env.NODE_ENV = mode
	try {
		return work()
	} finally {
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
}

const makeForm = (options: { validateOn?: 'submit' | 'blur' | 'change'; initial?: Order } = {}) => useForm({ schema: order, initial: options.initial ?? blank(), submit: () => 'ok', ...(options.validateOn ? { validateOn: options.validateOn } : {}) })

test('a nested path gives one field object per path, with a lens for its value and the top-level signal for a top-level key', () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	assert.equal(city, form.field('address.city'))
	assert.equal(useField(form, 'address.city'), city)
	assert.notEqual(useField(form, 'address.zip'), city)
	// A top-level key keeps its own signal, and an object path its own lens.
	assert.equal(useField(form, 'address').value, form.fields.address)
	assert.equal(useField(form, 'title').value, form.fields.title)
	assert.notEqual(useField(form, 'address').value, city.value)

	assert.equal(city.value.value, 'Lima')
	assert.equal(useField(form, 'address.geo.lat').value.value, 1)
	assert.equal(useField(form, 'items.1.name').value.value, 'dos')
	assert.deepEqual(useField(form, 'items.0.tags').value.value, ['x'])
	assert.equal(useField(form, 'note.text').value.value, undefined, 'below a missing parent, undefined')
	assert.equal(useField(form, 'meta.label').value.value, undefined, 'below null, undefined')
	assert.equal(useField(form, 'items.5.name').value.value, undefined, 'beyond the array, undefined')

	// The field of a path that the form does not have fails like a top-level one.
	assert.throws(() => useField(form, 'nope.x' as never), TypeError)
	assert.throws(() => useField(form, 'address.__proto__' as never), TypeError)
	assert.throws(() => useField(form, 'address.' as never), TypeError)
})

test('the lens notifies only when its own value changes', () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const reads: string[] = []
	const stop = createRoot((release) => {
		effect(() => {
			reads.push(`city:${city.value.value}`)
		})
		effect(() => {
			reads.push(`zip:${zip.value.value}`)
		})
		return release
	})
	assert.deepEqual(reads.splice(0), ['city:Lima', 'zip:15001'])
	zip.value.value = '15002'
	assert.deepEqual(reads.splice(0), ['zip:15002'], 'a sibling write does not run the city readers')
	// A whole-object write with the same city: only the zip changed.
	form.fields.address.value = { ...form.fields.address.value, zip: '15003' }
	assert.deepEqual(reads.splice(0), ['zip:15003'])
	city.value.value = 'Cusco'
	assert.deepEqual(reads.splice(0), ['city:Cusco'])
	assert.equal(form.fields.address.value.city, 'Cusco', 'the lens wrote the top-level signal')
	// Writing the value it already has does not touch the top-level signal.
	const before = form.fields.address.value
	city.value.value = 'Cusco'
	assert.equal(form.fields.address.value, before)
	stop()
})

test('writing through the lens copies only the levels of the path and shares the rest', () => {
	const form = makeForm()
	const before = { address: form.fields.address.value, items: form.fields.items.value, title: form.fields.title.value }
	const geo = before.address.geo

	useField(form, 'address.city').value.value = 'Cusco'
	const address = form.fields.address.value
	assert.notEqual(address, before.address)
	assert.equal(address.city, 'Cusco')
	assert.equal(address.geo, geo, 'the branch the path does not cross keeps its identity')
	assert.equal(before.address.city, 'Lima', 'the old object is not mutated')
	assert.equal(form.fields.items.value, before.items, 'another top-level key is not written')

	useField(form, 'address.geo.lat').value.value = 9
	assert.notEqual(form.fields.address.value.geo, geo)
	assert.deepEqual(form.fields.address.value.geo, { lat: 9, lng: 2 })
	assert.equal(form.fields.address.value.zip, '15001')

	const items = form.fields.items.value
	useField(form, 'items.1.name').value.value = 'tres'
	const next = form.fields.items.value
	assert.notEqual(next, items)
	assert.ok(Array.isArray(next))
	assert.equal(next[0], items[0], 'the rows that the path does not cross are shared')
	assert.notEqual(next[1], items[1])
	assert.equal(next[1]!.tags, items[1]!.tags)
	assert.deepEqual(next[1], { name: 'tres', qty: 2, tags: [] })
	assert.equal(items[1]!.name, 'dos')

	// An array inside an array row, by index.
	useField(form, 'items.0.tags.0').value.value = 'y'
	assert.deepEqual(form.fields.items.value[0]!.tags, ['y'])
	assert.equal(form.fields.items.value[1], next[1])
	assert.equal(form.fields.title.value, before.title)
})

test('writing below a missing parent creates plain objects for property names', () => {
	const form = makeForm()
	useField(form, 'note.text').value.value = 'hola'
	assert.deepEqual(form.fields.note.value, { text: 'hola' })
	useField(form, 'meta.label').value.value = 'x'
	assert.deepEqual(form.fields.meta.value, { label: 'x' })
	// Both top-level objects are plain.
	assert.equal(Object.getPrototypeOf(form.fields.note.value), Object.prototype)
})

test('an index beyond the array, or without an array, throws a RangeError in development and writes nothing', () => {
	const cases: Array<[path: string, message: RegExp]> = [
		['items.5.name', /index 5 is out of range \(the array has 2 items/],
		['items.2.name', /index 2 is out of range/],
		['extras.0.name', /index 0 is out of range \(there is no array/],
	]
	for (const [path, message] of cases) {
		const form = makeForm()
		const before = { items: form.fields.items.value, extras: form.fields.extras.value }
		const lens = (form.field as (path: string) => FormField<string>)(path)
		assert.throws(
			() =>
				inMode('development', () => {
					lens.value.value = 'x'
				}),
			(error) => error instanceof RangeError && message.test(error.message) && error.message.includes(`"${path}"`),
			path,
		)
		assert.equal(form.fields.items.value, before.items, `${path}: nothing is written`)
		assert.equal(form.fields.extras.value, before.extras)
		// Outside development (production, or no mode at all) the write is refused without an error.
		for (const mode of ['production', undefined]) {
			inMode(mode, () => {
				lens.value.value = 'x'
			})
			assert.equal(form.fields.items.value, before.items, `${path}: refused in ${String(mode)}`)
			assert.equal(form.fields.extras.value, before.extras)
		}
	}
	// A value that is not a plain object or an array cannot hold a path either.
	const dated = useForm({ initial: { when: new Date(0) }, submit: () => 'ok' })
	const lens = (dated.field as (path: string) => FormField<number>)('when.x')
	assert.throws(
		() =>
			inMode('development', () => {
				lens.value.value = 1
			}),
		RangeError,
	)
	assert.equal(dated.fields.when.value.getTime(), 0)
	// Reading never throws.
	assert.equal(useField(makeForm(), 'items.9.name').value.value, undefined)
})

test('model on a nested lens renders the SSR value, hydrates, and typing updates the top-level signal', { timeout: 60_000 }, async () => {
	const { page, cleanup } = await loadPage()
	try {
		const { createFrameworkHandler, mountClientApp } = await runtime()
		const server = createFrameworkHandler({ routes, loadPage: async () => page })
		const response = await server(new Request('https://example.test/', { headers: { accept: 'text/html' } }))
		const html = await response.text()
		const visible = html.replace(/<!--[\s\S]*?-->/g, '')
		assert.match(visible, /<input[^>]* value="Lima"[^>]* name="address\.city"/)
		assert.match(visible, /<input[^>]* value="15001"/)
		const serverIds = [...visible.matchAll(/<p class="ids">([^<]*)<\/p>/g)].map((match) => match[1])
		assert.equal(serverIds.length, 1)
		assert.match(serverIds[0]!, /-address_1acity .*-items_1a1_1aname /)

		const browser = new HappyWindow({ url: 'https://example.test/' })
		browser.document.write(html)
		const root = browser.document.getElementById('app')!
		const reported: unknown[] = []
		const app = await mountClientApp({
			routes,
			root: root as unknown as Element,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async () => page,
			browser: browser as unknown as Window,
			onError: (error) => {
				reported.push(error)
			},
		})
		const query = (selector: string) => root.querySelector(selector)!
		const text = (selector: string): string | null => query(selector).textContent
		const type = (selector: string, value: string): void => {
			const input = query(selector) as unknown as HTMLInputElement
			input.value = value
			input.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event)
		}
		assert.equal((query('.city') as unknown as HTMLInputElement).value, 'Lima')
		assert.equal(text('.ids'), serverIds[0], 'hydration keeps the IDs of SSR')
		assert.equal(query('.city').id, serverIds[0]!.split(' ')[0])
		assert.equal(query('.city').getAttribute('name'), 'address.city')
		assert.equal(text('.root'), 'Lima|15001')

		type('.city', 'Cusco')
		assert.equal(text('.root'), 'Cusco|15001', 'typing writes the city of the top-level object')
		assert.equal(text('.dirty'), 'dirty:true')
		type('.zip', 'abc')
		assert.equal(text('.root'), 'Cusco|abc')
		assert.equal((query('.city') as unknown as HTMLInputElement).value, 'Cusco', 'writing the zip does not rewrite the city control')

		// A write to the top-level signal reaches the nested control.
		query('.write').dispatchEvent(new browser.Event('click', { bubbles: true }))
		await flush()
		assert.equal((query('.city') as unknown as HTMLInputElement).value, 'Trujillo')
		assert.equal(text('.root'), 'Trujillo|abc')
		query('.reset').dispatchEvent(new browser.Event('click', { bubbles: true }))
		await flush()
		assert.equal((query('.city') as unknown as HTMLInputElement).value, 'Lima')
		assert.equal(text('.root'), 'Lima|abc', 'the field reset restores only its own path')
		assert.deepEqual(reported, [])
		app.dispose()
		browser.happyDOM.abort()
	} finally {
		await cleanup()
	}
})

test('attrs carry the dotted path as name and the id encodes the dots, apart from every other field', () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const address = useField(form, 'address')
	const first = useField(form, 'items.0.name')
	assert.equal(city.name, 'address.city')
	assert.equal(city.attrs.value.name, 'address.city')
	assert.equal(city.attrs.value.id, city.id)
	assert.match(city.id, /-address_1acity$/)
	assert.match(first.id, /-items_1a0_1aname$/)
	assert.equal(city.errorId, `${city.id}-error`)
	assert.equal(city.hintId, `${city.id}-hint`)
	const ids = [city.id, zip.id, address.id, first.id, useField(form, 'items.1.name').id, useField(form, 'title').id]
	assert.equal(new Set(ids).size, ids.length)
	for (const id of ids) assert.equal(id.includes('__'), false, '`__` is reserved for options')
	// A flat field named with a hyphen does not collide with the nested path.
	const flat = useForm({ initial: { 'address-city': '', address: { city: '' } }, submit: () => 'ok' })
	assert.notEqual(useField(flat, 'address-city').id, useField(flat, 'address.city').id)
	const option = city.optionAttrs('Lima')
	assert.equal(option.name, 'address.city')
	assert.equal(option.id.startsWith(`${city.id}__`), true)

	// Two forms never share IDs: each takes its own prefix.
	assert.notEqual(makeForm().field('address.city').id, city.id)
})

test('a message of a sibling path survives the edit of another path of the same top-level object', async () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	form.setErrors({ 'address.zip': 'Ese código no existe.', 'items.0.name': 'Repetido.' })
	assert.deepEqual(zip.errors.value, ['Ese código no existe.'])
	assert.equal(useField(form, 'address').error.value, 'Ese código no existe.', 'the parent shows the message of its child')

	city.value.value = 'Cusco'
	assert.deepEqual(form.errors.value, { 'address.zip': 'Ese código no existe.', 'items.0.name': 'Repetido.' }, 'the zip message survives the city edit')
	useField(form, 'address.geo.lat').value.value = 5
	assert.deepEqual(zip.errors.value, ['Ese código no existe.'])
	useField(form, 'items.1.name').value.value = 'otro'
	assert.deepEqual(useField(form, 'items.0.name').errors.value, ['Repetido.'], 'a sibling row does not clear it either')

	zip.value.value = '15002'
	assert.deepEqual(form.errors.value, { 'items.0.name': 'Repetido.' }, 'editing the zip itself clears it')
	useField(form, 'items.0.name').value.value = 'cambiado'
	assert.deepEqual(form.errors.value, {})
})

test('a whole-object write clears only the paths whose value changed', async () => {
	const form = makeForm()
	form.setErrors({ address: 'Dirección dudosa.', 'address.zip': 'Ese código no existe.', 'address.geo.lat': 'Fuera de rango.', 'address.city': 'Ciudad cerrada.', 'items.0.name': 'Repetido.' })
	// Same content for everything except the zip.
	form.fields.address.value = { ...form.fields.address.value, zip: '99999' }
	assert.deepEqual(form.errors.value, { 'address.geo.lat': 'Fuera de rango.', 'address.city': 'Ciudad cerrada.', 'items.0.name': 'Repetido.' }, 'the object and the zip changed; the city and the geo did not')
	// A new object with the same content as the old one changes no nested path (the top-level key itself does).
	form.fields.address.value = structuredClone(form.fields.address.value)
	assert.deepEqual(form.errors.value, { 'address.geo.lat': 'Fuera de rango.', 'address.city': 'Ciudad cerrada.', 'items.0.name': 'Repetido.' })
	form.fields.address.value = { city: 'Cusco', zip: '99999', geo: { lat: 7, lng: 2 } }
	assert.deepEqual(form.errors.value, { 'items.0.name': 'Repetido.' })
	// A top-level key still clears its own message when it is written, as before.
	form.setErrors({ title: 'Ya existe.', items: 'Faltan filas.', 'items.1.name': 'Raro.' })
	form.fields.items.value = form.fields.items.value.map((item) => ({ ...item }))
	assert.deepEqual(form.errors.value, { title: 'Ya existe.', 'items.1.name': 'Raro.' }, 'the message of the top-level array goes with its signal; the row, equal by content, keeps its own')
})

test('the schema messages follow the same paths: only what changed, or what already shows an error, is refreshed', async () => {
	const form = makeForm({ initial: { ...blank(), title: '', address: { city: '', zip: 'abc', geo: { lat: 1, lng: 2 } } } })
	assert.equal(await form.submit(), undefined)
	assert.deepEqual(form.errors.value, { title: 'Escribe un título.', 'address.city': 'Escribe una ciudad.', 'address.zip': 'Código postal inválido.' })
	useField(form, 'address.city').value.value = 'Lima'
	assert.deepEqual(form.errors.value, { title: 'Escribe un título.', 'address.zip': 'Código postal inválido.' }, 'the city message goes, the zip one is refreshed and stays')
	useField(form, 'address.zip').value.value = '1500'
	assert.deepEqual(form.errors.value.title, 'Escribe un título.')
	assert.equal(form.errors.value['address.zip'], 'Código postal inválido.')
	useField(form, 'address.zip').value.value = '15001'
	assert.deepEqual(form.errors.value, { title: 'Escribe un título.' })
	// A path without a message gets none before the next submission.
	useField(form, 'items.0.name').value.value = ''
	assert.deepEqual(form.errors.value, { title: 'Escribe un título.' })
	assert.equal(await form.submit(), undefined)
	assert.equal((form.errors.value as Record<string, string>)['items.0.name'], 'Escribe un nombre.')
	useField(form, 'items.0.name').value.value = 'listo'
	assert.deepEqual(Object.keys(form.errors.value), ['title'])
})

test('touched follows the path and reflects in its parents; a submission touches every path, and reset clears them', async () => {
	const form = makeForm()
	const address = useField(form, 'address')
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const lat = useField(form, 'address.geo.lat')
	assert.deepEqual([form.touched.value, address.touched.value, city.touched.value], [false, false, false])
	city.blur()
	assert.deepEqual([form.touched.value, address.touched.value, city.touched.value, zip.touched.value, useField(form, 'title').touched.value], [true, true, true, false, false])
	lat.blur()
	assert.deepEqual([lat.touched.value, useField(form, 'address.geo').touched.value, useField(form, 'address.geo.lng').touched.value], [true, true, false])
	// reset() of a path forgets that path and the ones under it, not its siblings.
	lat.reset()
	assert.deepEqual([lat.touched.value, useField(form, 'address.geo').touched.value, city.touched.value, address.touched.value], [false, false, true, true])
	address.reset()
	assert.deepEqual([city.touched.value, address.touched.value, form.touched.value], [false, false, false])

	await form.submit()
	const row = useField(form, 'items.1.name')
	assert.deepEqual([city.touched.value, zip.touched.value, lat.touched.value, row.touched.value, useField(form, 'items.0.tags.0').touched.value, useField(form, 'items.1').touched.value], [true, true, true, true, true, true])
	form.reset()
	assert.deepEqual([city.touched.value, row.touched.value, form.touched.value], [false, false, false])
	// validate() of a path touches it, and only it.
	await zip.validate()
	assert.deepEqual([zip.touched.value, city.touched.value], [true, false])
})

test('dirty compares the value at the path with its reference, and commit and load move the reference', () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const address = useField(form, 'address')
	assert.deepEqual([city.dirty.value, zip.dirty.value, address.dirty.value, form.dirty.value], [false, false, false, false])
	city.value.value = 'Cusco'
	assert.deepEqual([city.dirty.value, zip.dirty.value, address.dirty.value, useField(form, 'title').dirty.value, form.dirty.value], [true, false, true, false, true])
	city.value.value = 'Lima'
	assert.deepEqual([city.dirty.value, address.dirty.value, form.dirty.value], [false, false, false], 'back to the reference by content')
	useField(form, 'items.1.name').value.value = 'x'
	assert.equal(useField(form, 'items.1.name').dirty.value, true)
	assert.equal(useField(form, 'items.0.name').dirty.value, false)
	form.commit()
	assert.deepEqual([useField(form, 'items.1.name').dirty.value, form.dirty.value], [false, false])
	form.load({ address: { city: 'Piura', zip: '20001', geo: { lat: 0, lng: 0 } } })
	assert.deepEqual([city.dirty.value, city.value.value], [false, 'Piura'])
	city.value.value = 'Lima'
	assert.equal(city.dirty.value, true)
	form.reset()
	assert.equal(city.value.value, 'Lima', 'reset returns to the declared initial values')
})

test('reset() of a path restores it from the reference through the lens and clears only its messages and touched state', () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	city.value.value = 'Cusco'
	zip.value.value = '99999'
	form.setErrors({ 'address.city': 'Mal.', 'address.zip': 'Peor.', title: 'Otro.' })
	city.blur()
	zip.blur()
	const geo = form.fields.address.value.geo
	city.reset()
	assert.equal(city.value.value, 'Lima')
	assert.equal(zip.value.value, '99999', 'the sibling keeps its edit')
	assert.equal(form.fields.address.value.geo, geo)
	assert.deepEqual(form.errors.value, { 'address.zip': 'Peor.', title: 'Otro.' })
	assert.deepEqual([city.touched.value, zip.touched.value], [false, true])
	assert.equal(city.dirty.value, false)

	// An object path restores everything under it, and its messages.
	form.setErrors({ 'address.city': 'Mal.', 'address.geo.lat': 'No.', title: 'Otro.' })
	useField(form, 'address').reset()
	assert.deepEqual(form.fields.address.value, { city: 'Lima', zip: '15001', geo: { lat: 1, lng: 2 } })
	assert.deepEqual(form.errors.value, { title: 'Otro.' })
	assert.equal(zip.touched.value, false)

	// The reference is a copy: a restored object is not the reference itself.
	useField(form, 'items.0').value.value = { name: 'zzz', qty: 5, tags: [] }
	useField(form, 'items.0').reset()
	useField(form, 'items.0.name').value.value = 'cambiado'
	useField(form, 'items.0').reset()
	assert.equal(useField(form, 'items.0.name').value.value, 'uno')
})

test('setError and validate() work per nested path, and setError behaves as a server message of that path', async () => {
	const form = makeForm()
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	city.setError('Ciudad cerrada.')
	assert.deepEqual(form.errors.value, { 'address.city': 'Ciudad cerrada.' })
	assert.deepEqual([city.error.value, city.invalid.value, city.describedBy.value, zip.invalid.value], ['Ciudad cerrada.', true, city.errorId, false])
	assert.deepEqual(city.attrs.value, { id: city.id, name: 'address.city', 'aria-invalid': 'true', 'aria-describedby': city.errorId })
	assert.equal(await city.validate(), false, 'a message set by hand keeps the field invalid')
	assert.deepEqual(form.errors.value, { 'address.city': 'Ciudad cerrada.' }, 'validate() does not clear it')
	zip.setError('Otro.')
	city.setError(undefined)
	assert.deepEqual(form.errors.value, { 'address.zip': 'Otro.' })
	city.value.value = 'Cusco'
	assert.deepEqual(form.errors.value, { 'address.zip': 'Otro.' }, 'editing the city does not remove the message of the zip')
	zip.value.value = '15009'
	assert.deepEqual(form.errors.value, {})

	// validate() runs the schema on the whole form but applies the messages of its own path.
	form.fields.address.value = { city: '', zip: 'x', geo: { lat: 1, lng: 2 } }
	assert.equal(await city.validate(), false)
	assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.' }, 'the zip message is not applied')
	assert.equal(await useField(form, 'address.geo.lat').validate(), true)
	assert.equal(await useField(form, 'address').validate(), false)
	assert.deepEqual(Object.keys(form.errors.value).sort(), ['address.city', 'address.zip'])
	assert.equal(await form.validate(), false)
	city.value.value = 'Lima'
	zip.value.value = '15001'
	assert.equal(await form.validate(), true)
})

test("validateOn 'blur': leaving a nested path shows only its messages", async () => {
	const form = makeForm({ validateOn: 'blur', initial: { ...blank(), address: { city: '', zip: 'x', geo: { lat: 1, lng: 2 } } } })
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	city.blur()
	assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.' }, 'the zip is invalid too, but it was not left')
	zip.blur()
	assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.', 'address.zip': 'Código postal inválido.' })
	// Eager once it shows a message, and only for the path that changed.
	city.value.value = 'Lima'
	assert.deepEqual(form.errors.value, { 'address.zip': 'Código postal inválido.' })
	zip.value.value = '1'
	assert.equal(form.errors.value['address.zip'], 'Código postal inválido.')
	zip.value.value = '12345'
	assert.deepEqual(form.errors.value, {})
	// Leaving a row of an array works the same.
	const name = useField(form, 'items.1.name')
	name.value.value = ''
	assert.deepEqual(form.errors.value, {})
	name.blur()
	assert.deepEqual(form.errors.value, { 'items.1.name': 'Escribe un nombre.' })
	assert.deepEqual(useField(form, 'items.0.name').errors.value, [])
})

test("validateOn 'change': a touched nested path validates on each change, and untouched siblings show nothing", async () => {
	const form = makeForm({ validateOn: 'change' })
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	zip.value.value = 'x'
	city.value.value = ''
	assert.deepEqual(form.errors.value, {}, 'untouched paths show nothing while the first value is typed')
	city.blur()
	assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.' })
	city.value.value = 'Lima'
	city.value.value = ''
	assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.' }, 'the zip stays silent: it was never touched')
	zip.blur()
	assert.equal((form.errors.value as Record<string, string>)['address.zip'], 'Código postal inválido.')
})

test('validating tells which nested paths an asynchronous validation covers', async () => {
	const pending: Array<() => void> = []
	const slow = schema<Order>(
		(input) =>
			new Promise((resolve) => {
				pending.push(() => resolve(order['~standard'].validate(input) as Result<Order>))
			}),
	)
	const form = useForm({ schema: slow, initial: { ...blank(), address: { city: '', zip: 'x', geo: { lat: 1, lng: 2 } } }, submit: () => 'ok', validateOn: 'blur' })
	const city = useField(form, 'address.city')
	city.blur()
	assert.deepEqual([city.validating.value, useField(form, 'address').validating.value, useField(form, 'address.zip').validating.value, useField(form, 'title').validating.value, form.validating.value], [true, true, false, false, true])
	pending.shift()!()
	await flush()
	assert.deepEqual([city.validating.value, form.validating.value], [false, false])
	assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.' })
})

test('a server 400 with nested paths maps onto them, and touching starts at the paths with a message after a native flash', async () => {
	const form = useForm({
		initial: blank(),
		submit: () => {
			throw new ClientError('INVALID_BODY', 400, 'r', [
				{ path: 'address.zip', message: 'Ese código no existe.' },
				{ path: 'items.1.name', message: 'Repetido.' },
				{ path: 'address.nope.deep', message: 'Se pierde.' },
			])
		},
	})
	assert.equal((await form.trySubmit()).ok, false)
	assert.equal(useField(form, 'address.zip').error.value, 'Ese código no existe.')
	assert.equal(useField(form, 'items.1.name').error.value, 'Repetido.')
	assert.equal(useField(form, 'address.city').error.value, undefined)
	useField(form, 'address.city').value.value = 'Cusco'
	assert.equal(useField(form, 'address.zip').error.value, 'Ese código no existe.', 'a sibling edit keeps the server message')
	useField(form, 'items.1.name').value.value = 'nuevo'
	assert.equal(useField(form, 'items.1.name').error.value, undefined)
})

test('a real focusout on the id of a nested field, of a deeper one, of an array row and of an option blurs that path only', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { value: form, unmount } = mount(browser, () => makeForm({ validateOn: 'blur', initial: { ...blank(), address: { city: '', zip: 'x', geo: { lat: 1, lng: 2 } } } }))
		const city = useField(form, 'address.city')
		const zip = useField(form, 'address.zip')
		const lat = useField(form, 'address.geo.lat')
		const row = useField(form, 'items.1.name')
		const option = city.optionAttrs('Lima')
		browser.document.body.innerHTML = [city.id, zip.id, lat.id, row.id, option.id, `${city.id}x`].map((id) => `<input id="${id}">`).join('')

		leave(browser, city.id)
		assert.deepEqual([city.touched.value, zip.touched.value, lat.touched.value, form.touched.value], [true, false, false, true])
		assert.deepEqual(form.errors.value, { 'address.city': 'Escribe una ciudad.' })
		leave(browser, lat.id)
		assert.deepEqual([lat.touched.value, useField(form, 'address.geo.lng').touched.value], [true, false])
		leave(browser, row.id)
		assert.deepEqual([row.touched.value, useField(form, 'items.0.name').touched.value], [true, false])
		leave(browser, zip.id)
		assert.equal((form.errors.value as Record<string, string>)['address.zip'], 'Código postal inválido.')
		// An option of a nested radio group, and an ID that merely starts like one.
		form.reset()
		leave(browser, option.id)
		assert.deepEqual([city.touched.value, zip.touched.value], [true, false])
		form.reset()
		leave(browser, `${city.id}x`)
		assert.equal(form.touched.value, false)
		unmount()
	} finally {
		await browser.happyDOM.close()
	}
})

test('the types follow the path: the value type, the paths of the schema and the writable lens for model', () => {
	void (() => {
		const form = makeForm()
		const city: FormField<string> = useField(form, 'address.city')
		const lat: FormField<number> = useField(form, 'address.geo.lat')
		const rowName: FormField<string> = form.field('items.0.name')
		const tags: FormField<string[]> = useField(form, 'items.1.tags')
		const tag: FormField<string> = useField(form, 'items.0.tags.0')
		const address: FormField<Order['address']> = useField(form, 'address')
		const noteText: FormField<string | undefined> = useField(form, 'note.text')
		const metaLabel: FormField<string | undefined> = useField(form, 'meta.label')
		const title: FormField<string> = useField(form, 'title')
		const lens: Signal<string> = city.value
		const touched: ReadonlySignal<boolean> = city.touched
		// @ts-expect-error a path that the form does not have
		useField(form, 'address.nope')
		// @ts-expect-error nor under a key that has no object
		useField(form, 'title.length')
		// @ts-expect-error nor a row with a name that is not a property
		form.field('items.0.price')
		// @ts-expect-error the value type follows the path
		const wrong: FormField<number> = useField(form, 'address.city')
		// @ts-expect-error the lens takes the type of its path
		city.value.value = 1
		// @ts-expect-error a path deeper than the type allows
		useField(form, 'address.geo.lat.x')
		void [lat, rowName, tags, tag, address, noteText, metaLabel, title, lens, touched, wrong]
	})
})

test('meeko check types model and attrs on a nested lens against the path', { timeout: 120_000 }, async () => {
	const { checkSource } = await import('../src/check.ts')
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'form-nested-check-'))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(
		join(root, 'tsconfig.json'),
		`${JSON.stringify({
			compilerOptions: {
				types: ['node'],
				paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko/framework': ['../../src/framework.ts'], '@meekojs/meeko': ['../../src/index.ts'] },
			},
		})}\n`,
	)
	const head = (field: string): string => `<script lang="ts">\nimport { useField, useForm } from "@meekojs/meeko/framework";\nconst form = useForm({ initial: { address: { city: "", geo: { lat: 0 } }, items: [{ name: "" }] }, submit: () => "ok" });\nconst field = ${field};\n</script>\n`
	const cases = [
		{ name: 'City', field: 'useField(form, "address.city")', template: '<template><input model="field.value" bind="field.attrs.value"></template>', codes: [] as string[] },
		{ name: 'Row', field: 'form.field("items.0.name")', template: '<template><input model="field.value" bind="field.attrs.value"><p>{field.error.value ?? ""}</p></template>', codes: [] as string[] },
		{ name: 'UnknownPath', field: 'useField(form, "address.nope")', template: '<template><input model="field.value"></template>', codes: ['TS2769'] },
		{ name: 'NumberLens', field: 'useField(form, "address.geo.lat")', template: '<template><input model="field.value"></template>', codes: ['TS2322'] },
	]
	try {
		for (const item of cases) {
			const diagnostics = await checkSource(head(item.field) + item.template, join(root, `${item.name}.meeko`))
			const messages = JSON.stringify(diagnostics)
			const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code))
			if (item.codes.length === 0) assert.deepEqual([...codes], [], `${item.name}: ${messages}`)
			for (const code of item.codes) assert.ok(codes.has(code), `${item.name}: ${messages}`)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href

const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
})

const orderPage = `<script lang="ts">
import { useField, useForm } from "@meekojs/meeko/framework";
const form = useForm({
  initial: { title: "Pedido", address: { city: "Lima", zip: "15001" }, items: [{ name: "uno" }, { name: "dos" }] },
  submit: () => "ok",
});
const city = useField(form, "address.city");
const zip = useField(form, "address.zip");
const second = useField(form, "items.1.name");
</script>
<template><form><input class="city" model="city.value" bind="city.attrs.value"><input class="zip" model="zip.value" bind:name="zip.name" bind:id="zip.id"><p class="ids">{city.id} {second.id} {zip.attrs.value.name}</p><p class="root">{form.fields.address.value.city}|{form.fields.address.value.zip}</p><p class="dirty">dirty:{String(city.dirty.value)}</p><button type="button" class="write" on:click="() => city.value.value = 'Trujillo'">Escribir</button><button type="button" class="reset" on:click="city.reset">Restaurar</button></form></template>`

async function loadPage(): Promise<{ page: ClientComponent; cleanup: () => Promise<void> }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'form-nested-test-'))
	const runtimeUrl = (path: string): string => JSON.stringify(fileUrl(path))
	const code = compile(orderPage, join(directory, 'order.meeko'))
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtimeUrl('src/internal.ts')}`)
		.replace(`from "@meekojs/meeko/framework"`, `from ${runtimeUrl('src/framework.ts')}`)
		.replaceAll(`from "@meekojs/meeko"`, `from ${runtimeUrl('src/index.ts')}`)
	await writeFile(join(directory, 'order.ts'), code)
	const page = (await import(pathToFileURL(join(directory, 'order.ts')).href)) as ClientComponent
	return { page, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

const routes: readonly RouteRecord[] = createRouteManifest([{ id: '/', file: 'order.meeko', layouts: [] }])

type Mounted = Parameters<typeof runMounted>[0]

/** Runs `setup` as the script of a component that hydrates in `browser`, and mounts it. */
function mount<T>(browser: HappyWindow, setup: () => T): { value: T; unmount: () => void } {
	let unmount!: () => void
	const value = createRoot((release) => {
		unmount = release
		provideBrowserWindow(browser as unknown as Window)
		const queue: Mounted = []
		const result = collectMounted(queue, setup)
		runMounted(queue)
		return result
	})
	return { value, unmount }
}

function leave(browser: HappyWindow, id: string): void {
	const element = browser.document.getElementById(id)
	assert.ok(element, `the page has #${id}`)
	element.dispatchEvent(new browser.Event('focusout', { bubbles: true }))
}

test('a path deeper than four levels is checked segment by segment and keeps its value type', () => {
	void (() => {
		const prices = schema<{ products: { tiers: { prices: (number | null)[] }[] }[] }>((value) => ({ value }))
		const form = useForm({ schema: prices, initial: { products: [{ tiers: [{ prices: [null] }] }] }, submit: () => {} })
		const price: FormField<number | null> = form.field('products.0.tiers.1.prices.2')
		const viaUseField: FormField<number | null> = useField(form, 'products.0.tiers.0.prices.0')
		const tier: FormField<{ prices: (number | null)[] }> = form.field('products.0.tiers.1')
		// @ts-expect-error a property that the row does not have
		form.field('products.0.tiers.1.cost.2')
		// @ts-expect-error an index where the type has an object
		form.field('products.0.tiers.1.prices.2.0')
		// @ts-expect-error a member of a primitive is not a field
		form.field('products.0.tiers.1.prices.2.toFixed')
		// @ts-expect-error the value type follows the path
		const wrong: FormField<string> = form.field('products.0.tiers.1.prices.2')
		void [price, viaUseField, tier, wrong]
	})
	const prices = schema<{ products: { tiers: { prices: (number | null)[] }[] }[] }>((value) => ({ value }))
	const form = useForm({ schema: prices, initial: { products: [{ tiers: [{ prices: [null, 4] }] }] }, submit: () => {} })
	const field = form.field('products.0.tiers.0.prices.1')
	assert.equal(field.value.value, 4)
	assert.equal(form.field('products.0.tiers.0.prices.1'), field)
})
