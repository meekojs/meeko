import { build } from 'esbuild'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { SvgTemplatePage } from './helpers/svg-template.ts'

import { launchBrowser } from '../src/testing/launch-browser.ts'
import { svgTemplateCases, svgTemplateNamespaces, withSvgTemplatePage } from './helpers/svg-template.ts'

type PageGlobals = typeof globalThis & { MeekoPage: SvgTemplatePage; release: () => void }

test('Chrome: what a <template> inside <svg> or <math> paints keeps its namespace in the server HTML, in hydration and in later mounts', { timeout: 120_000 }, async (context) => {
	const browser = await launchBrowser()
	try {
		for (const { name, template, namespace = 'svg', marks } of svgTemplateCases) {
			await context.test(name, () =>
				withSvgTemplatePage(template, async (file) => {
					const bundle = await build({ entryPoints: [file], bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'MeekoPage' })
					const page = await browser.newPage()
					const problems: string[] = []
					page.on('pageerror', (error) => problems.push(error.message))
					page.on('console', (message) => {
						if (['error', 'warning'].includes(message.type())) problems.push(message.text())
					})
					const assertPainted = async (values: readonly string[], moment: string): Promise<void> => {
						const painted = await page.locator('.mark').evaluateAll((all) => all.map((mark) => ({ value: mark.getAttribute('d') ?? mark.getAttribute('r') ?? mark.textContent, namespace: mark.namespaceURI })))
						assert.deepEqual(
							painted,
							values.map((value) => ({ value, namespace: svgTemplateNamespaces[namespace] })),
							moment,
						)
					}
					await page.addScriptTag({ content: bundle.outputFiles[0]!.text })
					const state = await page.evaluate(() => {
						const rendered = (globalThis as PageGlobals).MeekoPage.renderWithState({})
						document.body.innerHTML = rendered.html
						return rendered.state
					})
					await assertPainted(marks[0]!, 'server HTML')
					const kept = await page.evaluate((initial) => {
						const globals = globalThis as PageGlobals
						const served = [...document.querySelectorAll('.mark')]
						globals.release = globals.MeekoPage.hydrate(document.body, {}, initial)
						const hydrated = [...document.querySelectorAll('.mark')]
						return hydrated.length === served.length && hydrated.every((mark, index) => mark === served[index])
					}, state)
					assert.equal(kept, true, "hydration keeps the server's nodes")
					for (const [index, values] of marks.slice(1).entries()) {
						await page.evaluate(() => document.querySelector('button')!.click())
						await assertPainted(values, `after click ${index + 1}`)
					}
					await page.evaluate(() => (globalThis as PageGlobals).release())
					assert.deepEqual(problems, [])
					await page.close()
				}),
			)
		}
	} finally {
		await browser.close()
	}
})
