import assert from 'node:assert/strict'
import test from 'node:test'

import { bubbleGroupTheme } from '../dist/app/components/Bubble/Group/theme.js'
import { bubbleTheme } from '../dist/app/components/Bubble/theme.js'
import { markerTheme } from '../dist/app/components/Marker/theme.js'
import { messageTheme } from '../dist/app/components/Message/theme.js'
import { formatMessageTime } from '../dist/app/utils/message-time.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const classesOf = (value) => value.split(' ')

test('a bubble paints with its variant and squares the corner of the author', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Bubble', '<Component variant="primary" align="end" class="mine" id="b">Hola</Component>')
	assert.match(html, /^<div(?=[^>]*\sid="b")(?=[^>]*class="[^"]*\btone-primary\b[^"]*\bui-paint-solid\b)(?=[^>]*class="[^"]*\brounded-ee-sm\b)(?=[^>]*class="[^"]* mine")/)
	assert.match(html, /<div[^>]*class="[^"]*\bui-context-solid\b[^"]*"[^>]*>\s*Hola\s*<\/div>/, 'the content declares the context of the solid')
	assert.doesNotMatch(html, /<button\b/, 'no fold button without `collapsible`')
	assert.ok(classesOf(bubbleTheme().base()).includes('border-ui-border'), 'default variant')
	assert.ok(classesOf(bubbleTheme({ variant: 'danger' }).base()).includes('tone-danger'))
	assert.ok(classesOf(bubbleTheme({ variant: 'soft' }).content()).includes('ui-context-soft'))
	assert.ok(classesOf(bubbleTheme({ variant: 'outline' }).base()).includes('bg-transparent'))
	assert.ok(classesOf(bubbleTheme({ align: 'start' }).base()).includes('rounded-es-sm'))
})

test('a painted bubble takes its text from its paint, not from the surface around it', () => {
	// `text-ui-foreground` is a utility: on the root of a painted bubble it wins over the color of `ui-paint-*`.
	for (const variant of ['primary', 'soft', 'danger']) assert.ok(!classesOf(bubbleTheme({ variant }).base()).includes('text-ui-foreground'), variant)
	for (const variant of ['default', 'outline', 'ghost']) assert.ok(classesOf(bubbleTheme({ variant }).base()).includes('text-ui-foreground'), variant)
})

test('a bubble hangs its reactions from the lower border and leaves room for them', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Bubble', '<Component>Hola<snippet name="reactions"><span data-chip="1">+1</span></snippet></Component>')
	assert.match(html, /^<div[^>]*class="[^"]*\bmb-3\b/)
	assert.match(html, /<div[^>]*class="[^"]*\babsolute\b[^"]*\btop-full\b[^"]*\bstart-3\b[^"]*"[^>]*>\s*<span data-chip="1">/)
})

test('a collapsible bubble shows everything on the server and exposes the lines as a custom property', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Bubble', '<Component collapsible bind:maxLines="3">Texto largo</Component>')
	assert.match(html, /^<div[^>]*style="--ui-bubble-lines: 3"/)
	assert.doesNotMatch(html, /line-clamp/, 'not folded before the browser measures it')
	assert.doesNotMatch(html, /<button\b/)
})

test('a group of bubbles is a role="group" that chains the corners of the author', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'BubbleGroup', '<Component align="end" aria-label="Luis"><Bubble align="end">Uno</Bubble><Bubble align="end">Dos</Bubble></Component>', { also: ['Bubble'] })
	assert.match(html, /^<div(?=[^>]*\srole="group")(?=[^>]*\saria-label="Luis")[^>]*class="[^"]*\bitems-end\b/)
	assert.equal([...html.matchAll(/>(Uno|Dos)</g)].length, 2)
	assert.ok(classesOf(bubbleGroupTheme({ align: 'start' })).includes('[&>:not(:last-child)]:rounded-es-sm'))
})

test('a message is an article named by its author, with a time element and its footer', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Message', '<Component author="Ana Pérez" time="2026-12-04T14:03:00Z" status="read" align="end"><p>Hola</p><snippet name="actions"><button type="button">Copiar</button></snippet></Component>')
	assert.match(html, /^<article(?=[^>]*\saria-labelledby="([^"]+)")[^>]*class="[^"]*\bflex-row-reverse\b/)
	const id = /aria-labelledby="([^"]+)"/.exec(html)[1]
	assert.match(html, new RegExp(`<span[^>]*\\sid="${id}"[^>]*>Ana Pérez</span>`))
	assert.match(html, /<time[^>]*\sdatetime="2026-12-04T14:03:00Z"[^>]*>14:03<\/time>/, 'the server writes the time in UTC')
	assert.match(html, /<span[^>]*data-status="read"[^>]*>Leído<\/span>/)
	assert.match(html, /<div[^>]*class="[^"]*\bopacity-0\b[^"]*\bgroup-focus-within\/message:opacity-100\b[^"]*"[^>]*>\s*<button type="button">Copiar<\/button>/)
	assert.match(html, /aria-hidden="true"/, 'the avatar is decorative: the name is already beside it')
	assert.doesNotMatch(html, /role="(?:log|list)"/, 'the log belongs to the container')
})

test('a message without an author takes the label, and a continued one drops the avatar and hides the header from sight', { timeout: 30_000 }, async (context) => {
	const bare = await renderComponent(context, 'Message', '<Component label="Mensaje del sistema" time="2026-12-04T14:03:00Z" timeZone="Europe/Madrid">Hola</Component>')
	assert.match(bare, /^<article(?=[^>]*\saria-label="Mensaje del sistema")/)
	assert.doesNotMatch(bare, /aria-labelledby/)
	assert.match(bare, />15:03<\/time>/, 'timeZone')
	const continued = await renderComponent(context, 'Message', '<Component author="Ana" continued time="2026-12-04T14:03:00Z">Hola</Component>')
	assert.match(continued, /<header[^>]*class="[^"]*\bsr-only\b/)
	assert.doesNotMatch(continued, /<img\b|<svg\b/)
	assert.ok(classesOf(messageTheme({ continued: true }).header()).includes('sr-only'))
	assert.ok(classesOf(messageTheme({ align: 'end' }).footer()).includes('justify-end'))
})

test('formatMessageTime writes the time with Intl for the locale and the zone', () => {
	assert.equal(formatMessageTime('2026-12-04T14:03:00Z', 'time', 'es', 'UTC'), '14:03')
	assert.match(formatMessageTime('2026-12-04T14:03:00Z', 'date', 'en', 'UTC'), /Dec 4, 2026/)
	const now = Date.parse('2026-12-04T14:08:00Z')
	assert.match(formatMessageTime('2026-12-04T14:03:00Z', 'relative', 'en', 'UTC', now), /5 minutes ago/)
	assert.match(formatMessageTime('2026-12-03T14:03:00Z', 'relative', 'en', 'UTC', now), /yesterday/)
	assert.equal(formatMessageTime('nope', 'time', 'es'), 'nope')
})

test('a marker is static text, a live status or a separator with a label, and its icon and dots are decorative', { timeout: 30_000 }, async (context) => {
	const plain = await renderComponent(context, 'Marker', '<Component icon="info" label="Ana se unió" />')
	assert.match(plain, /^<div(?=[^>]*class="[^"]*\btext-ui-muted\b)(?![^>]*\srole=)/)
	assert.match(plain, /<span[^>]*aria-hidden="true"[^>]*>\s*<svg[^>]*><path d="[^"]+"/)
	assert.match(plain, />Ana se unió<\/span>/)
	const live = await renderComponent(context, 'Marker', '<Component status indicator="dots" label="Luis está escribiendo" />')
	assert.match(live, /^<div[^>]*\srole="status"/)
	assert.match(live, /<span[^>]*aria-hidden="true"[^>]*>\s*<span[^>]*><\/span>\s*<span[^>]*><\/span>\s*<span[^>]*><\/span>/)
	const spinner = await renderComponent(context, 'Marker', '<Component status indicator="spinner" label="Pensando…" />', { also: ['Spinner'] })
	assert.match(spinner, /<span[^>]*aria-hidden="true"[^>]*class="[^"]*animate/, 'the spinner is decorative')
	assert.equal([...spinner.matchAll(/role="status"/g)].length, 1, 'one live region, not two')
	const separator = classesOf(markerTheme({ variant: 'separator' }).base())
	assert.ok(separator.includes('before:flex-1') && separator.includes('after:flex-1'), 'the recipe of the separator with a label')
	assert.ok(classesOf(markerTheme({ variant: 'border' }).base()).includes('border-ui-border'))
})
