import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { Form, FormField } from '../src/framework.ts'
import type { ReadonlySignal, Signal } from '../src/index.ts'

import { provideBrowserWindow } from '../src/app/composables/useStorage.ts'
import { formFlashKey } from '../src/app/runtime/form-flash.ts'
import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { hydrateWithStateStore, StateStore } from '../src/app/runtime/state.ts'
import { discoverAutoImports } from '../src/autoimports/registry.ts'
import { compileWithAutoImports } from '../src/autoimports/transform.ts'
import { ClientError, useField, useForm } from '../src/framework.ts'
import { createRoot, effect, provide, provideErrorHandler, signal } from '../src/index.ts'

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

type Signup = { email: string; 'email-confirm': string; password: string }

const rules = (input: Signup): Issue[] => {
	const issues: Issue[] = []
	if (!input.email) issues.push({ message: 'Escribe un correo.', path: [{ key: 'email' }] })
	if (!input.email.includes('@')) issues.push({ message: 'Falta la arroba.', path: [{ key: 'email' }] })
	if (input['email-confirm'] !== input.email) issues.push({ message: 'Los correos no coinciden.', path: [{ key: 'email-confirm' }] })
	if (input.password.length < 8) issues.push({ message: 'Usa al menos 8 caracteres.', path: [{ key: 'password' }] })
	return issues
}

const signup = schema<Signup>((input) => {
	const issues = rules(input)
	return issues.length ? { issues } : { value: input }
})

const blank: Signup = { email: '', 'email-confirm': '', password: '' }

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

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

/** The page of the tests: one input per field and a radio group, with the IDs of `useField`. */
function leave(browser: HappyWindow, id: string): void {
	const element = browser.document.getElementById(id)
	assert.ok(element, `the page has #${id}`)
	element.dispatchEvent(new browser.Event('focusout', { bubbles: true }))
}

function page(browser: HappyWindow, ...ids: string[]): void {
	browser.document.body.innerHTML = ids.map((id) => `<input id="${id}">`).join('')
}

test("validateOn 'submit' is the default and keeps the 1.14 behavior: no message before the first submission", async () => {
	for (const options of [{}, { validateOn: 'submit' as const }]) {
		const form = useForm({ schema: signup, initial: blank, submit: () => 'ok', ...options })
		const email = useField(form, 'email')
		email.blur()
		assert.deepEqual(form.errors.value, {})
		assert.equal(email.touched.value, true)
	}
	const form = useForm({ schema: signup, initial: blank, submit: () => 'ok' })
	const email = useField(form, 'email')
	form.fields.email.value = 'x'
	email.blur()
	assert.deepEqual(form.errors.value, {}, "blur() only marks touched in 'submit' mode")
	assert.equal(email.touched.value, true)
	form.fields.password.value = 'corto'
	assert.deepEqual(form.errors.value, {}, 'a field without an error never gets one before the next submission')
	assert.equal(await form.submit(), undefined)
	assert.deepEqual(form.errors.value, {
		email: 'Falta la arroba.',
		'email-confirm': 'Los correos no coinciden.',
		password: 'Usa al menos 8 caracteres.',
	})
	form.fields.email.value = 'a@b.c'
	assert.deepEqual(form.errors.value, { 'email-confirm': 'Los correos no coinciden.', password: 'Usa al menos 8 caracteres.' }, 'the confirmation, a dependent, is revalidated too')
})

test("validateOn 'blur' shows only the messages of the field that was left", async () => {
	const form = useForm({ schema: signup, initial: blank, submit: () => 'ok', validateOn: 'blur' })
	const email = useField(form, 'email')
	const password = useField(form, 'password')
	form.fields.password.value = 'corto'
	assert.deepEqual(form.errors.value, {}, 'typing shows nothing')
	password.blur()
	assert.deepEqual(form.errors.value, { password: 'Usa al menos 8 caracteres.' }, 'only the field that was left')
	assert.equal(email.touched.value, false)
	assert.deepEqual(email.errors.value, [])
	email.blur()
	assert.deepEqual(email.errors.value, ['Escribe un correo.', 'Falta la arroba.'])
	// Eager after the first message: a field with an error validates as it changes.
	form.fields.email.value = 'a'
	assert.deepEqual(email.errors.value, ['Falta la arroba.'])
	form.fields.email.value = 'a@b.c'
	assert.deepEqual(email.errors.value, [])
	// A field that is valid when left gets no message while typing: it waits for the next blur.
	form.fields.email.value = 'a'
	assert.deepEqual(email.errors.value, [])
	email.blur()
	assert.deepEqual(email.errors.value, ['Falta la arroba.'])
})

test("validateOn 'change' validates a touched field on every change and shows nothing before it is touched", async () => {
	const form = useForm({ schema: signup, initial: { ...blank, email: 'a@b.c', 'email-confirm': 'a@b.c' }, submit: () => 'ok', validateOn: 'change' })
	const email = useField(form, 'email')
	form.fields.email.value = 'a@b.cx'
	form.fields.email.value = 'sin-arroba'
	assert.deepEqual(form.errors.value, {}, 'an untouched field shows nothing while the first value is typed')
	email.blur()
	assert.deepEqual(email.errors.value, ['Falta la arroba.'], 'leaving it validates it: it was never changed since')
	form.fields.email.value = ''
	assert.deepEqual(email.errors.value, ['Escribe un correo.', 'Falta la arroba.'], 'a touched field may gain messages as it changes')
	form.fields.email.value = 'a@b.c'
	assert.deepEqual(email.errors.value, [])
	form.fields.email.value = 'a'
	assert.deepEqual(email.errors.value, ['Falta la arroba.'])
	// The dependent revalidates too, but gets no new message: only its own touch can.
	assert.equal(useField(form, 'password').errors.value.length, 0)
})

test('errors keeps every message of the field and of its nested paths; error keeps the first', async () => {
	const nested = schema<{ items: { name: string }[]; tags: string[] }>((input) => ({
		issues: [
			{ message: 'Uno.', path: [{ key: 'items' }] },
			{ message: 'Dos.', path: [{ key: 'items' }, { key: 0 }, { key: 'name' }] },
			{ message: 'Tres.', path: [{ key: 'items' }, { key: 0 }, { key: 'name' }] },
			{ message: 'Etiqueta.', path: [{ key: 'tags' }] },
		],
		...input,
	}))
	const form = useForm({ schema: nested, initial: { items: [{ name: '' }], tags: [] as string[] }, submit: () => 'ok' })
	await form.submit()
	assert.deepEqual(form.errors.value, { items: 'Uno.', 'items.0.name': 'Dos.', tags: 'Etiqueta.' })
	const items = useField(form, 'items')
	assert.deepEqual(items.errors.value, ['Uno.', 'Dos.', 'Tres.'])
	assert.equal(items.error.value, 'Uno.')
	assert.deepEqual(useField(form, 'tags').errors.value, ['Etiqueta.'])
})

test('a field is dirty when its value differs from the baseline of form.dirty, by content', () => {
	const form = useForm({ initial: { name: 'Ada', tags: ['a'] }, submit: () => 'ok' })
	const name = useField(form, 'name')
	const tags = useField(form, 'tags')
	assert.deepEqual([name.dirty.value, tags.dirty.value, form.dirty.value], [false, false, false])
	form.fields.tags.value = ['a']
	assert.equal(tags.dirty.value, false, 'an equal copy is not a change')
	form.fields.tags.value = ['a', 'b']
	assert.deepEqual([name.dirty.value, tags.dirty.value, form.dirty.value], [false, true, true])
	form.commit()
	assert.deepEqual([tags.dirty.value, form.dirty.value], [false, false], 'commit moves the baseline')
	form.load({ name: 'Grace' })
	assert.equal(name.dirty.value, false, 'a loaded value is the baseline')
	form.fields.name.value = 'Ada'
	assert.equal(name.dirty.value, true)
})

test('form.revert goes back to the baseline of dirty, the initial, loaded or committed values, and clears the messages', async () => {
	const form = useForm({ schema: signup, initial: blank, submit: () => 'ok' })
	const email = useField(form, 'email')
	const moves: [name: string, move: () => void, baseline: string][] = [
		['initial', () => {}, ''],
		['load', () => form.load({ email: 'loaded@b.c' }), 'loaded@b.c'],
		['commit', () => form.commit({ email: 'saved@b.c' }), 'saved@b.c'],
	]
	for (const [name, move, baseline] of moves) {
		move()
		form.fields.email.value = 'typed'
		assert.equal(await form.submit(), undefined, name)
		assert.deepEqual([form.dirty.value, email.invalid.value, email.touched.value], [true, true, true], name)
		form.revert()
		assert.equal(form.fields.email.value, baseline, name)
		assert.deepEqual([form.dirty.value, form.errors.value, form.error.value, email.touched.value, form.submitCount.value], [false, {}, null, false, 0], name)
	}
	// reset() still returns to `initial`.
	form.reset()
	assert.equal(form.fields.email.value, '')
})

test('form.revert restores a copy of each object and list, and works as the handler of a native reset', () => {
	const form = useForm({ initial: { tags: ['a'] }, submit: () => 'ok' })
	form.commit({ tags: ['saved'] })
	form.fields.tags.value.push('edited in place')
	let prevented = false
	form.revert({ preventDefault: () => void (prevented = true) } as Event)
	assert.deepEqual([form.fields.tags.value, form.dirty.value, prevented], [['saved'], false, true])
	form.fields.tags.value.push('again')
	form.revert()
	assert.deepEqual(form.fields.tags.value, ['saved'], 'the baseline is not the value of the field')
})

test('touched is set by blur, a submission and validate; reset and load clear it; commit keeps it', async () => {
	const form = useForm({ schema: signup, initial: blank, submit: () => 'ok' })
	const email = useField(form, 'email')
	const password = useField(form, 'password')
	assert.deepEqual([form.touched.value, email.touched.value], [false, false])
	email.blur()
	assert.deepEqual([form.touched.value, email.touched.value, password.touched.value], [true, true, false])
	form.commit()
	assert.equal(email.touched.value, true, 'commit keeps it')
	form.reset()
	assert.deepEqual([form.touched.value, email.touched.value], [false, false])
	await form.submit()
	assert.deepEqual([email.touched.value, password.touched.value, useField(form, 'email-confirm').touched.value], [true, true, true], 'a submission touches every field')
	form.load({ email: 'a@b.c' })
	assert.equal(form.touched.value, false)
	assert.equal(await form.validate(), false)
	assert.equal(password.touched.value, true, 'form.validate touches every field')
	form.reset()
	assert.equal(await password.validate(), false)
	assert.deepEqual([password.touched.value, email.touched.value], [true, false], 'field.validate touches that field')
})

test('submitCount counts submissions that reached validation, not the skipped ones; submitting follows submit', async () => {
	let release!: () => void
	const gate = new Promise<void>((resolve) => (release = resolve))
	const form = useForm({
		schema: signup,
		initial: { email: 'a@b.c', 'email-confirm': 'a@b.c', password: '12345678' },
		submit: async () => {
			await gate
			return 'ok'
		},
	})
	assert.equal(form.submitCount.value, 0)
	const first = form.trySubmit()
	assert.equal(form.submitCount.value, 1)
	assert.deepEqual([form.submitting.value, form.pending.value, form.validating.value], [true, true, false])
	assert.deepEqual(await form.trySubmit(), { ok: false, reason: 'skipped' })
	assert.equal(form.submitCount.value, 1, 'a skipped submission does not count')
	release()
	assert.equal((await first).ok, true)
	assert.deepEqual([form.submitting.value, form.pending.value], [false, false])
	form.fields.password.value = 'x'
	await form.submit()
	assert.equal(form.submitCount.value, 2, 'an invalid submission counts')
	form.reset()
	assert.equal(form.submitCount.value, 0)
})

test('validating follows an asynchronous schema; pending keeps meaning "trySubmit is running"', async () => {
	const waiting: Array<() => void> = []
	const asyncSchema = schema<Signup>(
		(input) =>
			new Promise((resolve) => {
				waiting.push(() => resolve(signup['~standard'].validate(input) as Result<Signup>))
			}),
	)
	const form = useForm({ schema: asyncSchema, initial: blank, submit: () => 'ok', validateOn: 'blur' })
	const email = useField(form, 'email')
	const password = useField(form, 'password')
	assert.deepEqual([form.validating.value, email.validating.value], [false, false])

	// A blur validation: only the field that was left (and the form) are validating; pending is not.
	email.blur()
	assert.deepEqual([form.validating.value, email.validating.value, password.validating.value, form.pending.value], [true, true, false, false])
	waiting.shift()!()
	await flush()
	assert.deepEqual([form.validating.value, email.validating.value], [false, false])
	assert.deepEqual(email.errors.value, ['Escribe un correo.', 'Falta la arroba.'])

	// Typing in a field with an error revalidates it asynchronously: validating, never pending.
	form.fields.email.value = 'a'
	assert.deepEqual([form.validating.value, email.validating.value, password.validating.value, form.pending.value], [true, true, false, false])
	waiting.shift()!()
	await flush()
	assert.equal(form.validating.value, false)
	assert.equal(form.pending.value, false)

	// A submission validates everything and is pending too.
	const submission = form.trySubmit()
	assert.deepEqual([form.validating.value, password.validating.value, form.pending.value, form.submitting.value], [true, true, true, false])
	waiting.shift()!()
	await submission
	assert.deepEqual([form.validating.value, form.pending.value], [false, false])

	// form.validate() and field.validate() resolve to a boolean and show their messages.
	const all = form.validate()
	assert.equal(form.validating.value, true)
	waiting.shift()!()
	assert.equal(await all, false)
	const one = password.validate()
	assert.deepEqual([password.validating.value, email.validating.value], [true, true], 'a validation runs the whole form but covers its field; the form-level flag stays on')
	waiting.shift()!()
	assert.equal(await one, false)
	assert.equal(form.validating.value, false)
})

test('form.validate shows every message without submitting and resolves to a boolean', async () => {
	let sent = 0
	const form = useForm({
		schema: signup,
		initial: blank,
		submit: () => {
			sent++
		},
	})
	assert.equal(await form.validate(), false)
	assert.equal(sent, 0)
	assert.deepEqual(Object.keys(form.errors.value), ['email', 'password'])
	assert.equal(form.touched.value, true)
	assert.equal(form.submitCount.value, 0, 'validate is not a submission')
	form.fields.email.value = 'a@b.c'
	form.fields['email-confirm'].value = 'a@b.c'
	form.fields.password.value = '12345678'
	assert.deepEqual(form.errors.value, {})
	assert.equal(await form.validate(), true)

	// A message from the server survives validate, and keeps the result false.
	form.setErrors({ email: 'Ya existe.' })
	assert.equal(await form.validate(), false)
	assert.deepEqual(form.errors.value, { email: 'Ya existe.' })

	// A form-level schema issue becomes the form message, and validate updates it.
	const whole = schema<{ a: string }>((input) => (input.a === 'ok' ? { value: input } : { issues: [{ message: 'Revisa todo.' }] }))
	const global = useForm({ schema: whole, initial: { a: '' }, submit: () => 'ok' })
	assert.equal(await global.validate(), false)
	assert.equal(global.error.value, 'Revisa todo.')
	global.fields.a.value = 'ok'
	assert.equal(await global.validate(), true)
	assert.equal(global.error.value, null)

	// Without a schema there is nothing to run, and a schema that throws reports and resolves false.
	assert.equal(await useForm({ initial: { a: '' }, submit: () => 'ok' }).validate(), true)
	const broken = schema<{ a: string }>(() => {
		throw new Error('boom')
	})
	const reported: unknown[] = []
	const failing = createRoot(() => {
		provideErrorHandler((error) => {
			reported.push(error)
		})
		return useForm({ schema: broken, initial: { a: '' }, submit: () => 'ok' })
	})
	assert.equal(await failing.validate(), false)
	assert.equal(reported.length, 1)
})

test('field.validate validates one field like a blur, field.reset restores it, setError behaves like a server message', async () => {
	const form = useForm({ schema: signup, initial: { ...blank, email: 'a@b.c', 'email-confirm': 'a@b.c' }, submit: () => 'ok' })
	const email = useField(form, 'email')
	const password = useField(form, 'password')
	form.fields.password.value = 'corto'
	assert.equal(await password.validate(), false)
	assert.deepEqual(form.errors.value, { password: 'Usa al menos 8 caracteres.' }, 'only that field shows messages')
	assert.equal(password.touched.value, true)
	form.fields.password.value = '12345678'
	assert.equal(await password.validate(), true)
	assert.equal(password.invalid.value, false)

	// reset: the value goes back to the baseline and its messages (server ones too) and touched go.
	form.fields.password.value = 'corto'
	password.setError('Servidor.')
	assert.deepEqual(password.errors.value, ['Servidor.'])
	password.reset()
	assert.deepEqual([form.fields.password.value, password.errors.value, password.touched.value, password.dirty.value], ['', [], false, false])
	assert.equal(email.touched.value, false)

	// setError: a message only a change of the field itself removes; blur and validate keep it.
	email.setError('Ese correo ya existe.')
	assert.deepEqual([email.error.value, email.invalid.value], ['Ese correo ya existe.', true])
	email.blur()
	await email.validate()
	await form.validate()
	assert.equal(email.error.value, 'Ese correo ya existe.')
	form.fields.password.value = 'corto'
	assert.equal(email.error.value, 'Ese correo ya existe.', 'a change of another field keeps it')
	form.fields.email.value = 'otro@b.c'
	assert.equal(email.error.value, undefined, 'a change of its own field clears it')
	email.setError('Otra vez.')
	email.setError(undefined)
	assert.deepEqual(email.errors.value, [])
})

test('setErrors replaces every message like a server 400: issues, a record, clearing and form-level paths', async () => {
	const form = useForm({ schema: signup, initial: blank, submit: () => 'ok' })
	form.setErrors([
		{ path: 'email', message: 'Uno.' },
		{ path: 'email', message: 'Dos.' },
		{ path: '', message: 'Del formulario.' },
	])
	assert.deepEqual(form.errors.value, { email: 'Uno.' })
	assert.deepEqual(useField(form, 'email').errors.value, ['Uno.', 'Dos.'])
	assert.equal(form.error.value, 'Del formulario.')
	form.setErrors({ password: 'Corta.', nope: 'No existe.' })
	assert.deepEqual(form.errors.value, { password: 'Corta.' }, 'the earlier messages are replaced')
	assert.equal(form.error.value, 'No existe.', 'a path the form lacks is the form message')
	// A schema rule of another field does not clear it; a change of the field itself does.
	form.fields.email.value = 'a@b.c'
	assert.deepEqual(form.errors.value, { password: 'Corta.' })
	form.fields.password.value = 'larga-larga'
	assert.deepEqual(form.errors.value, {})
	form.setErrors({ email: 'x' })
	form.setErrors([])
	assert.deepEqual([form.errors.value, form.error.value], [{}, null])
	form.setErrors({ email: 'x', '': 'y' })
	form.setErrors({})
	assert.deepEqual([form.errors.value, form.error.value], [{}, null])
})

test('attrs and optionAttrs carry the IDs and the error state, and never an event handler', async () => {
	const form = useForm({ schema: signup, initial: blank, submit: () => 'ok' })
	const email = useField(form, 'email')
	assert.deepEqual({ ...email.attrs.value }, { id: email.id, name: 'email' })
	assert.equal(Object.hasOwn(email.attrs.value, 'aria-invalid'), false)
	assert.equal(Object.hasOwn(email.attrs.value, 'aria-describedby'), false)
	assert.deepEqual({ ...email.optionAttrs('pro plan') }, { id: `${email.id}__pro_wplan`, name: 'email', value: 'pro plan' })
	await form.submit()
	assert.deepEqual({ ...email.attrs.value }, { id: email.id, name: 'email', 'aria-invalid': 'true', 'aria-describedby': email.errorId })
	assert.deepEqual({ ...email.optionAttrs(3) }, { id: `${email.id}__3`, name: 'email', value: '3', 'aria-invalid': 'true' })
	for (const attrs of [email.attrs.value, email.optionAttrs('a')])
		assert.equal(
			Object.keys(attrs).some((key) => key.startsWith('on')),
			false,
		)
	// The attributes follow the error as a signal.
	form.fields.email.value = 'a@b.c'
	assert.deepEqual({ ...email.attrs.value }, { id: email.id, name: 'email' })
	assert.equal(useField(form, 'email'), form.field('email'), 'one object per field')
	assert.throws(() => (useField as (form: unknown, name: string) => unknown)(form, 'nope'), /no field "nope"/)
	assert.throws(() => (useField as (form: unknown, name: string) => unknown)({}, 'email'), /expects the form/)
})

test('a real focusout on a control with the id of a field, or of a radio option, blurs that field only', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { value: form, unmount } = mount(browser, () => useForm({ schema: signup, initial: blank, submit: () => 'ok', validateOn: 'blur' }))
		const email = useField(form, 'email')
		const confirm = useField(form, 'email-confirm')
		const password = useField(form, 'password')
		const option = password.optionAttrs('weak')
		page(browser, email.id, confirm.id, option.id, 'unrelated', `${email.id}x`)

		leave(browser, email.id)
		assert.deepEqual([email.touched.value, confirm.touched.value, password.touched.value], [true, false, false])
		assert.deepEqual(email.errors.value, ['Escribe un correo.', 'Falta la arroba.'], "validateOn 'blur' validates it")

		// `email-confirm` is its own field, and not `email` plus a suffix.
		leave(browser, confirm.id)
		assert.deepEqual([confirm.touched.value, password.touched.value], [true, false])
		// An option of a radio group: the part before `__` is exactly the field's id.
		leave(browser, option.id)
		assert.equal(password.touched.value, true)
		assert.deepEqual(password.errors.value, ['Usa al menos 8 caracteres.'])
		// Controls that are not the form's change nothing, and an ID that merely starts like a field's is not its.
		form.reset()
		leave(browser, 'unrelated')
		leave(browser, `${email.id}x`)
		assert.equal(form.touched.value, false)
		unmount()
	} finally {
		await browser.happyDOM.close()
	}
})

test('two forms of one component never blur each other; their listeners go when it is released, and leaving a control then does nothing', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const adds: string[] = []
		const removes: string[] = []
		const document = browser.document as unknown as Document
		const addEventListener = document.addEventListener.bind(document)
		const removeEventListener = document.removeEventListener.bind(document)
		document.addEventListener = ((type: string, listener: EventListener, options?: boolean) => {
			adds.push(type)
			addEventListener(type, listener, options)
		}) as typeof document.addEventListener
		document.removeEventListener = ((type: string, listener: EventListener, options?: boolean) => {
			removes.push(type)
			removeEventListener(type, listener, options)
		}) as typeof document.removeEventListener

		// Two forms of one component, as a page with a login and a signup form would have.
		const pair = mount(browser, () => ({
			login: useForm({ schema: signup, initial: blank, submit: () => 'ok' }),
			join: useForm({ schema: signup, initial: blank, submit: () => 'ok' }),
		}))
		const { login, join } = pair.value
		assert.deepEqual(adds, ['focusout', 'focusout'], 'one listener per form')
		const left = useField(login, 'email')
		const right = useField(join, 'email')
		assert.notEqual(left.id, right.id)
		page(browser, left.id, right.id)
		leave(browser, left.id)
		assert.deepEqual([left.touched.value, right.touched.value], [true, false])
		leave(browser, right.id)
		assert.deepEqual([login.touched.value, join.touched.value], [true, true])
		login.reset()
		leave(browser, right.id)
		assert.deepEqual([login.touched.value, join.touched.value], [false, true], 'a control of one form leaves the other alone')
		pair.unmount()
		assert.deepEqual(removes, ['focusout', 'focusout'])
	} finally {
		await browser.happyDOM.close()
	}
})

/** Dispatches an event of the pointer (or of what a press ends with) on `target`, as the browser would. */
function fire(browser: HappyWindow, target: Parameters<HappyWindow['document']['body']['appendChild']>[0] | HappyWindow, type: string, init: Record<string, unknown> = {}): void {
	const event = type.startsWith('pointer') ? new browser.PointerEvent(type, { bubbles: true, ...init }) : new browser.Event(type, { bubbles: true })
	;(target as unknown as EventTarget).dispatchEvent(event as unknown as Event)
}

/** A mounted `validateOn: 'blur'` form with its email control and a button under it, to press. */
function pressable(browser: HappyWindow) {
	const { value: form, unmount } = mount(browser, () => useForm({ schema: signup, initial: blank, submit: () => 'ok', validateOn: 'blur' }))
	const email = useField(form, 'email')
	page(browser, email.id)
	const button = browser.document.createElement('button')
	browser.document.body.appendChild(button)
	return { email, button, unmount }
}

test('leaving a field by pressing waits for the click, and validates before the handlers of what was pressed', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { email, button, unmount } = pressable(browser)
		const seen: (string | undefined)[] = []
		button.addEventListener('click', () => seen.push(email.error.value))

		fire(browser, button, 'pointerdown')
		fire(browser, button, 'mousedown')
		leave(browser, email.id)
		await flush()
		assert.deepEqual([email.touched.value, email.errors.value], [false, []], 'nothing changes while the button is held')
		fire(browser, button, 'pointerup')
		fire(browser, button, 'mouseup')
		fire(browser, button, 'click')
		assert.deepEqual(seen, ['Escribe un correo.'])

		// The press is over: the next time it is left, by keyboard or by program, it validates at once.
		email.reset()
		leave(browser, email.id)
		assert.equal(email.touched.value, true)
		unmount()
	} finally {
		await browser.happyDOM.close()
	}
})

test('a press that ends without a click validates the field that was left all the same', async () => {
	const ends: [string, string, Record<string, unknown>?][] = [
		['released away from where it started', 'mouseup'],
		['scrolled with the finger', 'pointercancel'],
		['dragged', 'dragstart'],
		['with the right button', 'contextmenu'],
		['interrupted by the keyboard', 'keydown'],
		['released where the page is not told', 'pointermove', { pointerType: 'mouse', buttons: 0 }],
		['with the window left', 'blur'],
	]
	for (const [how, type, init] of ends) {
		const browser = new HappyWindow({ url: 'https://example.test/' })
		try {
			const { email, button, unmount } = pressable(browser)
			fire(browser, button, 'pointerdown')
			fire(browser, button, 'mousedown')
			leave(browser, email.id)
			fire(browser, type === 'blur' ? browser : button, type, init)
			await flush()
			assert.equal(email.touched.value, true, how)
			assert.equal(email.error.value, 'Escribe un correo.', how)
			unmount()
		} finally {
			await browser.happyDOM.close()
		}
	}
})

test('on a touch screen, where the focus leaves after the finger is up, it waits for the click all the same', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { email, button, unmount } = pressable(browser)
		fire(browser, button, 'pointerdown', { pointerType: 'touch' })
		fire(browser, button, 'pointerup', { pointerType: 'touch' })
		await flush()
		fire(browser, button, 'mousedown')
		leave(browser, email.id)
		assert.equal(email.touched.value, false)
		fire(browser, button, 'mouseup')
		fire(browser, button, 'click')
		assert.equal(email.touched.value, true)

		// A tap that gives no mouse events takes the focus nowhere: what leaves it afterwards is the program.
		email.reset()
		fire(browser, button, 'pointerdown', { pointerType: 'touch' })
		fire(browser, button, 'pointerup', { pointerType: 'touch' })
		leave(browser, email.id)
		assert.equal(email.touched.value, true)
		unmount()
	} finally {
		await browser.happyDOM.close()
	}
})

test('a form released during a press validates nothing, and leaves no listener on the window', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const listening = new Map<unknown, { readonly type: string; readonly signal: AbortSignal | undefined }>()
		const target = browser as unknown as Window
		const add = target.addEventListener.bind(target)
		const remove = target.removeEventListener.bind(target)
		target.addEventListener = ((type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) => {
			listening.set(listener, { type, signal: typeof options === 'object' ? options.signal : undefined })
			add(type, listener, options)
		}) as typeof target.addEventListener
		target.removeEventListener = ((type: string, listener: EventListener, options?: boolean) => {
			listening.delete(listener)
			remove(type, listener, options)
		}) as typeof target.removeEventListener
		const active = () => [...listening.values()].filter((entry) => !entry.signal?.aborted).map((entry) => entry.type)

		const { email, button, unmount } = pressable(browser)
		fire(browser, button, 'pointerdown')
		fire(browser, button, 'click')
		assert.deepEqual(active(), ['pointerdown'], 'the listeners of a press go with it')
		fire(browser, button, 'pointerdown')
		leave(browser, email.id)
		unmount()
		assert.deepEqual(active(), [])
		fire(browser, button, 'click')
		assert.equal(email.touched.value, false)
	} finally {
		await browser.happyDOM.close()
	}
})

test('a released form stops listening to focusout', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const { value: form, unmount } = mount(browser, () => useForm({ schema: signup, initial: blank, submit: () => 'ok' }))
		const email = useField(form, 'email')
		page(browser, email.id)
		unmount()
		leave(browser, email.id)
		assert.equal(email.touched.value, false)
	} finally {
		await browser.happyDOM.close()
	}
})

test('no listener is added in SSR, outside a component, or without a browser', async () => {
	const browser = new HappyWindow({ url: 'https://example.test/' })
	try {
		const adds: string[] = []
		const document = browser.document as unknown as Document
		document.addEventListener = ((type: string) => {
			adds.push(type)
		}) as typeof document.addEventListener
		;(browser as unknown as Window).addEventListener = ((type: string) => {
			adds.push(type)
		}) as Window['addEventListener']
		// SSR and the render that precedes a mount: the queue is discarded.
		createRoot(() => {
			provideBrowserWindow(browser as unknown as Window)
			collectMounted(null, () => useForm({ initial: { a: '' }, submit: () => 'ok' }))
		})
		// Outside any component script.
		createRoot(() => {
			provideBrowserWindow(browser as unknown as Window)
			useForm({ initial: { a: '' }, submit: () => 'ok' })
		})
		assert.deepEqual(adds, [])
		// And in SSR, validate() and the blur of a field validate nothing.
		const rendered = createRoot(() =>
			collectMounted(null, () => {
				const form = useForm({ schema: signup, initial: blank, submit: () => 'ok', validateOn: 'blur' })
				return { form, all: form.validate(), one: form.field('email').validate() }
			}),
		)
		assert.deepEqual([await rendered.all, await rendered.one], [false, false])
		assert.deepEqual(rendered.form.errors.value, {})
		assert.equal(rendered.form.touched.value, false)
	} finally {
		await browser.happyDOM.close()
	}
})

const feedback = schema<{ rating: number | undefined; comment: string }>((input) => (typeof input.rating === 'number' ? { value: input } : { issues: [{ message: 'Elige de 1 a 5.', path: [{ key: 'rating' }] }] }))

const flash = { action: '/api/feedback', ok: false, code: 'INVALID_BODY', status: 400, issues: [{ path: 'rating', message: 'Elige de 1 a 5.' }], values: { comment: 'hola' } }

test('the flash of a failed native submission starts its fields touched and submitCount at 1, in SSR and on hydration', async () => {
	const read = (form: Form<{ rating: number | undefined; comment: string }, unknown>) => ({
		errors: form.errors.value,
		submitCount: form.submitCount.value,
		touched: [useField(form, 'rating').touched.value, useField(form, 'comment').touched.value],
		formTouched: form.touched.value,
		validating: form.validating.value,
		submitting: form.submitting.value,
	})
	const expected = { errors: { rating: 'Elige de 1 a 5.' }, submitCount: 1, touched: [true, false], formTouched: true, validating: false, submitting: false }
	const options = { schema: feedback, initial: { rating: undefined, comment: '' }, action: '/api/feedback' as never, submit: () => 'ok' }

	// SSR: the server's form plugin publishes the flash while the page renders.
	const server = createRoot(() => {
		provide(formFlashKey, { flash, csrfToken: undefined })
		return collectMounted(null, () => useForm(options))
	})
	assert.deepEqual(read(server), expected)

	// Hydration: the browser reads the same flash from the page state.
	const hydrated = (() => {
		let form!: Form<{ rating: number | undefined; comment: string }, unknown>
		hydrateWithStateStore(new StateStore({ 'meeko:form:/api/feedback': flash }), () => {
			form = collectMounted([], () => useForm(options))
			return () => {}
		})
		return form
	})()
	assert.deepEqual(read(hydrated), expected)

	// Without a flash, the new state starts empty.
	const clean = createRoot(() => collectMounted(null, () => useForm(options)))
	assert.deepEqual(read(clean), { errors: {}, submitCount: 0, touched: [false, false], formTouched: false, validating: false, submitting: false })
})

test('a native flash without issues still counts the submission and touches nothing', () => {
	const failure = { action: '/api/feedback', ok: false, code: 'RATE_LIMITED', status: 429 }
	const form = createRoot(() => {
		provide(formFlashKey, { flash: failure, csrfToken: undefined })
		return collectMounted(null, () => useForm({ initial: { rating: 0 }, action: '/api/feedback' as never, submit: () => 'ok' }))
	})
	assert.deepEqual([form.submitCount.value, form.touched.value, form.errors.value], [1, false, {}])
	assert.equal(form.error.value !== null, true)
})

test('useField is a framework autoimport in component scripts and app modules', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-field-autoimports-'))
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}')
		const registry = await discoverAutoImports(root)
		const source = '<script lang="ts">const form = useForm({ initial: { name: "" }, submit: async () => {} }); const name = useField(form, "name");</script><template><input bind="name.attrs.value" model="name.value"></template>'
		const compiled = await compileWithAutoImports(source, join(root, 'app', 'pages', 'contact.meeko'), {}, 'client', registry)
		assert.match(compiled.code, /import \{ useField as useField \} from "@meekojs\/meeko\/framework"/)
		assert.match(compiled.code, /import \{ useForm as useForm \} from "@meekojs\/meeko\/framework"/)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('useField types the name against the form and the value against the key', () => {
	void (() => {
		const form = useForm({ schema: signup, initial: blank, submit: () => 'ok', validateOn: 'change' })
		const email: FormField<string> = useField(form, 'email')
		const value: Signal<string> = email.value
		const touched: ReadonlySignal<boolean> = email.touched
		const messages: ReadonlySignal<readonly string[]> = email.errors
		const checked: Promise<boolean> = email.validate()
		const sent: ReadonlySignal<number> = form.submitCount
		const flags: ReadonlySignal<boolean>[] = [form.touched, form.validating, form.submitting, email.dirty, email.validating]
		const ok: Promise<boolean> = form.validate()
		form.setErrors({ email: 'x' })
		form.setErrors([{ path: 'email', message: 'x' }])
		email.setError('x')
		email.setError(undefined)
		// @ts-expect-error only the fields of the form
		useField(form, 'nope')
		// @ts-expect-error the value type follows the key
		const wrong: FormField<number> = useField(form, 'email')
		// @ts-expect-error validateOn takes three modes
		useForm({ initial: { a: '' }, submit: () => {}, validateOn: 'always' })
		// @ts-expect-error the state is read-only
		form.submitCount.value = 1
		const flag = useForm({ initial: { accepted: false }, submit: () => {} })
		const accepted: FormField<boolean> = useField(flag, 'accepted')
		const attrs: { readonly id: string; readonly name: string } = email.attrs.value
		void [value, touched, messages, checked, sent, flags, ok, wrong, accepted, attrs]
	})
})

test('a server 400 after a submission keeps working with the new state', async () => {
	const form = useForm({
		schema: signup,
		initial: { email: 'a@b.c', 'email-confirm': 'a@b.c', password: '12345678' },
		submit: () => {
			throw new ClientError('TAKEN', 409, 'r', [{ path: 'email', message: 'Ya existe.' }])
		},
		validateOn: 'blur',
	})
	const email = useField(form, 'email')
	assert.equal((await form.trySubmit()).ok, false)
	assert.deepEqual(email.errors.value, ['Ya existe.'])
	email.blur()
	assert.deepEqual(email.errors.value, ['Ya existe.'], 'a blur does not clear a server message')
	form.fields.email.value = 'b@b.c'
	assert.deepEqual(email.errors.value, [])
})

test('a field first asked for inside an effect keeps its state after the effect runs again', () => {
	createRoot((dispose) => {
		const form = useForm({ initial: { name: '', address: { city: '' } }, submit: () => {} })
		const open = signal(true)
		effect(() => {
			if (open.value) for (const path of ['name', 'address.city'] as const) form.field(path)
		})
		open.value = false
		open.value = true
		form.field('name').setError('Escribe un nombre.')
		form.field('address.city').value.value = 'Lima'
		assert.deepEqual([form.field('name').error.value, form.field('name').invalid.value], ['Escribe un nombre.', true])
		assert.deepEqual([form.field('address.city').value.value, form.field('address.city').dirty.value], ['Lima', true])
		dispose()
	})
})
