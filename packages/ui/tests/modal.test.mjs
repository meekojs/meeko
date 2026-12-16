import { createRoot, effect, provide } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { createModalManager, installModalPlugin, modalExitRegistration, provideModal, useModalConfirms, useModalHost } from '../dist/app/composables/useModal.js'
import { useModal, useModalInstance } from '../dist/runtime.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const component = { renderToString: () => '' }
const deferred = () => {
	let resolve, reject
	const promise = new Promise((yes, no) => {
		resolve = yes
		reject = no
	})
	return { promise, resolve, reject }
}
const tick = () => new Promise((done) => setImmediate(done))

test('instances publish reactively, resolve once and never reuse an ID', async () => {
	const manager = createModalManager(async () => component)
	const updates = []
	const stop = effect(() => updates.push([...manager.instances.value.keys()]))
	const first = manager.open('ModalConfirm', {})
	await tick()
	manager.close(1, true)
	manager.close(1, false)
	assert.equal(await first, true)
	const second = manager.open('ModalConfirm', {})
	await tick()
	assert.deepEqual([...manager.instances.value.keys()], [2])
	manager.dismiss(2)
	assert.equal(await second, undefined)
	assert.deepEqual(updates, [[], [1], [], [2], []])
	stop()
})

test('concurrent lazy loads preserve opening order and failed loads unblock later modals', async () => {
	const first = deferred(),
		second = deferred()
	const manager = createModalManager((name) => (name === 'ModalFirst' ? first.promise : second.promise))
	const pendingFirst = manager.open('ModalFirst', {})
	const pendingSecond = manager.open('ModalSecond', {})
	await tick()
	second.resolve(component)
	await tick()
	assert.equal(manager.instances.value.size, 0)
	const failure = assert.rejects(pendingFirst, /missing chunk/)
	first.reject(new Error('missing chunk'))
	await failure
	assert.deepEqual([...manager.instances.value.keys()], [2])
	manager.close(2, 'done')
	assert.equal(await pendingSecond, 'done')
})

test('loading names the modals whose code or data has not arrived, and cancelLoading dismisses the newest', async () => {
	const code = deferred()
	const manager = createModalManager(() => code.promise)
	const first = manager.open('ModalFirst', {})
	const second = manager.open('ModalSecond', {})
	assert.deepEqual(manager.loading.value, [1, 2])
	manager.cancelLoading()
	assert.equal(await second, undefined)
	code.resolve(component)
	await tick()
	assert.deepEqual(manager.loading.value, [])
	const ready = manager.waitFor(1)
	assert.deepEqual(manager.loading.value, [1], 'a mounted component that awaits its data')
	ready()
	assert.deepEqual(manager.loading.value, [])
	const failure = assert.rejects(first, /no data/)
	manager.fail(1, new Error('no data'))
	await failure
	assert.equal(manager.instances.value.size, 0)
})

test('closing keeps an instance mounted until its exit finishes and preserves the first result', async () => {
	const exit = deferred()
	const manager = createModalManager(async () => component)
	const result = manager.open('ModalConfirm', {})
	await tick()
	let calls = 0
	manager.registerExit(1, () => {
		calls++
		return exit.promise
	})
	manager.close(1, true)
	manager.close(1, false)
	manager.dismiss(1)
	assert.equal(manager.instances.value.size, 1)
	assert.equal(calls, 1)
	let settled = false
	void result.then(() => {
		settled = true
	})
	await tick()
	assert.equal(settled, false)
	exit.resolve()
	assert.equal(await result, true)
	assert.equal(manager.instances.value.size, 0)
})

test('provider disposal cancels pending exits immediately and ignores their late completions', async () => {
	const exit = deferred()
	const manager = createModalManager(async () => component)
	const result = manager.open('ModalConfirm', {})
	await tick()
	manager.registerExit(1, () => exit.promise)
	manager.close(1, true)
	manager.dispose()
	assert.equal(await result, undefined)
	assert.equal(manager.instances.value.size, 0)
	exit.resolve()
	await tick()
	assert.equal(manager.instances.value.size, 0)
})

test('failed exits and removed exit registrations never leave modal promises pending', async () => {
	const manager = createModalManager(async () => component)
	const first = manager.open('ModalConfirm', {})
	await tick()
	manager.registerExit(1, async () => {
		throw new Error('animation failed')
	})
	manager.close(1, 'done')
	assert.equal(await first, 'done')
	const second = manager.open('ModalConfirm', {})
	await tick()
	const unregister = manager.registerExit(2, () => new Promise(() => {}))
	unregister()
	manager.dismissAll()
	assert.equal(await second, undefined)
	assert.equal(manager.instances.value.size, 0)
})

test('disposing or dismissing during loading settles promises and prevents late mounting', async () => {
	const load = deferred()
	const manager = createModalManager(() => load.promise)
	const first = manager.open('ModalConfirm', {})
	const second = manager.open('ModalConfirm', {})
	await tick()
	manager.dispose()
	assert.deepEqual(await Promise.all([first, second]), [undefined, undefined])
	load.resolve(component)
	await tick()
	assert.equal(manager.instances.value.size, 0)
	await assert.rejects(manager.open('ModalConfirm', {}), /disposed/)
})

test('successful concurrent imports mount in request order and ignore late rejected cancellations', async () => {
	const first = deferred(),
		second = deferred(),
		canceled = deferred()
	const manager = createModalManager((name) => (name === 'ModalFirst' ? first.promise : name === 'ModalSecond' ? second.promise : canceled.promise))
	const results = [manager.open('ModalFirst', {}), manager.open('ModalSecond', {})]
	await tick()
	second.resolve(component)
	await tick()
	assert.equal(manager.instances.value.size, 0)
	first.resolve(component)
	await tick()
	assert.deepEqual([...manager.instances.value.keys()], [1, 2])
	manager.close(1, 'first')
	manager.close(2, 'second')
	assert.deepEqual(await Promise.all(results), ['first', 'second'])
	const late = manager.open('ModalCanceled', {})
	await tick()
	manager.dismissAll()
	assert.equal(await late, undefined)
	canceled.reject(new Error('network failure after cancellation'))
	await tick()
	assert.equal(manager.instances.value.size, 0)
})

test('opening without a host rejects immediately instead of leaving an invisible pending modal', async () => {
	const values = new Map()
	installModalPlugin({ side: 'client', provide: (key, value) => values.set(key, value) }, async () => component)
	const modal = createRoot((dispose) => {
		for (const [key, value] of values) provide(key, value)
		const current = useModal()
		dispose()
		return current
	})
	await assert.rejects(modal.open('ModalConfirm', {}), /Mount UIApp/)
})

test('plugin contexts are isolated, require a host and clean up when their host is released', async () => {
	const contexts = []
	for (let index = 0; index < 2; index++) {
		const values = new Map()
		installModalPlugin({ side: 'client', provide: (key, value) => values.set(key, value) }, async () => component)
		contexts.push(
			createRoot((dispose) => {
				for (const [key, value] of values) provide(key, value)
				const beforeHost = useModal()
				const host = useModalHost()
				assert.equal(host, beforeHost)
				assert.throws(() => useModalHost(), /Only one UIApp/)
				return { host, dispose }
			}),
		)
	}
	const result = contexts[0].host.open('ModalConfirm', {})
	await tick()
	assert.equal(contexts[0].host.instances.value.size, 1)
	assert.equal(contexts[1].host.instances.value.size, 0)
	contexts[0].dispose()
	assert.equal(await result, undefined)
	await assert.rejects(contexts[0].host.open('ModalConfirm', {}), /Mount UIApp/)
	contexts[1].dispose()
	assert.throws(() => useModal(), /Missing Meeko context/)
	assert.throws(() => useModalInstance(), /Missing Meeko context/)
})

test('a provider retained from before an HMR update remains usable without exit registration', () => {
	createRoot((dispose) => {
		provide(Symbol.for('@meekojs/ui/modal.instance'), { id: 1, close() {}, dismiss() {} })
		provide(Symbol.for('@meekojs/ui/modal.manager'), { dismiss() {} })
		assert.equal(modalExitRegistration(), undefined)
		dispose()
	})
})

test('SSR rejects programmatic opening without sharing state between requests', async () => {
	const values = new Map()
	installModalPlugin({ side: 'server', provide: (key, value) => values.set(key, value) }, async () => {
		throw new Error('must not load')
	})
	const context = createRoot((dispose) => {
		for (const [key, value] of values) provide(key, value)
		const host = useModalHost()
		dispose()
		return host
	})
	await assert.rejects(context.open('ModalConfirm', {}), /only be opened in the browser/)
	assert.equal(context.instances.value.size, 0)
})

test('consumer types correlate names and props and include cancellation in results', () => {
	const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
	execFileSync(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--module', 'nodenext', '--target', 'es2022', fileURLToPath(new URL('./types/consumer.ts', import.meta.url))], { stdio: 'pipe' })
})

test('without HMR a second host in the same provider is an error', () => {
	const manager = createModalManager(async () => component, { hot: false })
	const release = manager.attachHost()
	assert.throws(() => manager.attachHost(), /Only one UIApp/)
	release()
	assert.equal(manager.hosted, false)
	manager.attachHost()()
})

/** A tree of the application: its own root, with what the plugin provides, and one UIApp. */
function hostTree(values) {
	return createRoot((dispose) => {
		for (const [key, value] of values) provide(key, value)
		return { host: useModalHost(), dispose }
	})
}

async function capturedErrors(work) {
	const errors = []
	const consoleError = console.error
	console.error = (error) => errors.push(error)
	try {
		await work()
		await tick()
	} finally {
		console.error = consoleError
	}
	return errors
}

test('a navigation between root layouts relays the host of the browser and keeps the open modals', async () => {
	const values = new Map()
	installModalPlugin({ side: 'client', provide: (key, value) => values.set(key, value) }, async () => component)
	const errors = await capturedErrors(async () => {
		const previous = hostTree(values)
		const result = previous.host.open('ModalConfirm', {})
		await tick()
		// Meeko hydrates the new tree before it releases the committed one, in the same task.
		const next = hostTree(values)
		previous.dispose()
		await tick()
		assert.deepEqual([...next.host.instances.value.keys()], [1], 'the open modal survives the handover')
		next.host.dismissAll()
		assert.equal(await result, undefined)
		const pending = next.host.open('ModalConfirm', {})
		await tick()
		next.dispose()
		assert.equal(await pending, undefined, 'releasing the last host still clears the modals')
	})
	assert.deepEqual(errors, [])
})

test('a real second host is still detected: reported in the browser, and an error on the server or nested', async () => {
	const browserValues = new Map()
	installModalPlugin({ side: 'client', provide: (key, value) => browserValues.set(key, value) }, async () => component)
	const errors = await capturedErrors(() => {
		// Two trees alive after the task: nothing relays, it is a duplicate.
		hostTree(browserValues)
		hostTree(browserValues)
	})
	assert.equal(errors.length, 1)
	assert.match(errors[0].message, /Only one UIApp/)

	const serverValues = new Map()
	installModalPlugin({ side: 'server', provide: (key, value) => serverValues.set(key, value) }, async () => component)
	const first = hostTree(serverValues)
	assert.throws(() => hostTree(serverValues), /Only one UIApp/)
	first.dispose()

	// Inside another of the same provider, wherever it runs.
	const nestedValues = new Map()
	installModalPlugin({ side: 'client', provide: (key, value) => nestedValues.set(key, value) }, async () => component)
	const outer = hostTree(nestedValues)
	createRoot((dispose) => {
		for (const [key, value] of nestedValues) provide(key, value)
		useModalHost()
		const inner = createRoot((disposeInner) => {
			assert.throws(() => useModalHost(), /Only one UIApp/)
			return disposeInner
		})
		inner()
		dispose()
	})
	outer.dispose()
})

test('a local provider gets its own host inside the UIApp of the application', () => {
	const values = new Map()
	installModalPlugin({ side: 'client', provide: (key, value) => values.set(key, value) }, async () => component)
	createRoot((dispose) => {
		for (const [key, value] of values) provide(key, value)
		useModalHost()
		provideModal(async () => component)
		assert.doesNotThrow(() => useModalHost())
		dispose()
	})
})

test('an HMR host takes over from the previous one keeping the open modals', async () => {
	const manager = createModalManager(async () => component, { hot: true })
	const errors = []
	const consoleError = console.error
	console.error = (error) => errors.push(error)
	try {
		const releasePrevious = manager.attachHost()
		const result = manager.open('ModalConfirm', {})
		await tick()
		assert.deepEqual([...manager.instances.value.keys()], [1])
		// replaceHotModule prepares the new component before releasing the old one.
		const releaseNext = manager.attachHost()
		releasePrevious()
		releasePrevious()
		await tick()
		assert.equal(manager.hosted, true)
		assert.deepEqual([...manager.instances.value.keys()], [1], 'the open modal survives the handover')
		assert.deepEqual(errors, [])
		manager.close(1, 'kept')
		assert.equal(await result, 'kept')
		const pending = manager.open('ModalConfirm', {})
		await tick()
		releaseNext()
		assert.equal(manager.hosted, false)
		assert.equal(await pending, undefined, 'releasing the last host still clears the modals')
	} finally {
		console.error = consoleError
	}
})

test('an HMR host swap that releases the old host before mounting the new one keeps the modals', async () => {
	const manager = createModalManager(async () => component, { hot: true })
	const release = manager.attachHost()
	const result = manager.open('ModalConfirm', {})
	await tick()
	// replaceHotModule: a throwaway setup of the new component, then the old host is released, then the new one hydrates.
	manager.attachHost()()
	release()
	assert.equal(manager.hosted, false)
	const next = manager.attachHost()
	await tick()
	assert.deepEqual([...manager.instances.value.keys()], [1], 'the modal was not cleared by the swap')
	manager.close(1, 'kept')
	assert.equal(await result, 'kept')
	next()
	await tick()
	assert.equal(manager.hosted, false)
})

test('an HMR host that is released and never replaced still clears the modals', async () => {
	const manager = createModalManager(async () => component, { hot: true })
	const release = manager.attachHost()
	const result = manager.open('ModalConfirm', {})
	await tick()
	release()
	assert.equal(await result, undefined)
	assert.equal(manager.instances.value.size, 0)
})

test('an HMR handover that never releases the previous host is reported as a duplicate', async () => {
	const manager = createModalManager(async () => component, { hot: true })
	const errors = []
	const consoleError = console.error
	console.error = (error) => errors.push(error)
	try {
		manager.attachHost()
		manager.attachHost()
		await tick()
		assert.equal(errors.length, 1)
		assert.match(errors[0].message, /Only one UIApp/)
	} finally {
		console.error = consoleError
	}
})

test('confirm resolves true only when accepted, false on cancel or any dismissal, and decides once', async () => {
	const manager = createModalManager(async () => component)
	const accepted = manager.confirm({ title: '¿Seguro?' })
	assert.deepEqual([...manager.confirms.value.values()], [{ id: 1, options: { title: '¿Seguro?' } }])
	assert.equal(manager.instances.value.size, 0, 'a confirmation loads no component')
	manager.close(1, true)
	manager.close(1, false)
	manager.dismiss(1)
	assert.equal(await accepted, true)
	assert.equal(manager.confirms.value.size, 0)
	const cancelled = manager.confirm({ title: 'Cancelar' })
	manager.close(2, false)
	assert.equal(await cancelled, false)
	// Esc, the backdrop and the close button of UIModal dismiss the instance: `false`, never `undefined`.
	const escaped = manager.confirm({ title: 'Esc' })
	manager.dismiss(3)
	assert.equal(await escaped, false)
	// Anything but `true` from the instance is a refusal.
	const odd = manager.confirm({ title: 'Otro' })
	manager.close(4, 'yes')
	assert.equal(await odd, false)
})

test('confirm hands the surface to the instance that the host paints, frozen with the rest of the options', async () => {
	const manager = createModalManager(async () => component)
	const answer = manager.confirm({ title: '¿Activar?', surface: '#7c3aed', color: 'danger' })
	const [entry] = [...manager.confirms.value.values()]
	assert.deepEqual(entry, { id: 1, options: { title: '¿Activar?', surface: '#7c3aed', color: 'danger' } })
	assert.ok(Object.isFrozen(entry.options))
	const plain = manager.confirm({ title: 'Sin superficie' })
	assert.equal([...manager.confirms.value.values()].find((item) => item.id === 2)?.options.surface, undefined)
	manager.close(1, true)
	manager.close(2, false)
	assert.deepEqual([await answer, await plain], [true, false])
})

test('confirm waits for its exit, keeps the opening order behind a loading modal and resolves false on disposal', async () => {
	const load = deferred()
	const exit = deferred()
	const manager = createModalManager(() => load.promise)
	const modal = manager.open('ModalSlow', {})
	const later = manager.confirm({ title: 'Después', color: 'danger' })
	await tick()
	assert.equal(manager.confirms.value.size, 0, 'it does not jump over a modal that is still loading')
	load.resolve(component)
	await tick()
	assert.deepEqual([...manager.instances.value.keys()], [1])
	assert.deepEqual([...manager.confirms.value.keys()], [2])
	manager.registerExit(2, () => exit.promise)
	manager.close(2, true)
	assert.equal(manager.confirms.value.size, 1, 'mounted until its exit finishes')
	exit.resolve()
	assert.equal(await later, true)
	const pending = manager.confirm({ title: 'Pendiente' })
	manager.dispose()
	assert.equal(await pending, false)
	assert.equal(await modal, undefined)
	await assert.rejects(manager.confirm({ title: 'Tarde' }), /disposed/)
})

test('confirm requires the browser and a host, and an HMR host release keeps it for the next host', async () => {
	const values = new Map()
	installModalPlugin({ side: 'client', provide: (key, value) => values.set(key, value) }, async () => component)
	await createRoot(async (dispose) => {
		for (const [key, value] of values) provide(key, value)
		const modal = useModal()
		const early = modal.confirm({ title: 'Sin host' })
		const host = useModalHost()
		const confirms = useModalConfirms()
		await assert.rejects(early, /Mount UIApp/)
		const answer = host.confirm({ title: 'Con host' })
		assert.equal(confirms.value.size, 1)
		modal.dismissAll()
		assert.equal(await answer, false)
		dispose()
	})
	const server = new Map()
	installModalPlugin({ side: 'server', provide: (key, value) => server.set(key, value) }, async () => component)
	await createRoot(async (dispose) => {
		for (const [key, value] of server) provide(key, value)
		useModalHost()
		await assert.rejects(useModal().confirm({ title: 'SSR' }), /only be opened in the browser/)
		dispose()
	})
	const hot = createModalManager(async () => component, { hot: true })
	const release = hot.attachHost()
	const kept = hot.confirm({ title: 'HMR' })
	release()
	const next = hot.attachHost()
	await tick()
	assert.equal(hot.confirms.value.size, 1, 'the new host takes over the confirmation')
	hot.close(1, true)
	assert.equal(await kept, true)
	next()
})

test('a declarative UIModal inside a modal opened with useModal keeps its own state and does not inherit the instance', async (context) => {
	const composables = JSON.stringify(new URL('../dist/app/composables/useModal.js', import.meta.url).href)
	// The page plays the host content: it holds the instance that UIApp gives to the component opened by `useModal().open()`.
	const html = await renderComponent(context, 'Modal', '<Component title="Outer" model="outer"><Component title="Inner" model="inner"><p>Nested</p></Component></Component><output>outer={outer.value} inner={inner.value}</output>', {
		script: `
				import { provideModal, provideModalInstance } from ${composables}
				provideModal(async () => ({ renderToString: () => '' }))
				provideModalInstance(1)
				const outer = signal(false)
				const inner = signal(false)
			`,
	})
	// The outer one belongs to the instance, so it opens; the inner one has its own model and stays closed.
	assert.match(html, /<output[^>]*>outer=true inner=false<\/output>/)
})
