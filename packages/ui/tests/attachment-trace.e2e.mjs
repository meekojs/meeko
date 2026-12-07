import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'
	import type { UITraceItem, UITraceStatus } from '@meekojs/ui/runtime'

	const state = signal<'uploading' | 'error' | 'done'>('uploading')
	const progress = signal(0.25)
	const removed = signal(0)
	const retried = signal(0)
	const present = signal(true)

	const second = signal<UITraceStatus>('running')
	const steps = computed<readonly UITraceItem[]>(() => [
		{ id: 'plan', title: 'Plan', status: 'done', detail: 'Texto del plan' },
		{ id: 'search', title: 'Búsqueda', status: second.value, detail: true },
		{ id: 'write', title: 'Redacción', status: second.value === 'done' ? 'running' : 'pending' },
	])
	const toggles = signal('')
</script>

<template>
	<main style="padding: 16px;">
		<UIAttachmentGroup id="files" layout="list" aria-label="Adjuntos">
			<UIAttachment
				if:when="present.value"
				as="li"
				id="report"
				name="informe-final-2026.pdf"
				type="application/pdf"
				bind:bytes="482304"
				bind:state="state.value"
				bind:progress="progress.value"
				bind:retryable="true"
				removable
				on:remove="() => { removed.value += 1; present.value = false }"
				on:retry="() => { retried.value += 1; state.value = 'uploading' }"
			/>
			<UIAttachment
				as="li"
				id="notes"
				name="notas.txt"
				type="text/plain"
				bind:bytes="2100"
				state="done"
				removable
			/>
		</UIAttachmentGroup>
		<UIAttachment
			id="broken"
			name="foto.png"
			src="/missing-thumbnail.png"
		/>
		<button id="finish" type="button" on:click="() => (state.value = 'done')">Terminar</button>
		<button id="fail" type="button" on:click="() => (state.value = 'error')">Fallar</button>
		<button id="advance" type="button" on:click="() => (second.value = 'done')">Avanzar</button>
		<button id="break" type="button" on:click="() => (second.value = 'error')">Romper</button>
		<p id="removed">{removed.value}</p>
		<p id="retried">{retried.value}</p>
		<UITrace
			id="trace"
			label="Razonamiento"
			bind:items="steps.value"
			on:toggle="(item, open) => (toggles.value += item.id + (open ? '+' : '-') + ' ')"
		>
			<snippet name="detail" params="item"><span id="trace-detail">Detalle de {item.title}</span></snippet>
		</UITrace>
		<p id="toggles">{toggles.value}</p>
	</main>
</template>
`

const launch = () => launchBrowser()

async function visit(browser, origin, path) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	await tab
		.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0, undefined, { timeout: 10_000 })
		.catch((error) => {
			throw new Error(`${error.message}\n${errors.join('\n')}`)
		})
	return { context, errors, tab }
}

test(`UIAttachment and UITrace in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/conversation.meeko': page, 'app/pages/conversation.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('an upload in progress shows its bar, and its end is announced once', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/conversation')
		const row = tab.locator('#report')
		assert.equal(await row.getAttribute('aria-busy'), 'true')
		const bar = row.locator('progress')
		assert.equal(await bar.getAttribute('max'), '1')
		assert.equal(await bar.evaluate((element) => element.value), 0.25)
		assert.equal((await row.locator('[role="status"]').textContent()).trim(), '', 'nothing is announced while it uploads')
		assert.equal(await row.getByRole('button', { name: /Reintentar|Retry/ }).count(), 0, 'no retry before it fails')

		await tab.locator('#finish').click()
		await tab.waitForFunction(() => /subida completada|upload complete/.test(globalThis.document.querySelector('#report [role="status"]').textContent))
		assert.equal(await row.getAttribute('aria-busy'), null)
		assert.equal(await row.locator('progress').count(), 0, 'the bar is gone when it is done')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a failed upload says so, offers to retry and starts again', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/conversation')
		const row = tab.locator('#report')
		await tab.locator('#fail').click()
		await tab.waitForFunction(() => /no se pudo subir|upload failed/.test(globalThis.document.querySelector('#report [role="status"]').textContent))
		assert.match((await row.textContent()) ?? '', /No se pudo subir el archivo|could not be uploaded/)
		const retry = row.getByRole('button', { name: /Reintentar informe-final-2026\.pdf|Retry informe-final-2026\.pdf/ })
		assert.equal(await retry.count(), 1)
		await retry.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#retried').textContent === '1')
		assert.equal(await row.getAttribute('aria-busy'), 'true', 'it uploads again')
		assert.equal(await row.getByRole('button', { name: /Reintentar|Retry/ }).count(), 0)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a thumbnail that does not load gives way to the icon of its kind', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/conversation')
		await tab.waitForFunction(() => globalThis.document.querySelector('#broken img') === null)
		assert.equal((await tab.locator('#broken svg').count()) > 0, true, 'the icon takes the place of the blank box')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the remove button is named after the file, works with the keyboard and takes the row away', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/conversation')
		const remove = tab.getByRole('button', { name: /Quitar informe-final-2026\.pdf|Remove informe-final-2026\.pdf/ })
		assert.equal(await remove.count(), 1)
		await remove.focus()
		await tab.keyboard.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#removed').textContent === '1')
		assert.equal(await tab.locator('#report').count(), 0)
		assert.equal(await tab.locator('#notes').count(), 1, 'the other file stays')
		const focused = await tab.evaluate(() => ({ inNotes: globalThis.document.querySelector('#notes').contains(globalThis.document.activeElement), label: globalThis.document.activeElement?.getAttribute('aria-label') }))
		assert.equal(focused.inNotes, true, 'focus moves to the next file instead of falling to the body')
		assert.match(focused.label ?? '', /Quitar|Remove/, 'and it lands on its remove button')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the steps fold with the keyboard, the folded detail survives a change of status, and the running step is the current one', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/conversation')
		const trace = tab.getByRole('list', { name: 'Razonamiento' })
		assert.equal(await trace.locator('li').count(), 3)
		assert.equal(await trace.locator('[aria-current="step"]').count(), 1)
		assert.match((await trace.locator('[aria-current="step"]').textContent()) ?? '', /Búsqueda/)
		assert.match((await trace.locator('[aria-current="step"]').textContent()) ?? '', /En curso|In progress/, 'the status is text')

		const search = trace.locator('details', { hasText: 'Búsqueda' })
		assert.equal(await search.evaluate((element) => element.open), false)
		assert.equal(await tab.locator('#trace-detail').isVisible(), false)
		await search.locator('summary').focus()
		await tab.keyboard.press('Enter')
		assert.equal(await search.evaluate((element) => element.open), true)
		assert.equal(await tab.locator('#trace-detail').isVisible(), true)
		await tab.waitForFunction(() => globalThis.document.querySelector('#toggles').textContent === 'search+ ')

		await tab.keyboard.press('Space')
		assert.equal(await search.evaluate((element) => element.open), false)
		await tab.keyboard.press('Space')
		assert.equal(await search.evaluate((element) => element.open), true)

		await tab.locator('#advance').click()
		await tab.waitForFunction(() => /Redacción/.test(globalThis.document.querySelector('[aria-current="step"]')?.textContent ?? ''))
		assert.equal(await search.evaluate((element) => element.open), true, 'it stays open when the status changes')
		assert.equal(await trace.locator('[aria-current="step"]').count(), 1)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the summary region says how the process goes, not each line', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/conversation')
		const live = tab.locator('#trace [role="status"]')
		assert.equal(await live.count(), 1)
		assert.match((await live.textContent()) ?? '', /(En curso|In progress): Búsqueda, (paso|step) 2 (de|of) 3/)
		await tab.locator('#break').click()
		await tab.waitForFunction(() => /Error (en|in) Búsqueda/.test(globalThis.document.querySelector('#trace [role="status"]').textContent))
		assert.equal(await tab.locator('#trace [aria-current="step"]').count(), 0, 'nothing is running after the error')
		assert.deepEqual(errors, [])
		await context.close()
	})
})
