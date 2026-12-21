import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const dataTablePage = `<script lang="ts">
	import { effect, onMounted, signal, untrack } from '@meekojs/meeko'

	interface Person { id: number; name: string; role: string; city: string; age: number }
	const people: Person[] = [
		{ id: 1, name: 'Ana', role: 'Diseño', city: 'La Paz', age: 31 },
		{ id: 2, name: 'Álvaro', role: 'Producto', city: 'Sucre', age: 25 },
		{ id: 3, name: 'Beto', role: 'Soporte', city: 'La Paz', age: 40 },
		{ id: 4, name: 'Cecilia', role: 'Diseño', city: 'Oruro', age: 19 },
		{ id: 5, name: 'Dora', role: 'Producto', city: 'Sucre', age: 52 },
		{ id: 6, name: 'Elena', role: 'Soporte', city: 'Tarija', age: 28 },
		{ id: 7, name: 'Fabián', role: 'Diseño', city: 'Oruro', age: 35 },
		{ id: 8, name: 'Gloria', role: 'Producto', city: 'La Paz', age: 44 },
		{ id: 9, name: 'Héctor', role: 'Soporte', city: 'Sucre', age: 23 },
		{ id: 10, name: 'Irene', role: 'Diseño', city: 'Tarija', age: 38 },
		{ id: 11, name: 'Jorge', role: 'Producto', city: 'Oruro', age: 61 },
		{ id: 12, name: 'Karla', role: 'Soporte', city: 'La Paz', age: 29 },
	]
	const columns = [
		{ key: 'name', header: 'Nombre', sortable: true, rowHeader: true },
		{ key: 'role', header: 'Puesto', sortable: true },
		{ key: 'city', header: 'Ciudad', sortable: true, hideable: true },
		{ key: 'age', header: 'Edad', sortable: true, numeric: true, hideable: true },
	]
	const sort = signal<{ key: 'name' | 'role' | 'city' | 'age'; direction: 'asc' | 'desc' } | null>(null)
	const filter = signal('')
	const selected = signal<number[]>([])
	const page = signal(1)
	const hidden = signal<string[]>([])

	const many = Array.from({ length: 60 }, (_, index) => ({ id: index + 1, name: 'P' + String(60 - index).padStart(2, '0'), role: 'Rol', city: 'Ciudad', age: index }))

	// The server of the second table: it answers each change of the models after a pause.
	const rows = signal(people.slice(0, 4))
	const total = signal(people.length)
	const loading = signal(false)
	const remoteSort = signal<{ key: 'name' | 'role' | 'city' | 'age'; direction: 'asc' | 'desc' } | null>(null)
	const remoteFilter = signal('')
	const remotePage = signal(1)
	const queries = signal<string[]>([])
	onMounted(() => {
		let first = true
		return effect(() => {
			const order = remoteSort.value
			const text = remoteFilter.value
			const current = remotePage.value
			if (first) {
				first = false
				return
			}
			untrack(() => (queries.value = [...queries.value, [order ? order.key + ':' + order.direction : '-', text, current].join('|')]))
			loading.value = true
			const timer = setTimeout(() => {
				const found = people.filter((person) => !text || person.name.toLowerCase().includes(text.toLowerCase()))
				if (order) found.sort((a, b) => (order.direction === 'asc' ? 1 : -1) * (a[order.key] > b[order.key] ? 1 : -1))
				rows.value = found.slice((current - 1) * 4, current * 4)
				total.value = found.length
				loading.value = false
			}, 60)
			return () => clearTimeout(timer)
		})
	})
</script>

<template>
	<main style="padding: 16px; display: grid; gap: 24px;">
		<section id="local">
			<UIDataTable rowKey="id" caption="Equipo" filterable selectable bind:pageSize="5" bind:rows="people" bind:columns="columns" model:sort="sort" model:filter="filter" model:selected="selected" model:page="page" model:hidden="hidden" />
			<p id="state">{sort.value ? sort.value.key + ':' + sort.value.direction : '-'}|{filter.value}|{selected.value.join()}|{page.value}|{hidden.value.join()}</p>
		</section>
		<section id="remote">
			<UIDataTable manual rowKey="id" caption="Directorio" filterable bind:filterDelay="0" bind:pageSize="4" bind:rows="rows.value" bind:columns="columns" bind:total="total.value" bind:loading="loading.value" model:sort="remoteSort" model:filter="remoteFilter" model:page="remotePage" />
			<p id="queries">{queries.value.join(';')}</p>
		</section>
		<section id="long">
			<UIDataTable rowKey="id" caption="Larga" bind:paginate="false" bind:rows="many" bind:columns="columns" />
		</section>
	</main>
</template>
`

const launch = () => launchBrowser()

async function visit(browser, origin, path, options = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
	// What the View Transitions of the page do: how many start, their types, the names of the rows when the old state is captured and when they end.
	await context.addInitScript(() => {
		const original = globalThis.document.startViewTransition?.bind(globalThis.document)
		if (!original) return
		const log = { started: [], finished: 0, named: [] }
		globalThis.__transitions = log
		globalThis.document.startViewTransition = (options) => {
			const transition = original(options)
			log.started.push([...(options?.types ?? [])])
			transition.ready.then(
				() => {
					const body = [...globalThis.document.querySelectorAll('#local tbody tr')]
					log.named.push({ rows: body.map((row) => globalThis.getComputedStyle(row).viewTransitionName), header: globalThis.getComputedStyle(globalThis.document.querySelector('#local thead tr')).viewTransitionName, sorting: globalThis.document.querySelector('#local > div[data-ui-table-sorting]') !== null || globalThis.document.querySelector('#local [data-ui-table-sorting]') !== null })
				},
				() => {},
			)
			transition.finished.then(
				() => log.finished++,
				() => log.finished++,
			)
			return transition
		}
	})
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	if (options.javaScriptEnabled !== false) await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

/** The first text of each row of a table of the page: the name, which is the header of its row. */
const names = (tab, section) => tab.evaluate((id) => [...globalThis.document.querySelectorAll(`#${id} tbody tr`)].map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent.trim()).find((text) => text !== '')), section)
const transitions = (tab) => tab.evaluate(() => globalThis.__transitions)
/** Opens the menu of columns and waits until it is open and its entrance animation has ended, so its checkboxes stay still under the pointer. */
async function openColumns(tab) {
	await tab.locator('#local').getByRole('button', { name: 'Columnas' }).click()
	const menu = tab.locator('#local [role="dialog"]:popover-open')
	await menu.waitFor()
	await menu.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
	return menu
}
const sortState = (tab, header) => tab.locator('#local thead th', { hasText: header }).getAttribute('aria-sort')

test(`UIDataTable in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/data-table.meeko': dataTablePage, 'app/pages/data-table.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('without JavaScript it paints the first page and its sortable headers', async () => {
		const { context, tab } = await visit(browser, origin, '/data-table', { javaScriptEnabled: false })
		assert.deepEqual(await names(tab, 'local'), ['Ana', 'Álvaro', 'Beto', 'Cecilia', 'Dora'])
		assert.equal(await sortState(tab, 'Edad'), 'none')
		assert.equal(await sortState(tab, 'Nombre'), 'none')
		assert.equal(await tab.locator('#local input[type="checkbox"]').count(), 5 + 1 + 2, 'a checkbox per row, the one of the header and the two hideable columns')
		await context.close()
	})

	await t.test('a sortable header goes ascending, descending and none, and the model and aria-sort follow', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		const age = tab.locator('#local thead th button', { hasText: 'Edad' })
		await age.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('age:asc|'))
		assert.deepEqual(await names(tab, 'local'), ['Cecilia', 'Héctor', 'Álvaro', 'Elena', 'Karla'])
		assert.equal(await sortState(tab, 'Edad'), 'ascending')
		assert.equal(await sortState(tab, 'Nombre'), 'none')
		await age.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('age:desc|'))
		assert.deepEqual(await names(tab, 'local'), ['Jorge', 'Dora', 'Gloria', 'Beto', 'Irene'])
		assert.equal(await sortState(tab, 'Edad'), 'descending')
		await age.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('-|'))
		assert.deepEqual(await names(tab, 'local'), ['Ana', 'Álvaro', 'Beto', 'Cecilia', 'Dora'])
		assert.equal(await sortState(tab, 'Edad'), 'none')
		// The keyboard does the same: a header is a button.
		await tab.locator('#local thead th button', { hasText: 'Nombre' }).focus()
		await tab.keyboard.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('name:asc|'))
		assert.deepEqual(await names(tab, 'local'), ['Álvaro', 'Ana', 'Beto', 'Cecilia', 'Dora'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the filter ignores case and accents, goes back to page 1 and says when nothing is left', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		await tab.locator('#local button[aria-label="Página 2"]').or(tab.locator('#local [aria-label="Página 2"]')).first().click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.endsWith('|2|'))
		const field = tab.locator('#local input[type="search"]')
		await field.fill('SUCRE')
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-|SUCRE||1|')
		assert.deepEqual(await names(tab, 'local'), ['Álvaro', 'Dora', 'Héctor'])
		assert.match(await tab.locator('#local').textContent(), /1–3 de 3/)
		await field.fill('alvaro')
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-|alvaro||1|')
		assert.deepEqual(await names(tab, 'local'), ['Álvaro'])
		await field.fill('zzz')
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-|zzz||1|')
		assert.match(await tab.locator('#local').textContent(), /Ningún resultado para el filtro/)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the checkbox of the header checks the page, is indeterminate with some, and the selection survives the pages', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		const all = tab.getByRole('checkbox', { name: 'Seleccionar todas las filas' })
		await all.check()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-||1,2,3,4,5|1|')
		assert.equal(await all.isChecked(), true)
		assert.equal(await tab.locator('#local tbody tr[aria-selected="true"]').count(), 5)
		await tab.getByRole('checkbox', { name: 'Seleccionar Beto' }).uncheck()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-||1,2,4,5|1|')
		assert.equal(await all.isChecked(), false)
		assert.equal(await all.evaluate((box) => box.indeterminate), true, 'some of the page are checked')
		assert.match(await tab.locator('#local').textContent(), /4 de 12 seleccionadas/)
		// The next page: nothing of it is checked, and what was chosen stays.
		await tab.locator('#local [aria-label="Página 2"]').first().click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.includes('|2|'))
		assert.equal(await all.evaluate((box) => box.indeterminate || box.checked), false)
		await all.check()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-||1,2,4,5,6,7,8,9,10|2|')
		await tab.locator('#local [aria-label="Página 1"]').first().click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.includes('|1|'))
		assert.equal(await all.evaluate((box) => box.indeterminate), true)
		await all.check()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('-||1,2,4,5,6,7,8,9,10,3|'))
		await all.uncheck()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('-||6,7,8,9,10|'))
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('paginating changes the rows and the model, and sorting goes back to the first page', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		await tab.locator('#local [aria-label="Página 3"]').first().click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.endsWith('|3|'))
		assert.deepEqual(await names(tab, 'local'), ['Jorge', 'Karla'])
		assert.match(await tab.locator('#local').textContent(), /11–12 de 12/)
		await tab.locator('#local thead th button', { hasText: 'Edad' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === 'age:asc||' + '|1|')
		assert.deepEqual(await names(tab, 'local'), ['Cecilia', 'Héctor', 'Álvaro', 'Elena', 'Karla'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('hiding the sorted column clears its sort and goes back to page 1', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		await tab.locator('#local thead th button', { hasText: 'Edad' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('age:asc|'))
		// The sort slides the rows with a View Transition: the menu opens once it is over, not under its snapshot.
		await tab.waitForFunction(() => globalThis.__transitions.finished === globalThis.__transitions.started.length)
		const menu = await openColumns(tab)
		await menu.getByRole('checkbox', { name: 'Edad' }).uncheck()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === '-|||1|age')
		assert.deepEqual(await names(tab, 'local'), ['Ana', 'Álvaro', 'Beto', 'Cecilia', 'Dora'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the columns menu hides a column and keeps the last one', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		const menu = await openColumns(tab)
		await menu.getByRole('checkbox', { name: 'Ciudad' }).uncheck()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.endsWith('|city'))
		assert.equal(await tab.locator('#local thead th', { hasText: 'Ciudad' }).count(), 0)
		await menu.getByRole('checkbox', { name: 'Edad' }).uncheck()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.endsWith('|city,age'))
		assert.equal(await tab.locator('#local thead th button').count(), 2, 'name and role are left')
		await menu.getByRole('checkbox', { name: 'Ciudad' }).check()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.endsWith('|age'))
		assert.equal(await tab.locator('#local thead th', { hasText: 'Ciudad' }).count(), 1)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('sorting slides the rows with a View Transition of its own, and nothing else in the table does', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		const age = tab.locator('#local thead th button', { hasText: 'Edad' })
		await age.click()
		await tab.waitForFunction(() => globalThis.__transitions.finished === 1)
		const log = await transitions(tab)
		assert.deepEqual(log.started, [['ui-table-sort']])
		assert.deepEqual(log.named[0].rows, Array(5).fill('match-element'), 'each row of the table is named while it moves')
		assert.equal(log.named[0].header, 'none', 'the header stays out of it')
		assert.equal(log.named[0].sorting, true)
		assert.deepEqual(await names(tab, 'local'), ['Cecilia', 'Héctor', 'Álvaro', 'Elena', 'Karla'])
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.textContent?.trim()), 'Edad', 'the focus stays on the button of the header')
		assert.equal(await tab.locator('#local [data-ui-table-sorting]').count(), 0, 'the name is only given while it moves')
		assert.deepEqual(await tab.locator('#local tbody tr').evaluateAll((rows) => rows.map((row) => globalThis.getComputedStyle(row).viewTransitionName)), Array(5).fill('none'))
		// A second press while the first one moves wins: the rows end in its order and the table is clean again.
		await age.click()
		await age.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('-|'))
		await tab.waitForFunction(() => globalThis.__transitions.finished === globalThis.__transitions.started.length)
		assert.deepEqual(await names(tab, 'local'), ['Ana', 'Álvaro', 'Beto', 'Cecilia', 'Dora'])
		assert.equal(await tab.locator('#local [data-ui-table-sorting]').count(), 0)
		// Filtering, paging and selecting do not start one.
		const started = (await transitions(tab)).started.length
		await tab.locator('#local input[type="search"]').fill('sucre')
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.includes('|sucre|'))
		await tab.locator('#local input[type="search"]').fill('')
		await tab.getByRole('checkbox', { name: 'Seleccionar todas las filas' }).check()
		await tab.locator('#local [aria-label="Página 2"]').first().click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.includes('|2|'))
		assert.equal((await transitions(tab)).started.length, started)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a sort with the rows on the server, with more than 50 rows or with reduced motion changes at once', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		await tab.locator('#remote thead th button', { hasText: 'Edad' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#remote tbody tr th, #remote tbody tr td')?.textContent?.trim() === 'Cecilia')
		await tab.locator('#long thead th button', { hasText: 'Nombre' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#long tbody tr th, #long tbody tr td')?.textContent?.trim() === 'P01')
		assert.equal((await transitions(tab)).started.length, 0)
		await context.close()
		const calm = await visit(browser, origin, '/data-table', { reducedMotion: 'reduce' })
		await calm.tab.locator('#local thead th button', { hasText: 'Edad' }).click()
		await calm.tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent?.startsWith('age:asc|'))
		assert.deepEqual(await names(calm.tab, 'local'), ['Cecilia', 'Héctor', 'Álvaro', 'Elena', 'Karla'])
		assert.equal((await transitions(calm.tab)).started.length, 0)
		assert.deepEqual([...errors, ...calm.errors], [])
		await calm.context.close()
	})

	await t.test('with `manual` it paints what arrives and only emits the models', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/data-table')
		assert.deepEqual(await names(tab, 'remote'), ['Ana', 'Álvaro', 'Beto', 'Cecilia'], 'neither sorted nor cut by the table')
		assert.match(await tab.locator('#remote').textContent(), /1–4 de 12/)
		await tab.locator('#remote thead th button', { hasText: 'Edad' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#queries')?.textContent === 'age:asc||1')
		await tab.waitForFunction(() => globalThis.document.querySelector('#remote tbody tr th, #remote tbody tr td')?.textContent?.trim() === 'Cecilia')
		assert.deepEqual(await names(tab, 'remote'), ['Cecilia', 'Héctor', 'Álvaro', 'Elena'])
		await tab.locator('#remote [aria-label="Página 2"]').first().click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#queries')?.textContent === 'age:asc||1;age:asc||2')
		await tab.waitForFunction(() => globalThis.document.querySelector('#remote tbody tr th, #remote tbody tr td')?.textContent?.trim() === 'Karla')
		await tab.locator('#remote input[type="search"]').fill('o')
		await tab.waitForFunction(() => globalThis.document.querySelector('#queries')?.textContent?.endsWith(';age:asc|o|1'))
		await tab.waitForFunction(() => globalThis.document.querySelector('#remote')?.textContent?.includes('de 6'))
		assert.deepEqual(errors, [])
		await context.close()
	})
})
