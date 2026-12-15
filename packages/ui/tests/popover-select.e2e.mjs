import assert from 'node:assert/strict'
import test from 'node:test'

import { startDemo } from './helpers/demo.mjs'

/** The box of an element, or of the popover that holds it. */
const rect = (locator, popover = false) =>
	locator.evaluate((element, outer) => {
		const box = (outer ? element.closest('[data-meeko-popover]') : element).getBoundingClientRect()
		return { top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width) }
	}, popover)

async function open(browser, origin, route) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.goto(origin + route, { waitUntil: 'networkidle' })
	await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { errors, page }
}

/** Waits for the entrance of a popover to end: it slides a few pixels, and a click that Playwright aims at it while it moves can miss. */
const entered = (locator) => locator.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))

const focusedText = (page) => page.evaluate(() => globalThis.document.activeElement?.textContent?.trim() ?? '')

test('UIPopover documents a keyboard menu, a light dialog and a tooltip that never takes the focus', { timeout: 120_000 }, async (context) => {
	const { browser, origin, output } = await startDemo(context)
	const { errors, page } = await open(browser, origin, '/components/popover')

	// 1. Menu with the keyboard: Enter opens it on the first item, the arrows and a letter move, Enter chooses.
	const trigger = page.getByRole('button', { name: 'Acciones del proyecto', exact: true })
	const menu = page.getByRole('menu')
	await trigger.focus()
	await page.keyboard.press('Enter')
	await menu.waitFor({ state: 'visible' })
	await page.waitForFunction(() => globalThis.document.activeElement?.textContent?.trim() === 'Renombrar')
	assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
	await page.keyboard.press('ArrowDown')
	assert.equal(await focusedText(page), 'Duplicar')
	await page.keyboard.press('a')
	assert.equal(await focusedText(page), 'Archivar', 'typeahead')
	await page.keyboard.press('End')
	assert.equal(await focusedText(page), 'Archivar')
	await page.keyboard.press('Home')
	assert.equal(await focusedText(page), 'Renombrar')
	await page.keyboard.press('ArrowUp')
	assert.equal(await focusedText(page), 'Archivar', 'the arrows wrap around')
	// Anchored below its trigger, aligned to its start and with its offset, once it has slid in.
	await entered(menu)
	const button = await rect(trigger)
	const list = await rect(menu)
	assert.ok(Math.abs(list.top - button.bottom - 6) <= 1 && Math.abs(list.left - button.left) <= 1, JSON.stringify({ button, list }))
	await page.keyboard.press('Enter')
	await page.locator('#menu-status', { hasText: 'Proyecto archivado.' }).waitFor()
	await menu.waitFor({ state: 'hidden' })
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.textContent?.trim()), 'Acciones del proyecto', 'the focus goes back to the trigger')
	// Escape closes and gives the focus back; a click outside closes too.
	await page.keyboard.press('ArrowDown')
	await page.waitForFunction(() => globalThis.document.activeElement?.getAttribute('role') === 'menuitem')
	await page.keyboard.press('Escape')
	await menu.waitFor({ state: 'hidden' })
	assert.equal(await focusedText(page), 'Acciones del proyecto')
	await trigger.click()
	await menu.waitFor({ state: 'visible' })
	await page.mouse.click(20, 880)
	await menu.waitFor({ state: 'hidden' })
	await page.waitForFunction(() => [...globalThis.document.querySelectorAll('[data-meeko-popover-trigger]')].some((element) => element.textContent === 'Acciones del proyecto' && element.getAttribute('aria-expanded') === 'false'))
	// A quick reopening with the keyboard: choose an item and, as soon as the menu hides, reopen it
	// with the arrow. The focus must enter the menu every time, although the browser coalesces the
	// toggle events of the closing and the reopening.
	await trigger.focus()
	for (let round = 0; round < 6; round++) {
		await page.keyboard.press('ArrowDown')
		await page.waitForFunction(() => globalThis.document.activeElement?.getAttribute('role') === 'menuitem', undefined, { timeout: 2000 })
		await page.keyboard.press('End')
		await page.keyboard.press('Enter')
		await menu.waitFor({ state: 'hidden' })
		assert.equal(await focusedText(page), 'Acciones del proyecto')
	}
	// The same race, made certain: the arrow arrives before the toggle task of the closing runs.
	const reopened = await page.evaluate(async () => {
		const document = globalThis.document
		const button = [...document.querySelectorAll('[data-meeko-popover-trigger]')].find((element) => element.textContent === 'Acciones del proyecto')
		const content = document.getElementById(button.getAttribute('aria-controls'))
		const frame = () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.setTimeout(done, 0)))
		const rounds = []
		for (let round = 0; round < 5; round++) {
			button.focus()
			button.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
			await frame()
			// Choosing an item closes the menu in a microtask; the arrow reopens it right away.
			document.activeElement.click()
			await Promise.resolve()
			const closed = !content.matches(':popover-open') && document.activeElement === button
			button.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
			await frame()
			rounds.push({ closed, open: content.matches(':popover-open') && content.hasAttribute('data-open'), expanded: button.getAttribute('aria-expanded'), role: document.activeElement?.getAttribute('role') })
			document.activeElement.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
			await frame()
		}
		return rounds
	})
	assert.deepEqual(
		reopened,
		Array.from({ length: 5 }, () => ({ closed: true, open: true, expanded: 'true', role: 'menuitem' })),
	)
	await page.locator('#menu-status', { hasText: 'Proyecto renombrado.' }).waitFor()

	// 2. Dialog: the focus enters the content, the model closes it from the action.
	const filters = page.getByRole('button', { name: 'Filtrar', exact: true })
	const dialog = page.getByRole('dialog', { name: 'Filtrar proyectos', exact: true })
	await filters.click()
	await dialog.waitFor({ state: 'visible' })
	await page.waitForFunction(() => globalThis.document.activeElement?.closest('[role=dialog]') !== null)
	await entered(dialog)
	await page.screenshot({ path: output + '/popover-dialog.png' })
	await dialog.getByLabel('Publicados').uncheck()
	await dialog.getByLabel('Borradores').check()
	await dialog.getByRole('button', { name: 'Aplicar filtros', exact: true }).click()
	await page.locator('#filters-status', { hasText: 'Mostrando proyectos borradores.' }).waitFor()
	await dialog.waitFor({ state: 'hidden' })

	// 3. Tooltip (mode="hint"): hover opens it without taking the focus, Escape closes it, the focus opens it.
	const help = page.getByRole('button', { name: 'Estado: borrador', exact: true })
	const tooltip = page.locator('[role=tooltip]')
	assert.equal(await help.getAttribute('aria-describedby'), await tooltip.getAttribute('id'))
	await filters.focus()
	await help.hover()
	await tooltip.waitFor({ state: 'visible' })
	assert.equal(await focusedText(page), 'Filtrar', 'the tooltip does not take the focus')
	const tip = await rect(tooltip)
	const helpBox = await rect(help)
	assert.ok(tip.bottom <= helpBox.top, 'placement="top" opens above the trigger')
	await page.keyboard.press('Escape')
	await tooltip.waitFor({ state: 'hidden' })
	await page.mouse.move(20, 880)
	await help.focus()
	await tooltip.waitFor({ state: 'visible' })
	await filters.focus()
	await tooltip.waitFor({ state: 'hidden' })

	// 4. The page fits a phone without horizontal scrolling.
	await page.setViewportSize({ width: 390, height: 844 })
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	assert.deepEqual(errors, [])
})

/** WCAG contrast between two computed `rgb()` colors; the second may start a longer value, such as a box-shadow. */
function contrast(first, second) {
	const luminance = (color) => {
		const [red, green, blue] = color
			.match(/[\d.]+/g)
			.slice(0, 3)
			.map((channel) => {
				const value = Number(channel) / 255
				return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
			})
		return 0.2126 * red + 0.7152 * green + 0.0722 * blue
	}
	const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a)
	return (light + 0.05) / (dark + 0.05)
}

test('the active row looks the same in UISelect, UICombobox and UICommandPalette, in both themes, with a ring of 3:1 or more', { timeout: 180_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const look = (row) =>
		row.evaluate((element) => {
			const style = globalThis.getComputedStyle(element)
			let holder = element.parentElement
			while (holder && /^(?:transparent|rgba\(.*, 0\))$/.test(globalThis.getComputedStyle(holder).backgroundColor)) holder = holder.parentElement
			// Every color as rgb(), as it is painted: a color-mix() comes back as oklab(), which contrast() does not read.
			const painted = (value) => {
				const context = globalThis.document.createElement('canvas').getContext('2d')
				context.fillStyle = value
				context.fillRect(0, 0, 1, 1)
				const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
				return `rgb(${red}, ${green}, ${blue})`
			}
			const ring = style.boxShadow.replace(/^[a-z]+\([^)]*\)/, painted)
			return { background: painted(style.backgroundColor), ring, around: painted(globalThis.getComputedStyle(holder).backgroundColor) }
		})
	const setTheme = (page, theme) => page.evaluate((value) => globalThis.document.documentElement.setAttribute('data-theme', value), theme)
	for (const theme of ['light', 'dark']) {
		const { errors, page } = await open(browser, origin, '/components/select')
		await setTheme(page, theme)
		await page.locator('#plan').focus()
		await page.keyboard.press('Enter')
		await page.keyboard.press('ArrowDown')
		const select = await look(page.locator('[data-meeko-select-list] [role="option"][data-active]'))
		await page.keyboard.press('Escape')

		await page.goto(origin + '/components/combobox', { waitUntil: 'networkidle' })
		await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		await setTheme(page, theme)
		await page.getByRole('combobox', { name: 'Temas', exact: true }).click()
		await page.keyboard.press('ArrowDown')
		const combobox = await look(page.locator('[data-meeko-select-list] [role="option"][data-active]'))
		await page.keyboard.press('Escape')

		await page.goto(origin + '/components/command-palette', { waitUntil: 'networkidle' })
		await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		await setTheme(page, theme)
		await page.locator('button:has(+ dialog > div > input[type="search"][role="combobox"])').first().click()
		await page.locator('dialog[open]:has(> div > input[type="search"][role="combobox"]) input').fill('a')
		const palette = await look(page.locator('dialog[open] [role="option"][aria-selected="true"]'))

		assert.notEqual(palette.ring, 'none', theme)
		assert.deepEqual(select, palette, `UISelect, ${theme}`)
		assert.deepEqual(combobox, palette, `UICombobox, ${theme}`)
		// It tells where the keyboard is, so it must stand out from the row and from the list around it.
		for (const surface of [palette.background, palette.around]) {
			const ratio = contrast(palette.ring, surface)
			assert.ok(ratio >= 3, `the ring against ${surface} in ${theme}: ${ratio.toFixed(2)}:1`)
		}
		assert.deepEqual(errors, [])
		await page.close()
	}
})

test('UISelect documents keyboard and mouse choice, search, multiple with max, native form submission and its reset', { timeout: 120_000 }, async (context) => {
	const { browser, origin, output } = await startDemo(context)
	const { errors, page } = await open(browser, origin, '/components/select')
	const sent = page.locator('#select-sent')
	const initial = await sent.innerText()

	// 1. Required: the form does not submit, the select shows its error and takes the focus.
	const plan = page.locator('#plan')
	const send = page.getByRole('button', { name: 'Enviar selección', exact: true })
	assert.equal(await page.getByRole('combobox', { name: 'Plan', exact: true }).count(), 1, 'the <label for> names the trigger')
	await send.click()
	assert.equal(await sent.innerText(), initial)
	assert.equal(await plan.getAttribute('aria-invalid'), 'true')
	await page.getByRole('alert').filter({ hasText: 'Elige un plan para continuar.' }).waitFor()
	assert.equal(await plan.getAttribute('aria-describedby'), 'plan-error')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.id), 'plan')

	// 2. A list of its own: a button with the pattern of a combobox that only selects, and the keyboard of one.
	const chosen = async (select) => (await select.innerText()).trim()
	const planList = page.locator('#' + (await plan.getAttribute('aria-controls')))
	/** The text of the option that `aria-activedescendant` names. */
	const active = async (select) => (await page.locator('#' + (await select.getAttribute('aria-activedescendant'))).innerText()).trim()
	assert.deepEqual(await plan.evaluate((element) => [element.localName, element.getAttribute('role'), element.getAttribute('aria-haspopup'), element.getAttribute('aria-expanded')]), ['button', 'combobox', 'listbox', 'false'])
	assert.equal(await planList.getAttribute('role'), 'listbox')
	assert.equal(await chosen(plan), 'Elige un plan', 'the placeholder')
	await page.keyboard.press('Enter')
	await planList.getByRole('option', { name: 'Personal', exact: true }).waitFor()
	assert.equal(await plan.getAttribute('aria-expanded'), 'true')
	assert.equal(await active(plan), 'Personal', 'without a value, the list opens on its first option')
	await page.keyboard.press('End')
	assert.equal(await active(plan), 'Educación')
	await page.keyboard.press('e')
	assert.equal(await active(plan), 'Equipo', 'typing jumps to the next option that starts with the letter')
	await page.keyboard.press('ArrowUp')
	assert.equal(await active(plan), 'Personal')
	await page.keyboard.press('End')
	await page.screenshot({ path: output + '/select-open.png' })
	await page.keyboard.press('Enter')
	await planList.waitFor({ state: 'hidden' })
	assert.equal(await chosen(plan), 'Educación')
	assert.equal(await plan.getAttribute('aria-expanded'), 'false')
	assert.equal(await plan.getAttribute('aria-invalid'), null, 'a value clears the error')
	assert.equal(await page.getByRole('alert').count(), 0)
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.id), 'plan', 'the focus never left the trigger')
	// And with the mouse. The list is at least as wide as its trigger, below it, aligned to its start.
	await plan.click()
	const option = planList.getByRole('option', { name: 'Empresa', exact: true })
	await option.waitFor()
	assert.equal(await planList.getByRole('option', { name: 'Educación', exact: true }).getAttribute('aria-selected'), 'true')
	assert.equal(await active(plan), 'Educación', 'with a value, the list opens on it')
	await planList.evaluate((element) =>
		Promise.all(
			element
				.closest('[data-meeko-popover]')
				.getAnimations()
				.map((animation) => animation.finished),
		),
	)
	const trigger = await rect(plan)
	const list = await rect(planList, true)
	// Below with the 4 px of its default offset, or above when it does not fit below.
	assert.ok((Math.abs(list.top - trigger.bottom - 4) <= 1 || Math.abs(trigger.top - list.bottom - 4) <= 1) && Math.abs(list.left - trigger.left) <= 1 && list.width >= trigger.width, JSON.stringify({ trigger, list }))
	await option.click()
	await planList.waitFor({ state: 'hidden' })
	assert.equal(await chosen(plan), 'Empresa')
	assert.equal(await plan.getAttribute('aria-expanded'), 'false')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.id), 'plan', 'a choice gives the focus back to the trigger')

	// 3. Search and multiple with max: typing filters without accents, Enter adds, max blocks the rest.
	const topics = page.locator('#topics')
	const topicList = page.locator('#' + (await topics.getAttribute('aria-controls')))
	await topics.click()
	await topics.pressSequentially('diseno')
	await page.waitForFunction(() => [...globalThis.document.querySelectorAll('#' + globalThis.document.getElementById('topics').getAttribute('aria-controls') + ' [role=option]')].map((option) => option.textContent.trim()).join() === 'Diseño')
	await page.keyboard.press('Enter')
	assert.equal(await topics.inputValue(), '')
	await topicList.getByRole('option', { name: 'Accesibilidad', exact: true }).click()
	const blocked = topicList.getByRole('option', { name: 'Pruebas', exact: true })
	assert.equal(await blocked.getAttribute('aria-disabled'), 'true', 'max=2 reached')
	// A forced Playwright click skips hit testing and can press the page behind a moving popover.
	// Dispatch on the disabled row itself to verify that its click handler refuses the third value.
	await blocked.evaluate((option) => option.click())
	assert.equal(await topicList.locator('[aria-selected=true]').count(), 2)
	assert.equal(await topics.getAttribute('aria-expanded'), 'true', 'a multiple select stays open')
	await page.keyboard.press('Escape')
	assert.equal(await topics.getAttribute('aria-expanded'), 'false')
	assert.deepEqual(await page.locator('#select-form [data-meeko-select] > [data-meeko-select-values] [data-meeko-select-value]').allInnerTexts(), ['Diseño', 'Accesibilidad'])

	// 4. The native form submits one hidden input per value.
	await send.click()
	await sent.filter({ hasText: 'plan=' }).waitFor()
	assert.equal(await sent.innerText(), 'Enviado en este ejemplo: plan=Empresa · topics=Diseño · topics=Accesibilidad')

	// The reset of the form takes the select back to the value it was rendered with, and tells the model.
	await page.locator('#select-form').evaluate((form) => form.reset())
	await page.waitForFunction(() => globalThis.document.getElementById('plan').textContent.trim() === 'Elige un plan')
	assert.equal(await page.locator('#select-form input[type="hidden"][name="plan"]').inputValue(), '')
	await send.click()
	assert.equal(await plan.getAttribute('aria-invalid'), 'true', 'and it is required again')
	assert.equal(await sent.innerText(), 'Enviado en este ejemplo: plan=Empresa · topics=Diseño · topics=Accesibilidad', 'nothing new was sent')

	// 5. Objects: groups, a disabled option and typed option and value snippets.
	const owner = page.locator('#owner')
	const ownerList = page.locator('#' + (await owner.getAttribute('aria-controls')))
	await owner.click()
	await ownerList.getByRole('option', { name: /Sofía Ramos/ }).waitFor()
	assert.deepEqual(await ownerList.locator('[data-meeko-select-group-label]').allInnerTexts(), ['Diseño', 'Ingeniería'])
	assert.equal(await ownerList.getByRole('group', { name: 'Diseño', exact: true }).getByRole('option').count(), 2)
	assert.equal(await ownerList.getByRole('option', { name: /Mateo Gil/ }).getAttribute('aria-disabled'), 'true')
	await ownerList.getByRole('option', { name: /Sofía Ramos/ }).click()
	await page.locator('#owner-status', { hasText: 'Sofía Ramos es responsable de ingeniería.' }).waitFor()
	await owner.locator('[data-meeko-select-value]', { hasText: 'Sofía Ramos · Ingeniería' }).waitFor()
	// 6. Clearable: the button appears with a value, is named for assistive technology and empties the select.
	const clear = page.getByRole('button', { name: 'Quitar selección', exact: true })
	assert.equal(await clear.count(), 1)
	await clear.click()
	await page.locator('#owner-status', { hasText: 'Sin responsable asignado.' }).waitFor()
	await owner.locator('[data-meeko-select-placeholder]', { hasText: 'Asigna una persona' }).waitFor()
	assert.equal(await clear.count(), 0, 'nothing left to clear')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.id), 'owner', 'the focus goes back to the trigger')

	await page.setViewportSize({ width: 390, height: 844 })
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	assert.deepEqual(errors, [])
})

test('a long option wraps at the maximum width of the list, which is never narrower than its trigger', { timeout: 120_000 }, async (context) => {
	const { browser, origin, output } = await startDemo(context)
	for (const name of ['select', 'combobox']) {
		const { errors, page } = await open(browser, origin, `/components/${name}`)
		const trigger = page.locator('[data-meeko-select-trigger]').first()
		const list = page.locator('#' + (await trigger.getAttribute('aria-controls')))
		const root = page.locator('[data-meeko-select]').first()
		const maximum = await page.evaluate(() => Number.parseFloat(globalThis.getComputedStyle(globalThis.document.documentElement).fontSize) * 24)
		await root.evaluate((element) => (element.style.width = '160px'))
		await trigger.click()
		const option = list.getByRole('option').first()
		await option.waitFor()
		const line = (await rect(option)).bottom - (await rect(option)).top
		await option.evaluate((element) => element.prepend('Una opción con un nombre muy largo '.repeat(8)))
		const long = await rect(list, true)
		const wrapped = await rect(option)
		assert.equal(long.width, maximum, `${name}: the list stops at its maximum`)
		assert.ok(wrapped.bottom - wrapped.top > line && wrapped.right <= long.right, `${name}: the text wraps inside the list`)
		await page.screenshot({ path: `${output}/${name}-long-option.png` })
		// A trigger wider than the maximum: the list keeps up with it.
		await root.evaluate((element) => (element.style.width = '600px'))
		assert.equal((await rect(list, true)).width, (await rect(trigger)).width, `${name}: as wide as its trigger`)
		assert.deepEqual(errors, [])
		await page.close()
	}
})

test('a closed UISelect or UICombobox sends no options in its HTML and builds them when it opens with the keyboard', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	// The SSR of a closed list: the listbox that aria-controls names, empty. A page with long lists sent and
	// hydrated every option of every closed one (hundreds of KB of `role="option"` rows).
	const html = await (await fetch(origin + '/components/select')).text()
	const controls = /<input[^>]*\bid="topics"[^>]*>/.exec(html)?.[0].match(/aria-controls="([^"]+)"/)?.[1]
	assert.ok(controls, 'the trigger names its listbox')
	// Only the hydration markers of the `if` that holds the options.
	assert.match(html, new RegExp(`<div[^>]*\\bid="${controls}"[^>]*>(?:\\s|<!--[^>]*-->)*</div>`), 'the listbox is there, without options')
	assert.equal((html.match(/role="option"/g) ?? []).length, 0, 'no option of a closed select or combobox in the HTML')
	// The same for <UISelect>, whose trigger is a button that opens its popover without a script.
	const planTrigger = /<button[^>]*\bid="plan"[^>]*>/.exec(html)?.[0]
	const planControls = planTrigger?.match(/aria-controls="([^"]+)"/)?.[1]
	assert.ok(planControls, 'the trigger of the select names its listbox')
	assert.match(html, new RegExp(`<div[^>]*\\bid="${planControls}"[^>]*>(?:\\s|<!--[^>]*-->)*</div>`), 'the listbox of the select is there, without options')
	assert.match(html, new RegExp(`<span[^>]*\\bid="${planTrigger.match(/popovertarget="([^"]+)"/)?.[1]}"[^>]*\\bpopover="auto"`), 'popovertarget names the popover of the list')
	assert.doesNotMatch(html, /<select\b|<option\b|selectedcontent/, 'no native select in the page')

	const { errors, page } = await open(browser, origin, '/components/select')
	const topics = page.locator('#topics')
	const list = page.locator('#' + controls)
	assert.equal(await list.locator('[role="option"]').count(), 0, 'still none after hydration')
	assert.equal(await topics.getAttribute('aria-expanded'), 'false')
	assert.equal(await topics.getAttribute('aria-activedescendant'), null)
	// The keyboard opens it: the options arrive with the opening, and the active one exists.
	await topics.focus()
	await page.keyboard.press('ArrowDown')
	await list.locator('[role="option"]').first().waitFor()
	assert.equal(await topics.getAttribute('aria-expanded'), 'true')
	const active = await topics.getAttribute('aria-activedescendant')
	assert.ok(active, 'an active option')
	assert.equal(await page.locator('#' + active).getAttribute('role'), 'option')
	await page.keyboard.press('ArrowDown')
	const next = await topics.getAttribute('aria-activedescendant')
	assert.notEqual(next, active, 'the arrows move the active option')
	const label = (await page.locator('#' + next).innerText()).trim()
	await page.keyboard.press('Enter')
	await page.keyboard.press('Escape')
	assert.equal(await topics.getAttribute('aria-expanded'), 'false')
	// The chosen value is in the trigger and in the form; the options stay for the next opening.
	assert.deepEqual(await page.locator('#select-form [data-meeko-select] > [data-meeko-select-values] [data-meeko-select-value]').allInnerTexts(), [label])
	assert.equal(await page.locator('#select-form input[type="hidden"][name="topics"]').count(), 1)
	assert.ok((await list.locator('[role="option"]').count()) > 1)
	// <UISelect>: none until it opens, and they stay after it closes.
	const plan = page.locator('#plan')
	const planList = page.locator('#' + planControls)
	assert.equal(await planList.locator('[role="option"]').count(), 0)
	await plan.focus()
	await page.keyboard.press('ArrowDown')
	await planList.locator('[role="option"]').first().waitFor()
	assert.equal(await page.locator('#' + (await plan.getAttribute('aria-activedescendant'))).getAttribute('role'), 'option')
	await page.keyboard.press('Escape')
	await planList.waitFor({ state: 'hidden' })
	assert.equal(await planList.locator('[role="option"]').count(), 4)
	assert.deepEqual(errors, [])

	// Without JavaScript the trigger still opens its popover, which paints nothing while it has no options,
	// and the form sends the value of the server.
	const ssr = await browser.newPage({ javaScriptEnabled: false })
	await ssr.goto(origin + '/components/select')
	const popover = ssr.locator('#' + (await ssr.locator('#plan').getAttribute('popovertarget')))
	assert.equal(await popover.evaluate((element) => element.matches(':popover-open')), false)
	await ssr.locator('#plan').click()
	assert.equal(await popover.evaluate((element) => element.matches(':popover-open')), true, 'the declarative popover opens')
	assert.equal(await popover.evaluate((element) => globalThis.getComputedStyle(element).display), 'none', 'an empty list paints no box')
	assert.equal(await ssr.locator('#select-form').evaluate((form) => new globalThis.FormData(form).get('plan')), '')
	await ssr.close()
})

test('UIThemeToggle cycles with the keyboard, moves a radio group with the arrows and works without JavaScript', { timeout: 120_000 }, async (context) => {
	const { browser, origin, output } = await startDemo(context)
	const { errors, page } = await open(browser, origin, '/components/theme-toggle')
	const theme = () => page.evaluate(() => globalThis.document.documentElement.dataset.themeChoice)
	const applied = () => page.evaluate(() => globalThis.document.documentElement.dataset.theme)
	const cycle = page.locator('#theme-cycle button')
	const radios = page.locator('#theme-select [role=radio]')
	const checked = () => page.locator('#theme-select [role=radio][aria-checked=true]').innerText()
	await page.evaluate(() => {
		globalThis.themeToggleMarker = 'retained'
	})

	// 1. Cycle mode: Enter moves to the next choice at once, and the accessible name follows it.
	assert.equal(await theme(), 'dark')
	assert.equal(await applied(), 'dark')
	assert.equal(await cycle.getAttribute('aria-label'), 'Tema: oscuro. Cambiar a sistema')
	await cycle.focus()
	await page.keyboard.press('Enter')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'system')
	assert.equal(await cycle.getAttribute('aria-label'), 'Tema: sistema. Cambiar a claro')
	assert.equal(await applied(), 'light', 'system follows prefers-color-scheme')
	await page.getByRole('status').filter({ hasText: 'Elección: sistema.' }).waitFor()
	await page.keyboard.press('Space')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'light')
	assert.equal(await cycle.getAttribute('aria-label'), 'Tema: claro. Cambiar a oscuro')
	assert.equal(await page.evaluate(() => globalThis.themeToggleMarker), 'retained', 'no navigation with JavaScript')

	// 2. Select mode: one radio in the tab order; the arrows, Home and End move the focus and the choice.
	assert.equal(await page.locator('#theme-select').getByRole('radiogroup', { name: 'Tema', exact: true }).count(), 1)
	assert.equal(await checked(), 'Claro', 'both toggles share the preference')
	assert.deepEqual(await radios.evaluateAll((elements) => elements.map((element) => element.tabIndex)), [0, -1, -1])
	await page.locator('#theme-select [role=radio][aria-checked=true]').focus()
	await page.keyboard.press('ArrowRight')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'dark')
	assert.equal(await focusedText(page), 'Oscuro')
	assert.equal(await checked(), 'Oscuro')
	await page.keyboard.press('End')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'system')
	assert.equal(await focusedText(page), 'Sistema')
	await page.keyboard.press('ArrowRight')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'light')
	assert.equal(await focusedText(page), 'Claro', 'the arrows wrap around')
	await page.keyboard.press('ArrowLeft')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'system')
	await page.keyboard.press('Home')
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.themeChoice === 'light')
	assert.deepEqual(await radios.evaluateAll((elements) => elements.map((element) => element.tabIndex)), [0, -1, -1])
	assert.equal(await cycle.getAttribute('aria-label'), 'Tema: claro. Cambiar a oscuro')
	// Icons: each radio keeps its name, a square button is as wide as it is tall, and the icons do not change the keyboard.
	assert.deepEqual(await page.locator('#theme-icons [role=radio]').evaluateAll((elements) => elements.map((element) => [element.getAttribute('aria-label'), element.innerText, element.querySelectorAll('svg').length])), [
		['Claro', '', 1],
		['Oscuro', '', 1],
		['Sistema', '', 1],
	])
	const square = await page.locator('#theme-ghost button').boundingBox()
	assert.equal(square.width, square.height)
	await page.screenshot({ path: output + '/theme-toggle.png' })
	assert.deepEqual(errors, [])

	// 3. Without JavaScript the form posts the choice and the server comes back to the same page.
	const ssr = await browser.newPage({ javaScriptEnabled: false })
	await ssr.goto(origin + '/components/theme-toggle')
	await Promise.all([ssr.waitForResponse((response) => response.url().endsWith('/_meeko/theme')), ssr.locator('#theme-select [role=radio]', { hasText: 'Claro' }).click()])
	await ssr.waitForLoadState()
	assert.equal(new URL(ssr.url()).pathname, '/components/theme-toggle', 'the server comes back to the same page')
	assert.equal(await ssr.locator('#theme-select [role=radio][aria-checked=true]').innerText(), 'Claro')
	assert.equal((await ssr.context().cookies()).find((cookie) => cookie.name === 'meeko-theme')?.value, 'light')
})
