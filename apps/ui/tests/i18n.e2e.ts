import { launchBrowser, startApp, withPage } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { routes, screenPages, screens } from './helpers/routes.ts'

const root = fileURLToPath(new URL('../', import.meta.url))

/** Names of people and companies in the examples: they are the same in every language. */
const names = /María del Carmen Rojas|María de los Ángeles[^'<]*|Transportes del Altiplano/g

/** Words that every Spanish sentence has and an English one does not. */
const spanish = /[¿¡]|\b(?:el|los|las|una|del|que|para|con|sin|por|está|más|también|Guardar|Cancelar|Eliminar|Abrir|Cerrar|Copiar|Código|Buscar|Idioma)\b/

test('every page has an English version: its texts, its examples, its links and the versions it declares', { timeout: 300_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			const problems: string[] = []
			page.on('console', (message) => {
				if (/\[meeko:i18n\]/.test(message.text())) problems.push(message.text())
			})
			for (const guide of routes) {
				const route = guide === '/' ? '/en' : `/en${guide}`
				assert.equal((await goto(route))?.status(), 200, route)
				assert.equal(await page.locator('html').getAttribute('lang'), 'en', route)
				assert.match(await page.title(), / · Meeko UI$/, route)
				const { code, links, texts, versions } = await page.evaluate(() => {
					const body = globalThis.document.body.cloneNode(true) as HTMLElement
					for (const element of body.querySelectorAll('script, style, pre, [lang]:not([lang="en"])')) element.remove()
					const named = [...body.querySelectorAll('[aria-label], [placeholder], [title]')].flatMap((element) => ['aria-label', 'placeholder', 'title'].map((name) => element.getAttribute(name) ?? ''))
					return {
						code: [...globalThis.document.querySelectorAll<HTMLElement>('.ui-code-block pre')].map((element) => element.innerText),
						links: [...globalThis.document.querySelectorAll('a[href^="/"]:not([hreflang])')].map((link) => link.getAttribute('href') ?? ''),
						// A line for each node: the words of two elements side by side are not one word.
						texts: [...named, ...[...body.querySelectorAll('*')].flatMap((element) => [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? ''))],
						versions: [...globalThis.document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].map((link) => `${link.hreflang} ${link.href}`),
					}
				})
				for (const text of [...texts, ...code.flatMap((block) => block.split('\n'))]) if (spanish.test(text.replace(names, ''))) problems.push(`${route} has Spanish: ${text.trim()}`)
				for (const href of links) if (!/^\/en(\/|$|\?|#)|\.svg$/.test(href)) problems.push(`${route} links to ${href}`)
				assert.deepEqual(
					versions,
					['es', 'en', 'x-default'].map((hreflang) => `${hreflang} https://ui.meekojs.com${hreflang === 'en' ? route : guide}`),
					route,
				)
			}
			assert.deepEqual(problems, [])
		},
		{ label: 'ui-english-pages', timeout: 290_000, context: { viewport: { width: 1440, height: 1000 }, locale: 'en-US' } },
	)
})

test('the code of every screen to copy has its texts in its language, and nothing of this site', { timeout: 300_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			assert.ok(screenPages.length >= 2, 'the pages of screens are found')
			const problems: string[] = []
			for (const { route, files } of screenPages) {
				for (const [prefix, tab] of [
					['', 'Código'],
					['/en', 'Code'],
				] as const) {
					const address = `${prefix}${route}`
					await goto(address)
					for (const button of await page.getByRole('tab', { name: tab, exact: true }).all()) await button.click()
					// They come when asked for.
					const blocks = page.locator('.ui-code-block pre')
					await blocks.nth(files - 1).waitFor()
					const code = await blocks.allInnerTexts()
					assert.equal(code.length, files, address)
					for (const line of code.join('\n').split('\n')) {
						if (/\bt\(|\/demo\b|localePath|I18n|frameAncestors/.test(line)) problems.push(`${address} has something of this site: ${line.trim()}`)
						if (prefix && spanish.test(line.replace(names, ''))) problems.push(`${address} has Spanish: ${line.trim()}`)
					}
					if (!prefix)
						assert.ok(
							code.some((block) => spanish.test(block)),
							`${address} has its texts`,
						)
				}
			}
			assert.deepEqual(problems, [])
		},
		{
			label: 'ui-screens-code',
			timeout: 290_000,
			context: { viewport: { width: 1440, height: 1000 }, locale: 'en-US' },
			// The screen of an order that does not exist is shown in a frame, and it answers as such.
			allowErrors: [/status of 404 .*\/demo\/dashboard\/orders\/1\)/],
		},
	)
})

test('the screens to copy are in English and lead to each other in English', { timeout: 180_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			const problems: string[] = []
			for (const route of screens) {
				assert.equal((await goto(`/en${route}`))?.status(), 200, route)
				const links = await page.locator('a[href^="/"]').evaluateAll((all) => all.map((link) => link.getAttribute('href')!))
				// Without the files, such as the photo of a product.
				for (const link of links) if (!/\.\w+$/.test(link) && link !== '/en' && !link.startsWith('/en/')) problems.push(`${route} leads out of English: ${link}`)
				const [key] = /\bdemo[A-Z]\w+\.[\w.]+/.exec(await page.locator('body').innerText()) ?? []
				if (key) problems.push(`${route} shows a key: ${key}`)
			}
			assert.deepEqual(problems, [])
		},
		{ label: 'ui-screens-english', timeout: 170_000, context: { viewport: { width: 1440, height: 900 }, locale: 'en-US' } },
	)
})

test('the language is suggested, chosen and remembered, and the pieces speak it by themselves', { timeout: 120_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			// Crepe weighs 347 KB: only the page of the editor may download it.
			const editor: string[] = []
			page.on('request', (request) => {
				if (/\/(?:crepe|MarkdownEditor)-[^/]*$/.test(new URL(request.url()).pathname)) editor.push(request.url())
			})
			// A Spanish reader on the English site: Spanish is suggested, in Spanish, without a redirect.
			await goto('/en/components/button')
			const suggestion = page.getByRole('region', { name: 'Sugerencia de idioma', exact: true })
			assert.equal(await suggestion.getByRole('link', { name: 'Leer esta página en español', exact: true }).getAttribute('href'), '/components/button')
			await suggestion.getByRole('button', { name: 'Stay in English', exact: true }).click()
			await suggestion.waitFor({ state: 'detached' })
			await page.reload()
			await page.getByRole('heading', { name: 'Button', exact: true, level: 1 }).waitFor()
			assert.equal(await suggestion.count(), 0, 'a remembered choice hides the suggestion')
			assert.deepEqual(editor, [], 'a page without the editor downloads none of it')

			const switcher = page.getByRole('navigation', { name: 'Language', exact: true })
			assert.deepEqual(await switcher.getByRole('link').evaluateAll((links) => links.map((link) => [link.getAttribute('href'), link.getAttribute('hreflang'), link.getAttribute('aria-current')])), [
				['/components/button', 'es', null],
				['/en/components/button', 'en', 'true'],
			])

			// No page passes these texts: they are those of the pieces.
			await page.getByRole('button', { name: 'Switch between light and dark theme', exact: true }).waitFor()
			await goto('/en/components/modal')
			await page.locator('main button[aria-haspopup="dialog"], main section button').first().click()
			await page.locator('dialog:modal').getByRole('button', { name: 'Close', exact: true }).waitFor()
			await page.keyboard.press('Escape')

			await goto('/en/components/markdown-editor')
			await page.locator('.milkdown').first().waitFor()
			assert.ok(editor.length > 0, 'the page of the editor downloads it')

			await goto('/en/components/select')
			await switcher.getByRole('link', { name: 'Español', exact: true }).click()
			await page.waitForURL(`${app.origin}/components/select`)
			assert.equal(await page.locator('html').getAttribute('lang'), 'es')
			assert.match(await page.evaluate(() => globalThis.document.cookie), /meeko-locale=es/)

			assert.equal((await goto('/en/does-not-exist'))?.status(), 404)
			assert.equal(await page.getByRole('heading', { name: 'This page does not exist', level: 1 }).count(), 1)
			assert.equal(await page.getByRole('link', { name: 'See components', exact: true }).getAttribute('href'), '/en/components')
		},
		{ label: 'ui-language', timeout: 110_000, allowErrors: [/status of 404 .*\/en\/does-not-exist\)$/], context: { viewport: { width: 1440, height: 1000 }, locale: 'es-ES' } },
	)
	const sitemap = await (await fetch(`${app.origin}/sitemap.xml`)).text()
	assert.match(sitemap, /<loc>https:\/\/ui\.meekojs\.com\/en\/components\/button<\/loc>/)
	assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/ui\.meekojs\.com\/components\/button"\s*\/>/)
})
