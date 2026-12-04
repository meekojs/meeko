import { build as esbuild } from 'esbuild'
import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build as viteBuild } from 'vite'

import type { DevtoolsForm, DevtoolsHook, DevtoolsInstance } from '../src/app/runtime/devtools.ts'
import type { FieldArray, Form } from '../src/framework.ts'

import { provideBrowserWindow } from '../src/app/composables/useStorage.ts'
import { devtoolsFormsOf } from '../src/app/runtime/devtools-forms.ts'
import { registerDevtoolsInstance } from '../src/app/runtime/devtools.ts'
import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { compile } from '../src/compiler.ts'
import { currentEffectOwner } from '../src/core/reactivity.ts'
import { mountDevtoolsPanel } from '../src/devtools-ui/index.ts'
import { useField, useFieldArray, useForm } from '../src/framework.ts'
import { createRoot } from '../src/index.ts'

interface CompiledFixture {
	renderToString(props: Record<string, never>): string
	hydrate(root: Element, props: Record<string, never>): () => void
}

const fixture = resolve('tests/fixtures/devtools/Forms.meeko')

/** Compila el fixture contra el runtime fuente, para compartir el hook con la prueba. */
async function loadFixture(): Promise<{ component: CompiledFixture; cleanup: () => Promise<void> }> {
	const directory = await mkdtemp(join(tmpdir(), 'meeko-devtools-forms-'))
	const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	const code = compile(await readFile(fixture, 'utf8'), fixture, { hot: true })
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
		.replace(`from "@meekojs/meeko/framework"`, `from ${runtime('src/framework.ts')}`)
		.replace(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
	await writeFile(join(directory, 'Forms.ts'), code)
	const component = (await import(pathToFileURL(join(directory, 'Forms.ts')).href)) as CompiledFixture
	return { component, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** Ejecuta una prueba con las clases DOM globales de un navegador y `NODE_ENV=development`. */
async function inDevelopmentBrowser<T>(run: (browser: HappyWindow) => T | Promise<T>): Promise<T> {
	const browser = new HappyWindow()
	const names = ['window', 'Node'] as const
	const previous = names.map((name) => ({ name, value: Reflect.get(globalThis, name), present: Reflect.has(globalThis, name) }))
	const nodeEnv = process.env.NODE_ENV
	Reflect.set(globalThis, 'window', browser)
	Reflect.set(globalThis, 'Node', browser.Node)
	process.env.NODE_ENV = 'development'
	try {
		return await run(browser)
	} finally {
		if (nodeEnv === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = nodeEnv
		for (const item of previous) {
			if (item.present) Reflect.set(globalThis, item.name, item.value)
			else Reflect.deleteProperty(globalThis, item.name)
		}
		browser.happyDOM.abort()
	}
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 5; index++) await new Promise((resolve) => setTimeout(resolve, 0))
}

function hookOf(browser: HappyWindow): DevtoolsHook {
	return Reflect.get(browser, '__MEEKO_DEVTOOLS__') as DevtoolsHook
}

function formsOf(browser: HappyWindow, name = 'Forms'): { instance: DevtoolsInstance; forms: DevtoolsForm[] } {
	const instance = hookOf(browser)
		.snapshot()
		.instances.find((candidate) => candidate.name === name)
	assert.ok(instance, `the snapshot has ${name}`)
	return { instance, forms: instance.forms ?? [] }
}

/** Mismos datos tras JSON, como los recibe una extensión: sin prototipos nulos ni `undefined`. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

test('cada useForm de un componente hidratado se registra con su nombre de variable y sus valores', async () => {
	const { component, cleanup } = await loadFixture()
	try {
		await inDevelopmentBrowser(async (browser) => {
			const root = browser.document.createElement('main')
			browser.document.body.appendChild(root)
			root.innerHTML = component.renderToString({})
			const release = component.hydrate(root as unknown as Element, {})
			const { instance, forms } = formsOf(browser)
			assert.deepEqual(
				forms.map((form) => form.label),
				['contact', 'search'],
			)
			assert.equal(new Set(forms.map((form) => form.id)).size, 2, 'cada formulario tiene un ID propio')
			const [contact, search] = plain(forms) as [DevtoolsForm, DevtoolsForm]
			assert.deepEqual(contact.values, { name: '', email: '', items: [{ label: 'uno' }] })
			assert.deepEqual(search.values, { query: '' })
			assert.equal(contact.validateOn, 'blur')
			assert.deepEqual(contact.fieldValidateOn, { email: 'change' })
			assert.equal(contact.action, '/contact')
			assert.equal(search.action, undefined)
			assert.deepEqual(search.fieldValidateOn, {})
			assert.deepEqual(contact.arrays, { items: ['r0'] })
			assert.deepEqual({ messages: contact.messages, touched: contact.touched, dirty: contact.dirty, submitCount: contact.submitCount, validating: contact.validating, submitting: contact.submitting, pending: contact.pending, submitted: contact.submitted, lastOutcome: contact.lastOutcome, error: contact.error }, { messages: {}, touched: [], dirty: [], submitCount: 0, validating: false, submitting: false, pending: false, submitted: false, lastOutcome: null, error: null })
			// Los IDs son estables mientras vive la instancia y entre capturas.
			assert.deepEqual(
				formsOf(browser).forms.map((form) => form.id),
				forms.map((form) => form.id),
			)
			assert.equal(instance.forms?.length, 2)
			release()
			assert.equal(hookOf(browser).snapshot().instances.length, 0)
		})
	} finally {
		await cleanup()
	}
})

test('los cambios de valores, mensajes, touched, dirty y envío llegan a la captura y avisan a los suscriptores', async () => {
	const { component, cleanup } = await loadFixture()
	try {
		await inDevelopmentBrowser(async (browser) => {
			const root = browser.document.createElement('main')
			browser.document.body.appendChild(root)
			root.innerHTML = component.renderToString({})
			const release = component.hydrate(root as unknown as Element, {})
			const hook = hookOf(browser)
			await flush()
			let notices = 0
			const stop = hook.subscribe(() => {
				notices++
			})
			const input = browser.document.querySelector('input') as unknown as HTMLInputElement
			input.value = 'Ana'
			input.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event)
			await flush()
			assert.ok(notices >= 1, 'escribir en un campo avisa a DevTools')
			assert.ok(notices < 5, 'varios cambios de un mismo envío se agrupan')
			let contact = plain(formsOf(browser).forms[0]!)
			assert.deepEqual(contact.values, { name: 'Ana', email: '', items: [{ label: 'uno' }] })
			assert.deepEqual(contact.dirty, ['name'])
			// Un envío con datos inválidos deja todos los mensajes por ruta, touched y el resultado.
			input.dispatchEvent(new browser.Event('focusout', { bubbles: true }) as unknown as Event)
			const response = browser.document.querySelector('form') as unknown as HTMLFormElement
			response.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event)
			await flush()
			contact = plain(formsOf(browser).forms[0]!)
			assert.deepEqual(contact.messages, { email: ['Falta la arroba.', 'Falta el punto.'] })
			assert.equal(contact.submitCount, 1)
			assert.deepEqual(contact.touched, ['email', 'items', 'items.0', 'items.0.label', 'name'])
			assert.deepEqual(contact.lastOutcome, { status: 'invalid' })
			assert.equal(contact.submitted, false)
			assert.equal(JSON.stringify(contact).includes('Error'), false, 'el error original no viaja')
			stop()
			release()
		})
	} finally {
		await cleanup()
	}
})

test('validateForm y resetForm actúan sobre el formulario indicado y rechazan sin lanzar los IDs desconocidos', async () => {
	const { component, cleanup } = await loadFixture()
	try {
		await inDevelopmentBrowser(async (browser) => {
			const root = browser.document.createElement('main')
			browser.document.body.appendChild(root)
			root.innerHTML = component.renderToString({})
			const release = component.hydrate(root as unknown as Element, {})
			const hook = hookOf(browser)
			const { instance, forms } = formsOf(browser)
			const [contact, search] = forms as [DevtoolsForm, DevtoolsForm]
			assert.deepEqual(hook.validateForm?.(instance.id, contact.id), { ok: true })
			await flush()
			let next = plain(formsOf(browser).forms)
			assert.deepEqual(next[0]!.messages, { name: ['Escribe un nombre.'], email: ['Falta la arroba.', 'Falta el punto.'] })
			assert.deepEqual(next[0]!.touched, ['email', 'items', 'items.0', 'items.0.label', 'name'])
			assert.deepEqual(next[1]!.messages, {}, 'el otro formulario no cambia')
			assert.deepEqual(hook.resetForm?.(instance.id, contact.id), { ok: true })
			await flush()
			next = plain(formsOf(browser).forms)
			assert.deepEqual(next[0]!.messages, {})
			assert.deepEqual(next[0]!.touched, [])
			assert.equal(next[0]!.lastOutcome, null)
			assert.equal(search.id, next[1]!.id)
			for (const [instanceId, formId] of [
				['meeko-9999', contact.id],
				[instance.id, 'form-9999'],
				[instance.id, ''],
			] as const) {
				const result = hook.validateForm?.(instanceId, formId)
				assert.equal(result?.ok, false, `${instanceId}/${formId}`)
				assert.equal(hook.resetForm?.(instanceId, formId)?.ok, false)
			}
			assert.equal(hook.validateForm?.(1 as never, 2 as never).ok, false)
			release()
			assert.equal(hook.validateForm?.(instance.id, contact.id).ok, false, 'tras desmontar, la instancia ya no existe')
		})
	} finally {
		await cleanup()
	}
})

test('el formulario se da de baja al desmontar su componente y un render sin navegador no registra nada', async () => {
	await inDevelopmentBrowser((browser) => {
		let owner: object | undefined
		let form!: Form<{ title: string }, string>
		let mountedForms = 0
		const unmount = createRoot((release) => {
			provideBrowserWindow(browser as unknown as Window)
			const queue: Parameters<typeof runMounted>[0] = []
			collectMounted(queue, () => {
				owner = currentEffectOwner()
				form = useForm({ initial: { title: '' }, submit: () => 'ok' })
				mountedForms = devtoolsFormsOf(owner).length
			})
			runMounted(queue)
			return release
		})
		assert.equal(mountedForms, 1)
		assert.equal(devtoolsFormsOf(owner).length, 1)
		assert.equal(devtoolsFormsOf(owner)[0]!.source.form, form)
		unmount()
		assert.equal(devtoolsFormsOf(owner).length, 0)
		// Fuera de un componente (sin fase de script) o en un render que sólo produce HTML no hay nada que registrar.
		const outside = createRoot(() => {
			useForm({ initial: { title: '' }, submit: () => 'ok' })
			return devtoolsFormsOf(currentEffectOwner()).length
		})
		assert.equal(outside, 0)
		const rendered = createRoot(() =>
			collectMounted(null, () => {
				useForm({ initial: { title: '' }, submit: () => 'ok' })
				return devtoolsFormsOf(currentEffectOwner()).length
			}),
		)
		assert.equal(rendered, 0)
	})
	// Sin `window` (SSR), `useForm` funciona igual y no deja registros.
	const previous = process.env.NODE_ENV
	process.env.NODE_ENV = 'development'
	try {
		const serverForms = createRoot(() =>
			collectMounted([], () => {
				useForm({ initial: { title: '' }, submit: () => 'ok' })
				return devtoolsFormsOf(currentEffectOwner()).length
			}),
		)
		assert.equal(serverForms, 0)
	} finally {
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
})

test('las filas de un array de campos aparecen por clave y las filas cambiadas marcan sólo su ruta', async () => {
	await inDevelopmentBrowser(async (browser) => {
		const root = browser.document.createElement('main')
		browser.document.body.appendChild(root)
		let release!: () => void
		let form!: Form<{ items: Array<{ label: string }>; note: string }, string>
		let rows!: FieldArray<{ label: string }, 1>
		createRoot((dispose) => {
			release = dispose
			provideBrowserWindow(browser as unknown as Window)
			const queue: Parameters<typeof runMounted>[0] = []
			collectMounted(queue, () => {
				form = useForm({ initial: { items: [{ label: 'a' }, { label: 'b' }], note: '' }, submit: () => 'ok' })
				rows = useFieldArray(form, 'items')
				const probe = registerDevtoolsInstance({ componentId: 'rows', name: 'Rows', file: 'Rows.meeko', scope: { root: root as unknown as Element }, props: {}, bindings: { form, rows, note: useField(form, 'note') } })
				void probe
			})
			runMounted(queue)
		})
		const state = (): DevtoolsForm => plain(formsOf(browser, 'Rows').forms[0]!)
		assert.equal(state().label, 'form')
		assert.deepEqual(state().arrays, { items: ['r0', 'r1'] })
		rows.push({ label: 'c' })
		await flush()
		assert.deepEqual(state().arrays, { items: ['r0', 'r1', 'r2'] })
		assert.deepEqual(state().dirty, ['items', 'items.2'], 'la fila nueva y el array difieren; las demás filas, no')
		rows.swap(0, 1)
		await flush()
		assert.deepEqual(state().dirty, ['items', 'items.2'], 'mover filas no ensucia las filas movidas')
		assert.deepEqual(state().arrays, { items: ['r1', 'r0', 'r2'] })
		assert.deepEqual(state().values, { items: [{ label: 'b' }, { label: 'a' }, { label: 'c' }], note: '' })
		release()
	})
})

test('un build de producción no incluye el registro de formularios y uno sin sustituir `import.meta.env` sí', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'meeko-prod-bundle-'))
	try {
		const entry = join(directory, 'entry.ts')
		const framework = resolve('src/framework.ts').replaceAll('\\', '/')
		await writeFile(entry, `import { useForm } from ${JSON.stringify(framework)}\nconsole.log(useForm({ initial: { title: '' }, submit: () => 'ok' }).fields.title.value)\n`)
		// Vite sustituye `import.meta.env.DEV` por `false`, como en `vite build`.
		const production = await viteBuild({ root: directory, configFile: false, logLevel: 'silent', build: { write: false, minify: true, lib: { entry, formats: ['es'] } } })
		const bundled = (Array.isArray(production) ? production : [production]).flatMap((result) => ('output' in result ? result.output : [])).find((output) => output.type === 'chunk')
		assert.ok(bundled && bundled.type === 'chunk')
		// Sin sustituir, `isDevelopment()` decide en ejecución y el registro forma parte del bundle.
		const development = await esbuild({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'browser', minify: true, logLevel: 'silent' })
		const unreplaced = development.outputFiles[0]!.text
		assert.match(unreplaced, /`form-\$\{/, 'el bundle sin sustituir contiene el registro')
		assert.doesNotMatch(bundled.code, /`form-\$\{/, 'producción no contiene el registro de DevTools')
		assert.doesNotMatch(bundled.code, /meeko\.devtools|__MEEKO_DEVTOOLS__|devtools/i)
	} finally {
		await rm(directory, { recursive: true, force: true })
	}
})

test('el panel integrado pinta los formularios del runtime real y sus botones llegan a useForm', async () => {
	const { component, cleanup } = await loadFixture()
	try {
		await inDevelopmentBrowser(async (browser) => {
			const root = browser.document.createElement('main')
			browser.document.body.appendChild(root)
			root.innerHTML = component.renderToString({})
			const release = component.hydrate(root as unknown as Element, {})
			const hook = hookOf(browser)
			hook.select(formsOf(browser).instance.id)
			const panel = mountDevtoolsPanel({ container: browser.document.body as unknown as Element })
			try {
				const shadow = browser.document.querySelector('[data-meeko-devtools-panel]')!.shadowRoot! as unknown as ShadowRoot
				assert.deepEqual(
					[...shadow.querySelectorAll('.form-card h4')].map((title) => title.textContent),
					['contact', 'search'],
				)
				const validate = shadow.querySelector<HTMLButtonElement>('button[aria-label="Validar el formulario contact"]')
				assert.ok(validate)
				validate.click()
				await flush()
				assert.match(shadow.querySelector('.form-card .form-messages')?.textContent ?? '', /nameEscribe un nombre\./)
				assert.deepEqual(
					[...shadow.querySelectorAll('.form-card .form-tree li.has-message')].map((item) => (item as HTMLElement).dataset.path),
					['name', 'email'],
				)
				shadow.querySelector<HTMLButtonElement>('button[aria-label="Restablecer el formulario contact"]')!.click()
				await flush()
				assert.equal(shadow.querySelectorAll('.form-card .form-tree li.has-message').length, 0)
			} finally {
				panel.unmount()
			}
			release()
		})
	} finally {
		await cleanup()
	}
})
