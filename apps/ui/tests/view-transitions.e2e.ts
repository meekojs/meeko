import { launchBrowser, startApp } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = fileURLToPath(new URL('../.meeko/screenshots/', import.meta.url))

declare global {
	var meekoLarge: { started: { skipped: boolean | string; done: boolean }[]; growInUpdate: boolean; grow: () => void }
	var meekoViewTransitions: (ViewTransition & { namesAtReady?: Promise<string[]> })[]
}

test('a page above the element limit does not animate, as the source or as the destination, and a normal one does', { timeout: 90_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	const { origin } = app
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	await page.addInitScript(() => {
		const grow = () => {
			const block = globalThis.document.createElement('div')
			block.id = 'large-page'
			block.hidden = true
			block.append(...Array.from({ length: 4100 }, () => globalThis.document.createElement('i')))
			globalThis.document.body.append(block)
		}
		const state: typeof globalThis.meekoLarge = (globalThis.meekoLarge = { started: [], growInUpdate: false, grow })
		const native = globalThis.Document.prototype.startViewTransition
		globalThis.Document.prototype.startViewTransition = function (argument) {
			const update = typeof argument === 'function' ? argument : argument?.update
			// The new page arrives inside the callback, like the DOM of a long guide.
			const wrapped = () => {
				if (state.growInUpdate) grow()
				if (!update) throw new Error('a view transition without an update')
				return update()
			}
			const transition = native.call(this, typeof argument === 'function' ? wrapped : { ...argument, update: wrapped })
			const record: (typeof state.started)[number] = { skipped: false, done: false }
			state.started.push(record)
			transition.ready.catch((error) => (record.skipped = error.name))
			void transition.finished.then(() => (record.done = true))
			return transition
		}
	})
	const started = () => page.evaluate(() => globalThis.meekoLarge.started.length)
	const settled = () => page.waitForFunction(() => globalThis.meekoLarge.started.every((record) => record.done))
	const changeTheme = async () => {
		const before = await page.locator('html').getAttribute('data-theme')
		await page.getByRole('button', { name: 'Cambiar entre tema claro y oscuro', exact: true }).click()
		await page.locator(`html[data-theme="${before === 'dark' ? 'light' : 'dark'}"]`).waitFor()
	}
	await page.goto(origin + '/transitions', { waitUntil: 'networkidle' })

	// A normal page animates the theme and a navigation.
	await changeTheme()
	await settled()
	assert.equal(await started(), 1, 'the theme animates on a normal page')
	await page.getByRole('link', { name: 'Ver proyecto', exact: true }).click()
	await page.getByRole('heading', { name: 'Un proyecto, dos vistas', exact: true }).waitFor()
	await settled()
	assert.equal(await started(), 2, 'a navigation animates between normal pages')
	assert.equal(await page.evaluate(() => globalThis.meekoLarge.started[1]?.skipped), false)

	// From a large page: neither the theme nor the navigation start a transition, and both still happen.
	await page.evaluate(() => globalThis.meekoLarge.grow())
	await changeTheme()
	assert.equal(await started(), 2, 'the theme does not animate on a large page')
	await page.getByRole('link', { name: 'Ver todos los proyectos', exact: true }).click()
	await page.getByRole('heading', { name: 'Transiciones', exact: true }).waitFor()
	assert.equal(await started(), 2, 'a navigation from a large page does not animate')
	await page.evaluate(() => {
		const block = globalThis.document.getElementById('large-page')
		if (!block) throw new Error('no large page')
		block.remove()
	})

	// To a large page: the transition starts on the short one and is skipped when the new content is in.
	await page.evaluate(() => (globalThis.meekoLarge.growInUpdate = true))
	await page.getByRole('link', { name: 'Ver proyecto', exact: true }).click()
	await page.getByRole('heading', { name: 'Un proyecto, dos vistas', exact: true }).waitFor()
	await settled()
	assert.equal(await started(), 3)
	assert.equal(await page.evaluate(() => globalThis.meekoLarge.started[2]?.skipped), 'AbortError', 'the animation is skipped, the navigation is not')
	assert.equal(new URL(page.url()).pathname, '/transitions/project')
	assert.equal(await page.evaluate(() => globalThis.document.getAnimations().filter((animation) => animation.effect instanceof globalThis.KeyframeEffect && animation.effect.pseudoElement?.startsWith('::view-transition')).length), 0, 'no frame of the transition is left to paint')
	assert.deepEqual(errors, [])
})

test('native view transitions wrap client commits, history and shared elements with opt-out and reduced-motion fallbacks', { timeout: 90_000 }, async () => {
	await mkdir(output, { recursive: true })
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	const { origin } = app
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.addInitScript(() => {
		globalThis.meekoViewTransitions = []
		const prototype = globalThis.Document.prototype
		const native = prototype.startViewTransition
		prototype.startViewTransition = function (update) {
			const transition: (typeof globalThis.meekoViewTransitions)[number] = native.call(this, update)
			globalThis.meekoViewTransitions.push(transition)
			// Read when the animation starts, in the page: the slow CI reaches it from Node after the 220 ms are over.
			transition.namesAtReady = transition.ready.then(
				() => [...globalThis.document.querySelectorAll('.view-transition-demo-project')].map((element) => globalThis.getComputedStyle(element).viewTransitionName),
				() => [],
			)
			return transition
		}
	})
	const count = () => page.evaluate(() => globalThis.meekoViewTransitions.length)
	const finished = () => page.evaluate(() => Promise.all(globalThis.meekoViewTransitions.map((transition) => transition.finished)))
	await page.goto(origin + '/transitions', { waitUntil: 'networkidle' })
	assert.equal(await count(), 0, 'SSR hydration does not trigger a transition')
	await page.getByRole('link', { name: 'Ver proyecto', exact: true }).click()
	await page.getByRole('heading', { name: 'Un proyecto, dos vistas', exact: true }).waitFor()
	assert.equal(await count(), 1)
	assert.deepEqual(await page.evaluate(() => globalThis.meekoViewTransitions.at(-1)?.namesAtReady), ['ui-demo-project'], 'the card has its name during the navigation')
	const transitionName = () => page.locator('.view-transition-demo-project').evaluate((element) => globalThis.getComputedStyle(element).viewTransitionName)
	await page.screenshot({ path: output + '/view-transition-native.png', fullPage: true })
	await finished()
	assert.equal(await transitionName(), 'none', 'and only during it: no other transition of the page repeats it')
	await page.getByRole('link', { name: 'Ver todos los proyectos', exact: true }).click()
	await page.getByRole('heading', { name: 'Transiciones', exact: true }).waitFor()
	await finished()
	assert.equal(await count(), 2)
	await page.goBack()
	await page.getByRole('heading', { name: 'Un proyecto, dos vistas', exact: true }).waitFor()
	await finished()
	assert.equal(await count(), 3, 'popstate uses a native transition')
	await page.getByRole('link', { name: 'Volver sin transición', exact: true }).click()
	await page.getByRole('heading', { name: 'Transiciones', exact: true }).waitFor()
	assert.equal(await count(), 3, 'per-link opt-out skips the native API')
	await page.emulateMedia({ reducedMotion: 'reduce' })
	await page.getByRole('link', { name: 'Ver proyecto', exact: true }).click()
	await page.getByRole('heading', { name: 'Un proyecto, dos vistas', exact: true }).waitFor()
	assert.equal(await count(), 3, 'reduced motion skips the native API')
	await page.setViewportSize({ width: 390, height: 844 })
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	await page.screenshot({ path: output + '/view-transition-mobile.png', fullPage: true })
	assert.deepEqual(errors, [])
	const fallback = await browser.newPage()
	const fallbackErrors: string[] = []
	fallback.on('pageerror', (error) => fallbackErrors.push(error.message))
	await fallback.addInitScript(() => {
		Reflect.set(globalThis.Document.prototype, 'startViewTransition', undefined)
	})
	await fallback.goto(origin + '/transitions', { waitUntil: 'networkidle' })
	await fallback.getByRole('link', { name: 'Ver proyecto', exact: true }).click()
	await fallback.getByRole('heading', { name: 'Un proyecto, dos vistas', exact: true }).waitFor()
	assert.equal(new URL(fallback.url()).pathname, '/transitions/project')
	assert.deepEqual(fallbackErrors, [])
})
