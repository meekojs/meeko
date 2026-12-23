import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

declare global {
	var uiDocumentMarker: string | undefined
}

/** Spanish interface texts of the shell and of this site that an /en/ page must never contain. */
const spanishInterface = ['Saltar al contenido', 'Buscar en la guía', 'Filtrar documentación', 'Ecosistema', 'Documentación', 'Menú', 'Paquete de Meeko', 'Licencia MIT', 'Destacado', 'No hay coincidencias', 'Copiar', 'Ejemplo .meeko', 'Propiedades', 'Tipo / valor inicial', 'Descripción', '¿Te sirvió', 'Añadir un comentario', 'Cerrar aviso', 'Cerrar modal', 'Cambiar tema', 'Tema:', 'Claro', 'Oscuro', 'Sistema', 'Idioma', 'Seguir en', 'Primeros pasos', 'Componentes', 'Integración con Meeko', 'Esta página no existe', 'Ver componentes', 'Quitar selección', 'Sin resultados', 'No hay datos']

/** Every page of the navigation, guides and components, read from the literal that builds the sidebar, plus the sample project of the transitions. */
const navigation = readFileSync(new URL('../app/utils/navigation.ts', import.meta.url), 'utf8')
const guides = [...[...navigation.matchAll(/href: '([^']+)'/g)].flatMap((match) => match[1] ?? []), '/transitions/project']

async function freePort() {
	const socket = createServer().listen(0, '127.0.0.1')
	await once(socket, 'listening')
	const address = socket.address()
	assert.ok(address && typeof address === 'object', 'a TCP address')
	const port = address.port
	await new Promise((done) => socket.close(done))
	return port
}

test('the English UI documentation has an English interface, hreflang, a switcher, /en links, an English 404 and sitemap', { timeout: 180_000 }, async (context) => {
	const port = await freePort()
	const root = fileURLToPath(new URL('../', import.meta.url))
	const output = fileURLToPath(new URL('../.meeko/screenshots/', import.meta.url))
	await mkdir(output, { recursive: true })
	const server = spawn('bun', ['.meeko/output/bun/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), MEEKO_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
	context.after(() => server.kill())
	let logs = ''
	server.stdout.on('data', (chunk) => {
		logs += chunk
	})
	server.stderr.on('data', (chunk) => {
		logs += chunk
	})
	const origin = `http://127.0.0.1:${port}`
	const started = Date.now()
	for (;;) {
		if (server.exitCode !== null || Date.now() - started > 30_000) throw new Error(logs)
		try {
			if ((await fetch(origin)).ok) break
		} catch {
			/* The server is starting. */
		}
		await new Promise((done) => setTimeout(done, 50))
	}
	const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })
	context.after(() => browser.close())
	// A Spanish reader on the English site: the shell suggests Spanish, without redirecting.
	const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'es-ES' })
	const warnings: string[] = []
	page.on('console', (message) => {
		if (/\[meeko:i18n\]/.test(message.text())) warnings.push(message.text())
	})
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	// Crepe weighs 347 KB: only the guide of the editor may download it.
	const editorAssets: string[] = []
	page.on('request', (request) => {
		if (/\/(?:crepe|MarkdownEditor)-[^/]*$/.test(new URL(request.url()).pathname)) editorAssets.push(request.url())
	})
	// Visible text without code blocks, documented default values or content in another language, plus
	// accessible and placeholder texts.
	const interfaceTexts = () =>
		page.evaluate(() => {
			const body = globalThis.document.body.cloneNode(true) as HTMLElement
			for (const element of body.querySelectorAll('pre, code, .api-default, [lang]:not([lang="en"])')) element.remove()
			const attributes = [...globalThis.document.querySelectorAll('[aria-label], [placeholder], [title]')].filter((element) => !element.closest('[lang]:not([lang="en"])')).flatMap((element) => ['aria-label', 'placeholder', 'title'].map((name) => element.getAttribute(name) ?? ''))
			return [body.innerText, ...attributes].join('\n')
		})
	for (const guide of guides) {
		const route = guide === '/' ? '/en' : '/en' + guide
		const response = await page.goto(origin + route, { waitUntil: 'networkidle' })
		assert.equal(response?.status(), 200, route)
		assert.equal(await page.locator('html').getAttribute('lang'), 'en', route)
		assert.equal(await page.locator('main h1').count(), 1, route)
		assert.match(await page.title(), / · Meeko UI$/, route)
		// The examples are highlighted at build time; only the demos of UICodeBlock itself stay in plain text. A
		// UICodeBlock is the only <figure> of the site.
		assert.equal(await page.locator('figure:has(pre:not(.shiki))').count(), guide === '/components/code-block' ? 4 : 0, route)
		const texts = await interfaceTexts()
		for (const spanish of spanishInterface) assert.ok(!texts.includes(spanish), `${route} shows the Spanish interface text «${spanish}»`)
		// The copiable examples speak English too: no accents of Spanish, nor its usual words. Español names a language, the others are people, and the sample of UILocaleSuggestion suggests Spanish to an English reader.
		const code = (await page.locator('figure pre').allInnerTexts())
			.join('\n')
			.replaceAll('Español', '')
			.replaceAll(/Lucía Martín|Ana Pérez|Luis Gómez|Esta página también está en español\.|Leer esta página en español/g, '')
		assert.doesNotMatch(code, /[áíóúñ¿¡]|\b(?:Guardar|Cambios|Cancelar|Eliminar|Abrir|Cerrar|Proyectos?|Tu|Sin|Con|Para|Enlace|Contenido|Guía)\b/, route)
		// Every page has its English prose: no untranslated notice and no Spanish prose marked as such.
		assert.equal(await page.locator('.docs-untranslated').count(), 0, route)
		assert.equal(await page.locator('.docs-page[lang]').count(), 0, route)
		assert.deepEqual(
			await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links: HTMLLinkElement[]) => links.map((link) => `${link.getAttribute('hreflang')} ${link.href}`)),
			['es', 'en', 'x-default'].map((hreflang) => `${hreflang} https://ui.meekojs.com${hreflang === 'en' ? route : guide}`),
			route,
		)
		const internal = await page.locator('a[href^="/"]:not([hreflang])').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
		for (const href of internal) assert.match(href ?? '', /^\/en(\/|$|\?|#)/, `${route} links to ${href}`)
	}
	await page.goto(origin + '/en/components/button', { waitUntil: 'networkidle' })
	const switcher = page.getByRole('navigation', { name: 'Language', exact: true })
	assert.deepEqual(await switcher.getByRole('link').evaluateAll((links) => links.map((link) => [link.getAttribute('href'), link.getAttribute('hreflang'), link.getAttribute('lang'), link.getAttribute('aria-current')])), [
		['/components/button', 'es', 'es', null],
		['/en/components/button', 'en', 'en', 'page'],
	])
	// The suggestion floats over the page and speaks the suggested language.
	const suggestion = page.getByRole('complementary', { name: 'Sugerencia de idioma', exact: true })
	await suggestion.waitFor()
	assert.equal(await suggestion.getByRole('status').innerText(), 'Esta página también está en español.')
	assert.equal(await suggestion.getByRole('link', { name: 'Leer esta página en español', exact: true }).getAttribute('href'), '/components/button')
	assert.equal(await suggestion.evaluate((element) => globalThis.getComputedStyle(element).position), 'fixed')
	await page.screenshot({ path: output + '/en-button-desktop.png' })
	// On a phone it covers one row, with both choices at hand and the message for a screen reader.
	await page.setViewportSize({ width: 390, height: 844 })
	const phone = await suggestion.evaluate((element) => {
		const inside = (node: Element) => {
			const box = node.getBoundingClientRect()
			return box.top >= 0 && box.bottom <= globalThis.innerHeight && box.left >= 0 && box.right <= globalThis.innerWidth
		}
		const box = element.getBoundingClientRect()
		return { height: box.height, actions: [...element.querySelectorAll('a, button')].map((action): [boolean, number] => [inside(action), action.getBoundingClientRect().top]) }
	})
	assert.ok(phone.height <= 72, `the suggestion is ${phone.height}px tall on a phone`)
	assert.equal(phone.actions.length, 2)
	assert.ok(
		phone.actions.every(([inside]) => inside),
		'both choices are on the screen',
	)
	assert.equal(phone.actions[0]?.[1], phone.actions[1]?.[1], 'both choices are in one row')
	assert.equal(await suggestion.getByRole('status').textContent(), 'Esta página también está en español.')
	await page.screenshot({ path: output + '/en-button-phone.png' })
	await page.setViewportSize({ width: 1440, height: 1000 })
	await suggestion.getByRole('button', { name: 'Stay in English', exact: true }).click()
	await suggestion.waitFor({ state: 'detached' })
	await page.reload({ waitUntil: 'networkidle' })
	assert.equal(await suggestion.count(), 0, 'a remembered choice hides the suggestion')
	assert.match((await page.getByRole('banner').locator('[data-meeko-theme-toggle] button').getAttribute('aria-label')) ?? '', /^Theme: \w+\. Switch to \w+$/)
	// Same-locale navigation stays in the document and in English.
	await page.evaluate(() => {
		globalThis.uiDocumentMarker = 'same-locale'
	})
	await page.locator('#docs-navigation').getByRole('link', { name: 'Select', exact: true }).click()
	await page.waitForURL(origin + '/en/components/select')
	await page.getByRole('heading', { name: 'Select', level: 1 }).waitFor()
	assert.equal(await page.evaluate(() => globalThis.uiDocumentMarker), 'same-locale')
	assert.equal(await page.locator('#docs-navigation a[aria-current="page"]').getAttribute('href'), '/en/components/select')
	// The Spanish version of a page from the switcher is a full navigation that remembers the choice.
	await page.getByRole('navigation', { name: 'Language', exact: true }).getByRole('link', { name: 'Español', exact: true }).click()
	await page.waitForURL(origin + '/components/select')
	assert.equal(await page.locator('html').getAttribute('lang'), 'es')
	assert.match(await page.evaluate(() => globalThis.document.cookie), /meeko-locale=es/)
	assert.equal(await page.getByRole('navigation', { name: 'Idioma', exact: true }).getByRole('link', { name: 'English', exact: true }).getAttribute('href'), '/en/components/select')
	// The 404 page of an English URL is English.
	const missing = await page.goto(origin + '/en/does-not-exist')
	assert.equal(missing?.status(), 404)
	assert.equal(await page.locator('html').getAttribute('lang'), 'en')
	assert.equal(await page.getByRole('heading', { name: 'This page does not exist', level: 1 }).count(), 1)
	assert.equal(await page.title(), 'This page does not exist · Meeko UI')
	assert.equal(await page.getByRole('link', { name: 'See components', exact: true }).getAttribute('href'), '/en/components')
	// The components bring their own texts: English pages pass none of them, also in dynamic states.
	await page.goto(origin + '/en/components/table', { waitUntil: 'networkidle' })
	assert.equal(await page.getByRole('table', { name: 'Empty table', exact: true }).getByRole('cell').innerText(), 'No data.')
	// The page of UICombobox documents the same default text that the component shows.
	await page.goto(origin + '/en/components/combobox', { waitUntil: 'networkidle' })
	assert.equal(await page.getByText('Sin resultados').count(), 0, 'the English page does not quote the Spanish default')
	assert.equal(await page.locator('code', { hasText: /^No results$/ }).count(), 1)
	await page.goto(origin + '/en/components/select', { waitUntil: 'networkidle' })
	assert.equal(await page.getByText('Sin resultados').count(), 0, 'the English page does not quote the Spanish default')
	await page.locator('#topics').fill('zzzz')
	assert.equal(await page.locator('[data-meeko-popover]:popover-open [data-meeko-select-empty]').innerText(), 'No results')
	await page.keyboard.press('Escape')
	const owner = page.locator('#owner')
	await owner.click()
	// The list of a <UISelect> is its own: its options are elements of the page, created when it opens.
	const option = page.locator('[data-meeko-popover]:popover-open [role="option"]:not([aria-disabled="true"])').first()
	await option.waitFor()
	// By keyboard: a click can land on what is under the list while it settles in place.
	const id = await option.getAttribute('id')
	for (let step = 0; (await owner.getAttribute('aria-activedescendant')) !== id; step++) {
		assert.ok(step < 5, 'the first option never became the active one of #owner')
		await page.keyboard.press('ArrowDown')
	}
	await page.keyboard.press('Enter')
	await option.waitFor({ state: 'hidden' })
	assert.equal(await page.getByRole('button', { name: 'Clear selection', exact: true }).count(), 1)
	await page.goto(origin + '/en/components/modal', { waitUntil: 'networkidle' })
	// The close button of a <UIModal>, the last child of its dialog: the dialog of the command palette has no title, and the one of a drawer holds its own button in its heading.
	const closeButtons = page.locator('dialog[aria-labelledby] > button')
	assert.deepEqual(await closeButtons.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))), ['Close modal'], 'the declarative modal, after hydration')
	await page.getByRole('button', { name: 'Open confirmation', exact: true }).click()
	// A modal opened by name, mounted later under UIApp, reads the same locale.
	const confirm = page.getByRole('dialog', { name: 'Confirm action', exact: true })
	await confirm.getByRole('button', { name: 'Close modal', exact: true }).waitFor()
	await page.keyboard.press('Escape')
	await confirm.waitFor({ state: 'detached' })
	await page.goto(origin + '/en/components/theme-toggle', { waitUntil: 'networkidle' })
	assert.match((await page.locator('#theme-cycle button').getAttribute('aria-label')) ?? '', /^Theme: (light|dark|system)\. Switch to (light|dark|system)$/)
	assert.deepEqual(await page.locator('#theme-select').getByRole('radiogroup', { name: 'Theme', exact: true }).getByRole('radio').allInnerTexts(), ['Light', 'Dark', 'System'])
	// UILinkCard to: localized, and a navigation of the client that keeps the document.
	await page.goto(origin + '/en/components/link-card', { waitUntil: 'networkidle' })
	// A UILinkCard is the link whose title is a <strong>.
	const card = page.locator('main a:has(> strong)')
	assert.equal(await card.getAttribute('href'), '/en/theming')
	await page.evaluate(() => {
		globalThis.uiDocumentMarker = 'card'
	})
	await card.click()
	await page.waitForURL(origin + '/en/theming')
	assert.equal(await page.evaluate(() => globalThis.uiDocumentMarker), 'card')
	// The Spanish versions keep the Spanish texts and the route without a prefix.
	await page.goto(origin + '/components/table', { waitUntil: 'networkidle' })
	assert.equal(await page.getByRole('table', { name: 'Tabla vacía', exact: true }).getByRole('cell').innerText(), 'No hay datos.')
	await page.goto(origin + '/components/link-card', { waitUntil: 'networkidle' })
	assert.equal(await page.locator('main a:has(> strong)').getAttribute('href'), '/theming')
	// The guides of the new components: their demos work, in English, in both directions of each control.
	await page.goto(origin + '/en/components/checkbox', { waitUntil: 'networkidle' })
	// The first one of the page: the second, in the invalid state, has the same name.
	const accepted = page.getByRole('checkbox', { name: /I accept the terms/ }).first()
	await accepted.check()
	await page.locator('#checkbox-status', { hasText: 'Terms accepted.' }).waitFor()
	await accepted.uncheck()
	await page.locator('#checkbox-status', { hasText: 'Terms not accepted.' }).waitFor()
	await page.goto(origin + '/en/components/switch', { waitUntil: 'networkidle' })
	await page.getByRole('switch', { name: 'Notifications', exact: true }).uncheck()
	await page.locator('#switch-status', { hasText: 'Notifications off.' }).waitFor()
	await page.getByRole('switch', { name: 'Notifications', exact: true }).check()
	await page.locator('#switch-status', { hasText: 'Notifications on.' }).waitFor()
	await page.goto(origin + '/en/components/slider', { waitUntil: 'networkidle' })
	await page.getByRole('slider', { name: 'Volume', exact: true }).press('End')
	await page.locator('#slider-status', { hasText: 'Volume: 100' }).waitFor()
	await page.goto(origin + '/en/components/toast', { waitUntil: 'networkidle' })
	await page.getByRole('button', { name: 'Notify the save', exact: true }).click()
	// The host of the toasts is a manual popover and a polite live region.
	await page.locator('[popover="manual"][aria-live="polite"]').getByText('Changes saved', { exact: true }).waitFor()
	await page.getByRole('button', { name: 'Close all', exact: true }).click()
	await page.goto(origin + '/en/components/alert', { waitUntil: 'networkidle' })
	await page.getByRole('button', { name: 'Dismiss notification', exact: true }).first().click()
	await page.getByRole('button', { name: 'Show the notice again', exact: true }).waitFor()
	await page.goto(origin + '/en/components/drawer', { waitUntil: 'networkidle' })
	await page.getByRole('button', { name: 'Open filters', exact: true }).click()
	const drawer = page.getByRole('dialog', { name: 'Filters', exact: true })
	await drawer.waitFor()
	await drawer.getByRole('button', { name: 'Apply', exact: true }).click()
	await drawer.waitFor({ state: 'hidden' })
	await page.goto(origin + '/en/components/command-palette', { waitUntil: 'networkidle' })
	await page.getByRole('button', { name: 'Search this page', exact: true }).click()
	await page.getByRole('dialog', { name: 'Search this page', exact: true }).getByRole('combobox').fill('tooltip')
	assert.equal(
		await page
			.getByRole('option')
			.allInnerTexts()
			.then((rows) => rows.join()),
		'UITooltip',
	)
	await page.keyboard.press('Escape')
	await page.goto(origin + '/en/components/tabs', { waitUntil: 'networkidle' })
	// The page has several sets of tabs, with a Team tab in more than one: the first set.
	await page.getByRole('tab', { name: 'Team', exact: true }).first().click()
	await page.getByRole('tabpanel', { name: 'Team', exact: true }).first().waitFor()
	await page.goto(origin + '/en/components/locale-suggestion', { waitUntil: 'networkidle' })
	// The suggestion of the shell floats in the same place as the sample: close it first.
	const shellSuggestion = page.getByRole('complementary', { name: 'Sugerencia de idioma', exact: true })
	await shellSuggestion.getByRole('button', { name: 'Stay in English', exact: true }).click()
	await shellSuggestion.waitFor({ state: 'detached' })
	await page.getByRole('button', { name: 'Show the suggestion', exact: true }).click()
	const sample = page.getByRole('complementary', { name: 'Sample suggestion', exact: true })
	await sample.getByRole('button', { name: 'Stay in English', exact: true }).click()
	await sample.waitFor({ state: 'detached' })
	editorAssets.length = 0
	await page.goto(origin + '/en/components/button', { waitUntil: 'networkidle' })
	assert.deepEqual(editorAssets, [], 'a page without the editor downloads none of it')
	await page.goto(origin + '/en/components/markdown-editor', { waitUntil: 'networkidle' })
	await page.locator('.milkdown').first().waitFor()
	assert.ok(editorAssets.length > 0, 'the guide of the editor downloads it')
	// Mobile: the switcher stays in the header without horizontal scroll; the menu is English.
	await page.setViewportSize({ width: 360, height: 780 })
	await page.goto(origin + '/en/components/modal', { waitUntil: 'networkidle' })
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	assert.equal(await page.getByRole('navigation', { name: 'Language', exact: true }).isVisible(), true)
	await page.getByRole('button', { name: 'Contents', exact: true }).click()
	await page.getByRole('searchbox', { name: 'Search the guide', exact: true }).fill('table')
	await page.getByRole('navigation', { name: 'UI documentation', exact: true }).getByRole('link', { name: 'Table', exact: true }).click()
	await page.waitForURL(origin + '/en/components/table')
	await page.screenshot({ path: output + '/en-table-mobile.png' })
	// Without JavaScript the server already renders English links and texts.
	const ssr = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
	await ssr.goto(origin + '/en/installation')
	assert.equal(await ssr.getByRole('link', { name: 'all components', exact: true }).getAttribute('href'), '/en/components')
	assert.equal(await ssr.getByRole('link', { name: 'Skip to content', exact: true }).count(), 1)
	// The same texts the hydrated pages above show: SSR and the client choose the same ones.
	await ssr.goto(origin + '/en/components/table')
	assert.equal(await ssr.locator('td[colspan]').first().innerText(), 'No data.')
	await ssr.goto(origin + '/en/components/modal')
	assert.equal(await ssr.locator('dialog[aria-labelledby] > button').first().getAttribute('aria-label'), 'Close modal')
	await ssr.goto(origin + '/en/components/theme-toggle')
	assert.equal(await ssr.locator('#theme-select [role="radiogroup"]').getAttribute('aria-label'), 'Theme')
	assert.equal(await ssr.locator('#theme-cycle button').getAttribute('aria-label'), 'Change theme')
	await ssr.goto(origin + '/en/components/link-card')
	assert.equal(await ssr.locator('main a:has(> strong)').getAttribute('href'), '/en/theming')
	await ssr.close()
	const sitemap = await (await fetch(origin + '/sitemap.xml')).text()
	assert.match(sitemap, /<loc>https:\/\/ui\.meekojs\.com\/en\/components\/button<\/loc>/)
	assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="en" href="https:\/\/ui\.meekojs\.com\/en\/components\/button"\s*\/>/)
	assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/ui\.meekojs\.com\/components\/button"\s*\/>/)
	assert.deepEqual(warnings, [])
	assert.deepEqual(errors, [])
})
