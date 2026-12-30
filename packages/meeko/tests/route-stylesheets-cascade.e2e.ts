import type { Browser, Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { adapterEntry } from '../src/framework/build-outputs.ts'
import { buildProject } from '../src/framework/project.ts'
import { listening, run } from './helpers/cluster-project.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { linkRepositoryPackages, stopChild, tempProject } from './helpers/temp-project.ts'

const page = 'rgb(0, 0, 3)'
const component = 'rgb(0, 2, 0)'
const layout = 'rgb(1, 0, 0)'

/**
 * Boxes of /cascade, each with two rules of the same specificity: one of the sheet that its page imports and one of a
 * component `<style>` or of the sheet of a layout. The later one wins, so any change of order shows in the color.
 */
const boxes = ['shared', 'scoped', 'own', 'self', 'panel', 'shell'] as const

const files: Record<string, string> = {
	'app/styles/shell.css': `.shell { color: ${layout}; }\n`,
	'app/styles/panel.css': `.panel { color: ${layout}; }\n`,
	'app/styles/page.css': `.shared, .own, .self, .panel, .shell, .boxes .scoped { color: ${page}; }\n`,
	'app/app.meeko': '<script lang="ts">\nimport "@/styles/shell.css";\n</script>\n<template><div class="site-root"><MeekoOutlet /></div></template>\n',
	'app/layouts/panel.meeko': '<script lang="ts">\nimport "@/styles/panel.css";\n</script>\n<template><main><MeekoOutlet /></main></template>\n',
	// Used by two pages: chunks of their own, whose stylesheet only holds a <style> and loads after the one of the page.
	'app/components/Shared.meeko': `<template><p class="shared">shared</p></template>\n<style>.shared { color: ${component}; }</style>\n`,
	'app/components/Scoped.meeko': `<template><p class="scoped">scoped</p></template>\n<style scoped>.scoped { color: ${component}; }</style>\n`,
	'app/components/Own.meeko': `<template><p class="own">own</p></template>\n<style>.own { color: ${component}; }</style>\n`,
	'app/pages/cascade.meeko': `<script lang="ts">\nimport "@/styles/page.css";\n</script>\n<template><section class="boxes"><Shared /><Scoped /><Own /><p class="self">self</p><p class="panel">panel</p><p class="shell">shell</p></section></template>\n<style>.self { color: ${component}; }</style>\n`,
	'app/pages/cascade.route.ts': 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ layout: "panel" });\n',
	'app/pages/other.meeko': '<template><Shared /><Scoped /></template>\n',
	'app/pages/index.meeko': '<template><MeekoLink to="/cascade">cascade</MeekoLink></template>\n',
	'server/runtime.ts': 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n',
}

type Colors = Record<(typeof boxes)[number], string>

const colors = (target: Page): Promise<Colors> => target.evaluate((names) => Object.fromEntries(names.map((name) => [name, getComputedStyle(document.querySelector(`.boxes .${name}`)!).color])) as Colors, boxes)

const hydrated = async (target: Page, url: string): Promise<void> => {
	await target.goto(url, { waitUntil: 'networkidle' })
	await target.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
}

test('a page keeps one cascade between its <style> tags and the imported sheets: painted, hydrated and reached by a link', { timeout: 180_000 }, async (context) => {
	let browser: Browser | undefined
	let server: ReturnType<typeof run> | undefined
	const root = await tempProject(context, 'route-stylesheets-cascade', async () => {
		await browser?.close()
		await stopChild(server?.child)
	})
	await writeFrameworkApp(root)
	for (const [file, contents] of Object.entries(files)) {
		await mkdir(dirname(join(root, file)), { recursive: true })
		await writeFile(join(root, file), contents)
	}
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	const { output } = await buildProject(root)
	server = run({ root, output, remove: async () => {} }, [join(root, adapterEntry('node'))])
	const { origin } = await listening(server)
	browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }), headless: true })
	const still = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
	await still.goto(`${origin}/cascade`)
	// Those of the stylesheets as the client loads them: the page, its components and, from the inside out, its layouts.
	const expected: Colors = { shared: component, scoped: component, own: page, self: component, panel: layout, shell: layout }
	assert.deepEqual(await colors(still), expected, 'painted by the HTML alone')

	const loaded = await browser.newPage()
	await hydrated(loaded, `${origin}/cascade`)
	assert.deepEqual(await colors(loaded), expected, 'hydrated')

	const arrived = await browser.newPage()
	await hydrated(arrived, `${origin}/`)
	await arrived.locator('a', { hasText: 'cascade' }).click()
	await arrived.locator('.boxes').waitFor()
	// The root layout was already on the page, with its sheet, before the one of this page arrived.
	assert.deepEqual(await colors(arrived), { ...expected, shell: page }, 'reached by a link')
})
