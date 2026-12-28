import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { SvgTemplatePage } from './helpers/svg-template.ts'

import { checkSource } from '../src/check.ts'
import { createEditorModel } from '../src/language-server/model.ts'
import { removeDirectory } from './helpers/remove-directory.ts'
import { svgTemplateCases, withSvgTemplatePage } from './helpers/svg-template.ts'

// happy-dom parses a late region without its namespace: svg-template.e2e.ts checks the namespaces in Chrome.
for (const { name, template, marks } of svgTemplateCases) {
	test(`<template> inside <svg> or <math> renders, hydrates and updates: ${name}`, async (context) => {
		const problems: unknown[][] = []
		context.mock.method(console, 'warn', (...args: unknown[]) => problems.push(args))
		context.mock.method(console, 'error', (...args: unknown[]) => problems.push(args))
		await withSvgTemplatePage(template, async (file) => {
			const component = (await import(pathToFileURL(file).href)) as SvgTemplatePage
			const window = new Window()
			const root = window.document.createElement('div')
			window.document.body.append(root)
			const painted = (): string[] => [...root.querySelectorAll('.mark')].map((mark) => mark.getAttribute('d') ?? mark.getAttribute('r') ?? mark.textContent)
			try {
				const { html, state } = component.renderWithState({})
				assert.doesNotMatch(html, /<template/)
				root.innerHTML = html
				assert.deepEqual(painted(), marks[0], 'server HTML')
				const served = [...root.querySelectorAll('.mark')]
				const release = component.hydrate(root as unknown as Element, {}, state)
				const hydrated = [...root.querySelectorAll('.mark')]
				assert.ok(hydrated.length === served.length && hydrated.every((mark, index) => mark === served[index]), "hydration keeps the server's nodes")
				for (const [index, expected] of marks.slice(1).entries()) {
					;(root.querySelector('button') as unknown as HTMLElement).click()
					assert.deepEqual(painted(), expected, `after click ${index + 1}`)
				}
				release()
				assert.deepEqual(problems, [])
			} finally {
				window.happyDOM.abort()
			}
		})
	})
}

test('meeko check and the editor type the content of a <template> inside <svg>, narrowed by its if', { timeout: 120_000 }, async () => {
	const source = `<script lang="ts">
const props = defineProps<{ shape: { d: string } | null; rows: { r: number }[] }>()
</script>
<template><svg><template if="props.shape"><path bind:d="props.shape.d" /></template><template each:of="props.rows" each:as="row"><circle bind:r="row.r" /></template></svg></template>`
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(join(resolve('.meeko'), 'svg-template-check-'))
	try {
		await writeFile(join(directory, 'package.json'), '{"private":true,"type":"module"}\n')
		await writeFile(join(directory, 'tsconfig.json'), `${JSON.stringify({ compilerOptions: { types: ['node'], paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko': ['../../src/index.ts'] } } })}\n`)
		const wrong = source.replace('props.shape.d"', 'props.shape.missing"').replace('row.r"', 'row.absent"')
		const messages = (text: string): string[] => {
			const model = createEditorModel(text, join(directory, 'Shape.meeko'))
			try {
				return model.service.getSemanticDiagnostics(model.virtualFilename).map((item) => `TS${item.code}`)
			} finally {
				model.dispose()
			}
		}
		assert.deepEqual(await checkSource(source, join(directory, 'Shape.meeko')), [])
		assert.deepEqual(messages(source), [])
		assert.deepEqual(
			(await checkSource(wrong, join(directory, 'Wrong.meeko'))).map((item) => [item.code, item.location.offset]),
			[
				['TS2339', wrong.indexOf('missing')],
				['TS2339', wrong.indexOf('absent')],
			],
		)
		assert.deepEqual(messages(wrong), ['TS2339', 'TS2339'])
	} finally {
		await removeDirectory(directory)
	}
})
