import type { Page } from 'playwright-core'

import { launchBrowser, startApp, withPage } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

declare global {
	var i18nDocumentMarker: string | undefined
}

/** Opens the menu of a <UILocaleSwitcher> of three languages, with the keyboard: it does not move under a click. */
async function openLanguages(page: Page, label: string) {
	await page.getByRole('button', { name: new RegExp(`^${label}:`) }).press('Enter')
	const menu = page.getByRole('menu', { name: label, exact: true })
	await menu.waitFor()
	return menu
}

test('production i18n documentation renders guides, translates, switches locale and supports RTL, mobile and no JavaScript', { timeout: 120_000 }, async () => {
	const output = fileURLToPath(new URL('../.meeko/screenshots/', import.meta.url))
	await mkdir(output, { recursive: true })
	await using app = await startApp({ root })
	const { origin } = app
	await using browser = await launchBrowser()
	// The unknown URLs below answer 404 on purpose, and Chrome logs each of them.
	const options = { label: 'i18n-site', timeout: 120_000, allowErrors: [/status of 404 .*\/(?:es|ar|fr)\/(?:playground|routing)\)$/], context: { viewport: { width: 1440, height: 1000 }, locale: 'en-US' } }
	// An English browser: the Spanish pages suggest English, without redirecting.
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			const guides = ['/', '/installation', '/messages', '/plurals', '/formatting', '/routing', '/namespaces', '/rtl', '/api', '/validation', '/playground']
			for (const route of [...guides, ...guides.map((guide) => (guide === '/' ? '/en' : '/en' + guide)), '/ar/playground']) {
				const response = await goto(origin + route)
				assert.equal(response?.status(), 200, route)
				assert.equal(await page.locator('main h1').count(), 1, route)
				assert.match(await page.title(), / · Meeko i18n$/, route)
				assert.equal(await page.locator('.ui-code-block:not(:has([style*="--shiki"]))').count(), 0, route)
				assert.ok(await page.locator('meta[name="description"]').getAttribute('content'), route)
			}
			await goto(origin + '/installation')
			await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
			await page
				.getByRole('button', { name: /^Copiar (?!el enlace)/ })
				.first()
				.click()
			await page.getByRole('status').filter({ hasText: 'Copiado' }).waitFor()
			assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'pnpm add @meekojs/i18n')
			await goto(origin, { waitUntil: 'networkidle' })
			await page.getByRole('textbox', { name: 'Tu nombre', exact: true }).fill('Ada')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="greeting"]')?.textContent?.trim() === 'Hola Ada')
			await page.screenshot({ path: output + '/home-desktop.png', fullPage: true })
			// The four cards of the home: no card alone in its row, at any width.
			for (const width of [390, 1024, 1440, 1920, 2560, 3840]) {
				await page.setViewportSize({ width, height: 1000 })
				const rows = await page.locator('.docs-grid').evaluate((grid) => {
					const tops: Record<number, number> = {}
					for (const card of grid.children) {
						const top = Math.round(card.getBoundingClientRect().top)
						tops[top] = (tops[top] ?? 0) + 1
					}
					return Object.values(tops)
				})
				assert.ok(['1,1,1,1', '2,2'].includes(rows.join()), `the cards at ${width}: ${rows.join('+')}`)
				assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), `no horizontal scroll at ${width}`)
			}
			await page.setViewportSize({ width: 1440, height: 1000 })
			// The generated /en and /ar routes reuse the pages; each localized page declares its versions.
			const alternates = async () => page.locator('link[rel="alternate"][hreflang]').evaluateAll((links: HTMLLinkElement[]) => links.map((link) => `${link.getAttribute('hreflang')} ${new URL(link.href).pathname}`))
			await goto(origin + '/routing')
			assert.equal(await page.locator('html').getAttribute('lang'), 'es')
			assert.deepEqual(await alternates(), ['es /routing', 'en /en/routing', 'x-default /routing'])
			await goto(origin + '/en/routing')
			assert.equal(await page.locator('html').getAttribute('lang'), 'en')
			assert.deepEqual(await alternates(), ['es /routing', 'en /en/routing', 'x-default /routing'])
			for (const route of ['/es/playground', '/ar/routing']) assert.equal((await goto(origin + route))?.status(), 404, route)
			// The locale suggestion comes from the browser languages and never redirects.
			await goto(origin + '/playground?tab=demo#messages', { waitUntil: 'networkidle' })
			assert.equal(new URL(page.url()).pathname, '/playground')
			assert.deepEqual(await alternates(), ['es /playground', 'en /en/playground', 'ar /ar/playground', 'x-default /playground'])
			// The shell offers it in the suggested language, floating over the page (no layout shift).
			const suggestion = page.getByRole('region', { name: 'Language suggestion', exact: true })
			await suggestion.waitFor()
			assert.equal(await suggestion.getByRole('link', { name: 'Read this page in English', exact: true }).getAttribute('href'), '/en/playground?tab=demo#messages')
			assert.equal(await suggestion.evaluate((element) => globalThis.getComputedStyle(element).position), 'fixed')
			await suggestion.getByRole('button', { name: 'Seguir en español', exact: true }).click()
			await suggestion.waitFor({ state: 'detached' })
			await page.reload({ waitUntil: 'networkidle' })
			assert.equal(await suggestion.count(), 0, 'a remembered choice hides the suggestion')
			const lab = await openLanguages(page, 'Idioma del ejemplo')
			assert.equal(await lab.getByRole('menuitem', { name: 'Español', exact: true }).getAttribute('aria-current'), 'true')
			await page.keyboard.press('Escape')
			// The shell's language switcher keeps the page, its query and its fragment.
			const switcher = await openLanguages(page, 'Idioma')
			assert.deepEqual(await switcher.getByRole('menuitem').evaluateAll((links) => links.map((link) => [link.getAttribute('hreflang'), link.getAttribute('href'), link.getAttribute('aria-current')])), [
				['es', '/playground?tab=demo#messages', 'true'],
				['en', '/en/playground?tab=demo#messages', null],
				['ar', '/ar/playground?tab=demo#messages', null],
			])
			await page.keyboard.press('Escape')
			await page.evaluate(() => {
				globalThis.i18nDocumentMarker = 'before-switch'
			})
			await (await openLanguages(page, 'Idioma del ejemplo')).getByRole('menuitem', { name: 'English', exact: true }).click()
			await page.waitForURL(origin + '/en/playground?tab=demo#messages')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="greeting"]')?.textContent?.trim() === 'Hello Meeko')
			assert.equal(await page.evaluate(() => globalThis.i18nDocumentMarker), undefined, 'changing locale performs a full navigation')
			assert.equal(await page.locator('html').getAttribute('lang'), 'en')
			// app/pages/en/playground.meeko replaces the generated route with English prose.
			assert.equal(await page.getByRole('heading', { name: 'Playground', level: 1 }).count(), 1)
			// <MeekoLink to="/routing"> follows the document's locale; hreflang forces another one.
			assert.equal(await page.getByRole('link', { name: 'languages and routes', exact: true }).getAttribute('href'), '/en/routing')
			assert.equal(await page.getByRole('link', { name: 'the Spanish version', exact: true }).getAttribute('href'), '/routing')
			assert.match(await page.evaluate(() => globalThis.document.cookie), /meeko-locale=en/)
			await page.getByRole('textbox', { name: 'Name to translate', exact: true }).fill('Ada')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="greeting"]')?.textContent?.trim() === 'Hello Ada')
			const range = page.getByRole('slider')
			await range.press('Home')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="plural"]')?.textContent?.trim() === 'Your cart is empty')
			await range.press('ArrowRight')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="plural"]')?.textContent?.trim() === '1 item in your cart')
			await range.press('ArrowRight')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="plural"]')?.textContent?.trim() === '2 items in your cart')
			// A <UISelect>: its list opens with a click and its options are elements of the page. The option is chosen with the
			// keyboard, by its first letters: a click could land while the list is still entering and moving.
			const choose = async (name: string, label: string) => {
				await page.getByRole('combobox', { name, exact: true }).click()
				const option = page.getByRole('option', { name: label, exact: true })
				await option.waitFor()
				await page.keyboard.type(label)
				await page.keyboard.press('Enter')
				await option.waitFor({ state: 'hidden' })
			}
			await choose('User permission', 'View')
			await page.waitForFunction(() => globalThis.document.querySelector('[data-output="select"]')?.textContent?.includes('you can view'))
			await choose('Currency', 'EUR')
			const formats = page.getByRole('region', { name: 'Translated result', exact: true }).locator('dd')
			await page.waitForFunction((euros) => globalThis.document.querySelector('[aria-live] dd')?.textContent?.trim() === euros, new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(12345.67))
			assert.equal(await formats.nth(1).innerText(), await page.evaluate(() => new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 0, 15, 12))))
			await (await openLanguages(page, 'Language of the example')).getByRole('menuitem', { name: 'العربية', exact: true }).click()
			await page.waitForURL(origin + '/ar/playground?tab=demo#messages')
			await page.waitForFunction(() => globalThis.document.documentElement.lang === 'ar')
			assert.equal(await page.locator('html').getAttribute('dir'), 'rtl')
			assert.equal(await page.getByRole('region', { name: 'Resultado traducido' }).getAttribute('lang'), 'ar')
			// The demo locale keeps the Spanish shell (its catalog), marked as Spanish and LTR.
			assert.equal(await page.getByRole('banner').evaluate((element) => [element.closest('[lang]')?.getAttribute('lang'), globalThis.getComputedStyle(element).direction].join(' ')), 'es ltr')
			assert.equal(await page.locator('.docs-untranslated').count(), 0, 'a demo locale shows the original without the notice')
			// Arabic only has the playground (partial): its links point to the default version.
			assert.equal(await page.getByRole('link', { name: 'idiomas y rutas', exact: true }).getAttribute('href'), '/routing')
			assert.equal(await page.getByRole('region', { name: 'Resultado traducido' }).evaluate((element) => globalThis.getComputedStyle(element).direction), 'rtl')
			assert.match(await page.locator('[data-output="plural"]').innerText(), /عنصران/)
			await page.screenshot({ path: output + '/rtl-desktop.png', fullPage: true })
			await page.setViewportSize({ width: 390, height: 844 })
			assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
			await page.screenshot({ path: output + '/rtl-mobile.png', fullPage: true })
			await page.getByRole('button', { name: 'Buscar en la documentación', exact: true }).click()
			await page.getByRole('combobox', { name: 'Buscar en la documentación', exact: true }).fill('namespace')
			await page.getByRole('option', { name: /^Namespaces/ }).click()
			await page.waitForURL(origin + '/namespaces')
			await page.locator('[data-output="namespace"]').waitFor()
			assert.equal(await page.locator('[data-output="namespace"]').innerText(), 'Tu pedido tiene 3 productos.')
			assert.equal(await page.locator('dialog:modal').count(), 0)
			for (const locale of ['en', 'ar']) {
				await withPage(
					app,
					browser,
					async ({ goto, page: ssr }) => {
						await goto(origin + '/' + locale + '/playground')
						assert.match(await ssr.locator('[data-output="greeting"]').innerText(), locale === 'en' ? /Hello Meeko/ : /مرحبًا/)
						// The server renders the localized href, without JavaScript.
						if (locale === 'en') assert.equal(await ssr.getByRole('link', { name: 'languages and routes', exact: true }).getAttribute('href'), '/en/routing')
						const english = locale === 'en'
						await ssr.getByRole('button', { name: english ? 'Open the menu' : 'Abrir el menú', exact: true }).click()
						await ssr
							.getByRole('navigation', { name: 'Meeko i18n', exact: true })
							.getByRole('link', { name: english ? 'Installation' : 'Instalación', exact: true })
							.click()
						assert.equal(await ssr.getByRole('heading', { name: english ? 'Installation' : 'Instalación', level: 1 }).count(), 1)
						assert.equal(new URL(ssr.url()).pathname, english ? '/en/installation' : '/installation')
					},
					{ label: `i18n-site-no-js-${locale}`, context: { javaScriptEnabled: false, viewport: { width: 390, height: 844 } } },
				)
			}
			// A localized link in the same locale navigates in the client, keeping the document.
			await goto(origin + '/en/playground', { waitUntil: 'networkidle' })
			await page.evaluate(() => {
				globalThis.i18nDocumentMarker = 'same-locale'
			})
			await page.getByRole('link', { name: 'languages and routes', exact: true }).click()
			await page.waitForURL(origin + '/en/routing')
			await page.waitForFunction(() => globalThis.document.querySelector('main h1')?.textContent?.trim() !== 'Playground')
			assert.equal(await page.evaluate(() => globalThis.i18nDocumentMarker), 'same-locale', 'a link in the same locale is a client navigation')
			assert.equal(await page.locator('html').getAttribute('lang'), 'en')
			const missing = await goto(origin + '/fr/playground')
			assert.equal(missing?.status(), 404)
			assert.equal(await page.getByRole('heading', { name: 'Esta página no existe', level: 1 }).count(), 1)
			assert.equal(await page.title(), 'Esta página no existe · Meeko i18n')
			await page.getByRole('link', { name: 'Ir a la instalación', exact: true }).click()
			await page.getByRole('heading', { name: 'Instalación', level: 1 }).waitFor()
			// A client navigation brings the highlighted code too, with the colors of the documentation of the site in each theme.
			const keyword = page.locator('.ui-code-block [style*="--shiki"]', { hasText: /^import$/ }).first()
			const theme = page.getByRole('button', { name: 'Cambiar entre tema claro y oscuro', exact: true })
			for (const [name, color] of Object.entries({ dark: 'rgb(195, 171, 245)', light: 'rgb(106, 63, 196)' })) {
				if ((await page.locator('html').getAttribute('data-theme')) !== name) await theme.click()
				await page.locator(`html[data-theme="${name}"]`).waitFor()
				assert.equal(await keyword.evaluate((span) => globalThis.getComputedStyle(span).color), color, name)
			}
		},
		options,
	)
})

/** Spanish interface texts of the shell and of this site that an /en/ page must never contain. */
const spanishInterface = ['Saltar al contenido', 'Buscar en la documentación', 'Ecosistema', 'Documentación', 'Menú', 'Paquete de Meeko', 'Licencia MIT', 'Destacado', 'No hay coincidencias', 'Copiar', 'Ejemplo .meeko', 'Propiedades', 'Tipo / valor inicial', 'Descripción', '¿Te sirvió', 'Añadir un comentario', 'Cerrar', 'Abrir el menú', 'Cambiar entre tema', 'Idioma', 'Seguir en', 'Primeros pasos', 'Guías', 'Referencia', 'Nombre para traducir', 'Permiso del usuario', 'Moneda', 'Resultado traducido', 'Esta página no existe', 'Ir a la instalación']

/** The only Spanish a copiable example of an /en/ page may show: the catalogs that teach the source language. */
const sourceCatalogTexts = ['Hola {name}', 'Hola ', 'Listo para traducir', 'Tu cesta está vacía', '{count} elemento en tu cesta', '{count} elementos en tu cesta', '{name}, puedes administrar el proyecto.', '{name}, puedes consultar el proyecto.', 'Confirmar pedido', 'Tu pedido tiene {total} productos.']

/** The accents of Spanish and its usual words, in the prose of a comment or in a text of an example. */
const spanishCode = /[áéíóúñ¿¡]|\b(?:Por|por|defecto|Dentro|dentro|Sin|sin|Con|con|Un|Una|una|En|en tu|Tu|tu|Para|para|Sólo|Solo|Idioma|Catálogo|falta|requiere|clave|tres|sustituye|fragmentos|propiedades|español|inglés)\b/

test('the English site has an English interface, hreflang, a switcher, /en links and an English sitemap', { timeout: 120_000 }, async () => {
	await using app = await startApp({ root })
	const { origin } = app
	await using browser = await launchBrowser()
	// The unknown English URL below answers 404 on purpose, and Chrome logs it.
	const options = { label: 'i18n-site-english', timeout: 120_000, allowErrors: [/status of 404 .*\/en\/does-not-exist\)$/], context: { viewport: { width: 1440, height: 1000 }, locale: 'es-ES' } }
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			const warnings: string[] = []
			page.on('console', (message) => {
				if (/\[meeko:i18n\]/.test(message.text())) warnings.push(message.text())
			})
			// Visible text without code blocks, plus the accessible and placeholder texts of the page.
			const interfaceTexts = () =>
				page.evaluate(() => {
					const body = globalThis.document.body.cloneNode(true) as HTMLElement
					for (const code of body.querySelectorAll('pre, code, [lang]:not([lang="en"])')) code.remove()
					const attributes = [...globalThis.document.querySelectorAll('[aria-label], [placeholder], [title]')].filter((element) => !element.closest('[lang]:not([lang="en"])')).flatMap((element) => ['aria-label', 'placeholder', 'title'].map((name) => element.getAttribute(name) ?? ''))
					return [body.innerText, ...attributes].join('\n')
				})
			for (const route of ['/en', '/en/installation', '/en/messages', '/en/plurals', '/en/formatting', '/en/routing', '/en/namespaces', '/en/rtl', '/en/api', '/en/validation', '/en/playground']) {
				const response = await goto(origin + route, { waitUntil: 'networkidle' })
				assert.equal(response?.status(), 200, route)
				assert.equal(await page.locator('html').getAttribute('lang'), 'en', route)
				const texts = await interfaceTexts()
				for (const spanish of spanishInterface) assert.ok(!texts.includes(spanish), `${route} shows the Spanish interface text «${spanish}»`)
				// The copiable examples speak English too, except the catalogs that teach the source language.
				const blocks = await page.locator('.ui-code-block pre').allInnerTexts()
				const code = sourceCatalogTexts.reduce((text, allowed) => text.replaceAll(allowed, ''), blocks.join('\n'))
				const spanishLine = code.split('\n').find((line) => spanishCode.test(line))
				assert.equal(spanishLine, undefined, `${route} shows Spanish in a copiable example`)
				// Every page has its English prose: no untranslated notice.
				assert.equal(await page.locator('.docs-untranslated').count(), 0, route)
				const base = route === '/en' ? '/' : route.slice(3)
				assert.deepEqual(
					await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links: HTMLLinkElement[]) => links.map((link) => `${link.getAttribute('hreflang')} ${link.href}`)),
					// Arabic (partial) only has the playground.
					[...(base === '/playground' ? ['es', 'en', 'ar'] : ['es', 'en']), 'x-default'].map((hreflang) => `${hreflang} https://i18n.meekojs.com${hreflang === 'en' ? route : hreflang === 'ar' ? '/ar' + base : base}`),
					route,
				)
				// Internal links of the shell keep /en (the Arabic playground link of the lab is the exception).
				const internal = await page.locator('header:not(main header) a[href^="/"]:not([hreflang]), .ui-sidebar a[href^="/"], main a[href^="/"]:not([hreflang])').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
				for (const href of internal) assert.match(href ?? '', /^\/en(\/|$|\?)/, `${route} links to ${href}`)
			}
			// The switcher remembers the language from the client router: click it once the page has hydrated.
			await goto(origin + '/en/routing', { waitUntil: 'networkidle' })
			const switcher = page.getByRole('navigation', { name: 'Language', exact: true })
			assert.deepEqual(await switcher.getByRole('link').evaluateAll((links) => links.map((link) => [link.textContent.replace(/\s+/g, ''), link.getAttribute('href'), link.getAttribute('hreflang'), link.getAttribute('aria-current')])), [
				['ESEspañol', '/routing', 'es', null],
				['ENEnglish', '/en/routing', 'en', 'true'],
			])
			// The selector keeps its width: the active language does not move the header.
			const english = await switcher.evaluate((element) => element.getBoundingClientRect().width)
			await switcher.getByRole('link', { name: 'Español', exact: true }).click()
			await page.waitForURL(origin + '/routing')
			assert.equal(await page.locator('html').getAttribute('lang'), 'es')
			assert.match(await page.evaluate(() => globalThis.document.cookie), /meeko-locale=es/)
			assert.equal(await page.getByRole('navigation', { name: 'Idioma', exact: true }).evaluate((element) => element.getBoundingClientRect().width), english)
			// The theme switcher of the shell speaks English under /en.
			await goto(origin + '/en/installation', { waitUntil: 'networkidle' })
			assert.equal(await page.getByRole('banner').getByRole('button', { name: 'Switch between light and dark theme', exact: true }).count(), 1)
			await page
				.getByRole('button', { name: /^Copy (?!the link)/ })
				.first()
				.click()
			// The 404 page of an English URL is English.
			const missing = await goto(origin + '/en/does-not-exist')
			assert.equal(missing?.status(), 404)
			assert.equal(await page.locator('html').getAttribute('lang'), 'en')
			assert.equal(await page.getByRole('heading', { name: 'This page does not exist', level: 1 }).count(), 1)
			assert.equal(await page.title(), 'This page does not exist · Meeko i18n')
			assert.equal(await page.getByRole('link', { name: 'Go to installation', exact: true }).getAttribute('href'), '/en/installation')
			// Mobile: the bar has no room for the switcher, which goes with the menu, and nothing scrolls sideways.
			await page.setViewportSize({ width: 360, height: 780 })
			await goto(origin + '/en/playground')
			assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
			await page.getByRole('button', { name: 'Open the menu', exact: true }).click()
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^Language:/ })
				.waitFor()
			const sitemap = await (await fetch(origin + '/sitemap.xml')).text()
			assert.match(sitemap, /<loc>https:\/\/i18n\.meekojs\.com\/en\/routing<\/loc>/)
			assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="en" href="https:\/\/i18n\.meekojs\.com\/en\/routing"\s*\/>/)
			assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/i18n\.meekojs\.com\/routing"\s*\/>/)
			assert.deepEqual(warnings, [])
		},
		options,
	)
})
