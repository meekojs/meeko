import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

// A chat as an application writes it: the sidebar from data, the list and the conversation chosen in it.
const page = `<script lang="ts">
	import { computed, signal } from '@meekojs/meeko'

	const conversations = Array.from({ length: 40 }, (_, index) => ({ value: 'c' + index, label: 'Persona ' + index, preview: 'Mensaje ' + index, unread: index === 1 ? 3 : 0 }))
	const current = signal('')
	const open = signal(false)
	const chosen = computed(() => conversations.find((item) => item.value === current.value))
	const messages = Array.from({ length: 40 }, (_, index) => ({ id: index, text: 'Línea ' + index }))
	const sidebar = { label: 'Principal', groups: [{ items: [{ label: 'Inicio', href: '#inicio' }] }], user: { name: 'Ana Pérez' } }
</script>

<template>
	<UILayoutChat model:detail="open" bind:sidebar="sidebar" bind:selected="chosen.value !== undefined">
		<snippet name="listHeader"><strong>Chats</strong></snippet>
		<snippet name="list"><UIConversations filterable model="current" bind:items="conversations" on:select="() => (open.value = true)" /></snippet>
		<snippet name="header"><strong id="who">{chosen.value?.label}</strong></snippet>
		<UIPage fill>
			<UIEmpty if:when="!chosen.value" title="Elige una conversación" />
			<UIMessageScroller if:when="chosen.value" label="Mensajes" bind:items="messages">
				<snippet name="item" params="message"><p>{message.text}</p></snippet>
			</UIMessageScroller>
		</UIPage>
		<snippet name="composer"><UIComposer name="message" label="Escribe" /></snippet>
	</UILayoutChat>
</template>`

test('a chat shows the list beside the conversation, and one of the two on a phone', { timeout: 120_000 }, async (context) => {
	const { origin } = await createNativeApp(context, { 'app/pages/index.meeko': page })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const view = await browser.newPage({ viewport: { width: 1280, height: 800 } })
	view.setDefaultTimeout(10_000)
	const errors = []
	view.on('pageerror', (error) => errors.push(error.message))
	const list = view.getByRole('region', { name: 'Conversaciones' })
	const row = (name) => list.getByRole('button', { name })
	const documentScrolls = () => view.evaluate(() => globalThis.document.documentElement.scrollHeight > globalThis.innerHeight)

	await context.test('on a wide screen choosing a conversation leaves the focus on its row', async () => {
		await view.goto(origin, { waitUntil: 'networkidle' })
		assert.ok(await view.getByText('Elige una conversación').isVisible())
		assert.equal(await view.getByRole('textbox', { name: 'Escribe' }).count(), 0)
		await row(/^Persona 1 /).click()
		await view.locator('#who', { hasText: 'Persona 1' }).waitFor()
		assert.ok(await view.getByRole('textbox', { name: 'Escribe' }).isVisible())
		assert.ok(await row(/^Persona 1 /).evaluate((element) => element === globalThis.document.activeElement))
		const [aside, main] = await Promise.all([list.boundingBox(), view.getByRole('main').boundingBox()])
		assert.ok(aside.x + aside.width <= main.x + 1 && main.width > aside.width)
		assert.equal(await documentScrolls(), false)
	})

	await context.test('the search stays while the list scrolls', async () => {
		await row(/^Persona 39/).scrollIntoViewIfNeeded()
		const search = list.getByRole('searchbox')
		assert.ok(await search.isVisible())
		await search.fill('persona 22')
		await row(/^Persona 22/).waitFor()
		assert.equal(await list.getByRole('listitem').count(), 1)
	})

	await context.test('on a phone the conversation takes the place of the list, and the focus goes with it', async () => {
		await view.setViewportSize({ width: 390, height: 800 })
		await view.goto(origin, { waitUntil: 'networkidle' })
		assert.equal((await list.boundingBox()).width, 390)
		assert.equal(await view.getByRole('main').isVisible(), false)
		await row(/^Persona 2 /).click()
		await view.locator('#who', { hasText: 'Persona 2' }).waitFor()
		assert.equal(await list.isVisible(), false)
		await view.waitForFunction(() => globalThis.document.activeElement?.contains(globalThis.document.querySelector('main')) && globalThis.document.activeElement !== globalThis.document.body)
		assert.equal((await view.getByRole('main').boundingBox()).width, 390)
		await view.getByRole('button', { name: 'Volver' }).click()
		await list.waitFor()
		await view.waitForFunction(() => globalThis.document.activeElement?.getAttribute('aria-label') === 'Conversaciones')
		// The same conversation opens again.
		await row(/^Persona 2 /).click()
		await view.getByRole('main').waitFor()
		assert.equal(await documentScrolls(), false)
	})

	await context.test('on a phone the bar of the list opens the sidebar of the application', async () => {
		await view.getByRole('button', { name: 'Volver' }).click()
		await view.getByRole('button', { name: 'Abrir la barra lateral' }).click()
		await view.getByRole('dialog').getByRole('link', { name: 'Inicio' }).waitFor()
	})
	assert.deepEqual(errors, [])
})
