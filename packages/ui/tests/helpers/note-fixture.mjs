// A component that loads its data with `await useApi`, and the page visitor that holds the request back: what the tests of
// content that waits (dialogs, panels, popovers) share.

/** The API route of a note and the component that awaits it: copy them into the files of `createNativeApp`. */
export const noteFiles = {
	'shared/note.ts': `interface Note { text: string }
export const noteSchema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value: value as Note }), types: undefined as unknown as { input: Note; output: Note } } }
`,
	'server/api/note.get.ts': `import { defineApiRoute } from '@meekojs/meeko/server'
import { noteSchema } from '../../shared/note'
export default defineApiRoute({ auth: 'public', response: noteSchema, handler: () => ({ text: 'Nota' }) })
`,
	'app/components/NoteForm.meeko': `<script lang="ts">
	const note = await useApi('/api/note')
</script>

<template><input id="note" aria-label="Nota" bind:value="note.data.value.text" /></template>
`,
}

/**
 * Opens `path` in a new context of `browser`, with every request to the note API held until `answer(status)` replies to the
 * oldest one: a page that loads slowly, or fails.
 */
export async function visitNotePage(browser, origin, path, viewport = { width: 1000, height: 700 }) {
	const context = await browser.newContext({ viewport })
	const tab = await context.newPage()
	const failures = []
	tab.on('pageerror', (error) => failures.push(error.message))
	const held = []
	let requests = 0
	await tab.route('**/api/note', async (route) => {
		requests++
		const status = await new Promise((done) => held.push(done))
		await route.fulfill({ status, json: status === 200 ? { text: 'Nota' } : { code: 'INTERNAL_ERROR' } })
	})
	await tab.goto(`${origin}${path}`, { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	const answer = async (status = 200) => {
		while (!held.length) await tab.waitForTimeout(20)
		held.shift()(status)
	}
	return { context, tab, failures, answer, requests: () => requests }
}
