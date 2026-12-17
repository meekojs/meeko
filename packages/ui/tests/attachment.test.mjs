import assert from 'node:assert/strict'
import test from 'node:test'

import { attachmentGroupTheme } from '../dist/app/components/Attachment/Group/theme.js'
import { attachmentTheme } from '../dist/app/components/Attachment/theme.js'
import { attachmentExtension, attachmentIcons, attachmentKind, attachmentProgress, attachmentTypeLabel, focusableFromEnd, formatFileSize, formatProgress, splitFileName } from '../dist/app/utils/attachment.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

/** The page as the browser reads its attributes: `[&>img]` is written `[&amp;&gt;img]` in the markup. */
const unescape = (html) => html.replaceAll('&amp;', '&').replaceAll('&gt;', '>')
const render = async (context, attributes = '', body = '') => unescape(await renderComponent(context, 'Attachment', `<Component ${/\bname="/.test(attributes) ? '' : 'name="informe-final-2026.pdf"'} ${attributes}>${body}</Component>`))
const classesOf = (tag) => (/\sclass="([^"]*)"/.exec(tag)?.[1] ?? '').split(' ')
/** The opening tags of `name` whose markup matches `pattern`, reading the quoted attributes whole. */
const tagsOf = (html, name, pattern) => [...html.matchAll(new RegExp(`<${name}(?:"[^"]*"|[^">])*>`, 'g'))].map((match) => match[0]).filter((tag) => pattern.test(tag))

test('the kind of a file comes from its MIME type or, without a useful one, from the extension of its name', () => {
	assert.equal(attachmentKind('image/png', 'x'), 'image')
	assert.equal(attachmentKind('application/pdf', 'x'), 'text')
	assert.equal(attachmentKind('text/csv', 'x'), 'sheet')
	assert.equal(attachmentKind('application/json', 'x'), 'code')
	assert.equal(attachmentKind('application/zip', 'x'), 'archive')
	assert.equal(attachmentKind('audio/mpeg; codecs=x', 'x'), 'audio')
	assert.equal(attachmentKind(undefined, 'photo.JPG'), 'image')
	assert.equal(attachmentKind('application/octet-stream', 'clip.mp4'), 'video')
	assert.equal(attachmentKind(undefined, 'data.xlsx'), 'sheet')
	assert.equal(attachmentKind(undefined, 'backup.tar'), 'archive')
	assert.equal(attachmentKind(undefined, 'README'), 'file')
	assert.equal(attachmentKind(undefined, '.env'), 'file')
	assert.equal(attachmentExtension('archive.tar.GZ'), 'gz')
	assert.equal(attachmentExtension('.env'), '')
	assert.equal(attachmentExtension('name.'), '')
	for (const kind of ['archive', 'audio', 'code', 'file', 'image', 'sheet', 'text', 'video']) assert.ok(attachmentIcons[kind], kind)
})

test('the label of the type is the extension in capitals or the subtype of the MIME type', () => {
	assert.equal(attachmentTypeLabel('application/pdf', 'informe.pdf'), 'PDF')
	assert.equal(attachmentTypeLabel('image/svg+xml', 'README'), 'SVG')
	assert.equal(attachmentTypeLabel('application/x-tar', 'backup'), 'TAR')
	assert.equal(attachmentTypeLabel(undefined, 'README'), undefined)
	assert.equal(attachmentTypeLabel(undefined, 'a.verylongextension'), undefined)
})

for (const [focusables, fromEnd, expected] of [
	[['open', 'download', 'remove'], 0, 'remove'],
	[['open', 'download', 'remove'], 1, 'download'],
	[['remove'], 2, 'remove'],
	[[], 0, undefined],
]) {
	test(`the neighbour of a removed attachment gets focus ${fromEnd} from the end of [${focusables}]: ${expected}`, () => {
		assert.equal(focusableFromEnd(focusables, fromEnd), expected)
	})
}

for (const [type, name, expected] of [
	[undefined, 'informe v1.2', undefined],
	[undefined, 'copia.7z', '7Z'],
	[undefined, 'clip.3gp', '3GP'],
	['application/pdf', 'informe v1.2', 'PDF'],
	[undefined, 'foto.mp4', 'MP4'],
	[undefined, 'report.abcd1', 'ABCD1'],
]) {
	test(`the label of "${name}" (${type ?? 'no type'}) is ${expected ?? 'empty'}: an extension starts with a letter`, () => {
		assert.equal(attachmentTypeLabel(type, name), expected)
	})
}

test('the size is written as the language of the document writes it, in units of 1024 bytes', () => {
	assert.equal(formatFileSize(0, 'en'), '0 byte')
	assert.equal(formatFileSize(842, 'en'), '842 byte')
	assert.equal(formatFileSize(1536, 'en'), '1.5 kB')
	assert.equal(formatFileSize(1536, 'es'), '1,5 kB')
	assert.equal(formatFileSize(482_304, 'es'), '471 kB')
	assert.equal(formatFileSize(5 * 1024 * 1024, 'en'), '5 MB')
	assert.equal(formatFileSize(3.4 * 1024 * 1024 * 1024, 'en'), '3.4 GB')
	assert.equal(formatFileSize(-3, 'en'), '0 byte')
	assert.equal(formatFileSize(Number.NaN, 'en'), '0 byte')
})

test('the progress is a fraction between 0 and 1, and a percentage in the language of the document', () => {
	assert.equal(attachmentProgress(undefined), undefined)
	assert.equal(attachmentProgress(Number.NaN), undefined)
	assert.equal(attachmentProgress(-1), 0)
	assert.equal(attachmentProgress(4), 1)
	assert.equal(attachmentProgress(0.4), 0.4)
	assert.equal(formatProgress(0.456, 'en'), '46%')
	assert.match(formatProgress(0.45, 'es'), /^45\s%$/)
})

test('a long name is cut in two for the ellipsis in the middle: its extension and a few letters always show', () => {
	assert.deepEqual(splitFileName('informe-final-2026.pdf'), { head: 'informe-final-', tail: '2026.pdf' })
	assert.deepEqual(splitFileName('a.txt'), { head: 'a.txt', tail: '' })
	assert.deepEqual(splitFileName('name-without-extension-at-all'), { head: 'name-without-extensio', tail: 'n-at-all' })
	// A long extension is kept whole, with a few letters before it.
	const long = splitFileName('a-name-with-a-long.extension')
	assert.equal(long.head + long.tail, 'a-name-with-a-long.extension')
	assert.ok(long.tail.endsWith('.extension') && long.tail.length >= 13)
	// An emoji is not cut in two.
	const emoji = splitFileName('🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉.png')
	assert.equal(emoji.head + emoji.tail, '🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉.png')
	assert.ok(!/[\uD800-\uDBFF]$/.test(emoji.head))
})

test('an attachment at rest is a div with its medium, its name cut in the middle and read once, and its metadata', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'type="application/pdf" bind:bytes="482304" id="file" bind:aria-label="undefined"')
	assert.match(html, /^<div(?=[^>]*\sid="file")/)
	assert.doesNotMatch(html, /<a\b|<button\b|<progress\b/, 'nothing to press or to wait for')
	assert.match(html, /<svg[^>]*aria-hidden="true"[^>]*><path d="M9\.5 1\.75H4\.5/, 'the icon of a document')
	// The visible name is hidden from the reader, in two parts: the beginning shrinks and the end always shows.
	assert.match(html, /<span aria-hidden="true" class="flex min-w-0" title="informe-final-2026\.pdf"[^>]*><span class="[^"]*\boverflow-hidden\b[^"]*\btext-ellipsis\b[^"]*"[^>]*>informe-final-<\/span>\s*<span class="[^"]*\bflex-none\b[^"]*\bwhitespace-pre\b[^"]*"[^>]*>2026\.pdf<\/span>/)
	// And the reader gets the whole name once.
	assert.equal([...html.matchAll(/<span class="sr-only"[^>]*>informe-final-2026\.pdf<\/span>/g)].length, 1)
	assert.match(html, /<span[^>]*>471 kB<\/span>\s*<span aria-hidden="true">·<\/span>\s*<span[^>]*>PDF<\/span>/)
	assert.match(html, /<span role="status" class="sr-only"[^>]*><\/span>/, 'the region exists, empty')
	assert.doesNotMatch(html, /aria-busy/)
})

test('a name without metadata has no line of metadata', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'name="README"')
	assert.doesNotMatch(html, /text-ui-muted[^"]*"[^>]*><span/)
	assert.equal([...html.matchAll(/<p\b/g)].length, 1, 'only the name')
})

test('a thumbnail replaces the icon and has the alt that it is given, empty by default', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'src="/preview.png" alt="Captura del informe"')
	assert.match(html, /<img[^>]*\ssrc="\/preview\.png"[^>]*\salt="Captura del informe"/)
	assert.match(html, /<img[^>]*\sloading="lazy"/)
	assert.doesNotMatch(html, /<svg/)
	assert.match(await render(context, 'src="/preview.png"'), /<img[^>]*\salt=""/)
})

test('the snippet media replaces the thumbnail and the icon', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '', '<snippet name="media"><b data-own="1">X</b></snippet>')
	assert.match(html, /<b data-own="1">X<\/b>/)
	assert.doesNotMatch(html, /<svg/)
})

test('uploading shows a native <progress> that is determinate with progress, and a status in text', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'state="uploading" bind:progress="0.45"')
	assert.match(html, /<progress max="1" value="0\.45" aria-label="Subiendo informe-final-2026\.pdf" class="[^"]*\bw-full\b/)
	assert.match(html, /<span[^>]*>Subiendo… 45\s%<\/span>/)
	assert.match(html, /^<div[^>]*\saria-busy="true"/)
	assert.match(html, /<span role="status" class="sr-only"[^>]*><\/span>/, 'a percentage is not announced')
	const indeterminate = await render(context, 'state="uploading"')
	assert.match(indeterminate, /<progress max="1" aria-label=/)
	assert.doesNotMatch(indeterminate, /<progress[^>]*\svalue=/, 'without progress the bar is indeterminate')
	assert.match(indeterminate, /<span[^>]*>Subiendo…<\/span>/)
})

test('processing shows a spinner without its own name, and the text of the state', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'state="processing"')
	assert.match(html, /<span aria-hidden="true" class="[^"]*\banimate-spin\b[^"]*"/)
	assert.doesNotMatch(html, /role="status"[^>]*aria-label/, 'the spinner is decorative: the text of the state names it')
	assert.match(html, /<span[^>]*>Procesando…<\/span>/)
	assert.match(html, /aria-busy="true"/)
	assert.doesNotMatch(html, /<progress/)
})

test('an error shows its message with the border of an invalid control, a button to retry and an announcement', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'state="error" error="El servidor no responde" removable')
	assert.match(html, /^<div[^>]*class="[^"]*\bborder-ui-invalid\b/)
	assert.match(html, /<p[^>]*class="[^"]*\btone-danger\b[^"]*\btext-tone-11\b[^"]*"[^>]*>[\s\S]*<span[^>]*>El servidor no responde<\/span>/)
	assert.match(html, /<button type="button" aria-label="Reintentar informe-final-2026\.pdf"/)
	assert.match(html, /<button type="button" aria-label="Quitar informe-final-2026\.pdf"/)
	assert.match(html, /<span role="status" class="sr-only"[^>]*>informe-final-2026\.pdf: no se pudo subir\. El servidor no responde<\/span>/, 'the reason is announced too')
	assert.match(await render(context, 'state="error"'), /<span role="status" class="sr-only"[^>]*>informe-final-2026\.pdf: no se pudo subir<\/span>/, 'without a reason, only the failure')
	const fallback = await render(context, 'state="error"')
	assert.match(fallback, /<span[^>]*>No se pudo subir el archivo\.<\/span>/)
	assert.doesNotMatch(await render(context, 'state="error" bind:retryable="false"'), /Reintentar/)
	assert.doesNotMatch(await render(context, 'state="done"'), /Reintentar/)
})

test('done shows its text and a check, and announces the end of the upload', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'state="done"')
	assert.match(html, /<p[^>]*class="[^"]*\btone-success\b[^"]*"[^>]*>[\s\S]*<path d="m3\.5 8\.5 3 3 6-7"[\s\S]*<span[^>]*>Subido<\/span>/)
	assert.match(html, /<span role="status" class="sr-only"[^>]*>informe-final-2026\.pdf: subida completada<\/span>/)
	assert.doesNotMatch(html, /aria-busy/)
})

test('the actions are named with the file: remove, download (a link with `download`, not while it uploads) and their own', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'removable downloadHref="/files/informe.pdf"', '<snippet name="actions"><button type="button" data-own="1">Compartir</button></snippet>')
	assert.match(html, /<a(?=[^>]*\shref="\/files\/informe\.pdf")(?=[^>]*\sdownload="informe-final-2026\.pdf")(?=[^>]*\saria-label="Descargar informe-final-2026\.pdf")[^>]*>/)
	assert.match(html, /<button type="button" aria-label="Quitar informe-final-2026\.pdf"/)
	// Their own first, then download and remove.
	assert.ok(html.indexOf('data-own="1"') < html.indexOf('Descargar') && html.indexOf('Descargar') < html.indexOf('Quitar'))
	const labelled = await render(context, 'removable removeLabel="Descartar" downloadHref="/x" downloadLabel="Bajar"')
	assert.match(labelled, /aria-label="Descartar"/)
	assert.match(labelled, /aria-label="Bajar"/)
	const uploading = await render(context, 'state="uploading" downloadHref="/x"')
	assert.doesNotMatch(uploading, /<a\b|Descargar/)
	assert.doesNotMatch(await render(context), /Quitar|Descargar/, 'no actions unless asked')
})

test('with href the name is a link stretched over the box, and the actions stay outside it', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'href="/files/1" target="_blank" removable')
	const links = tagsOf(html, 'a', /./)
	assert.equal(links.length, 1)
	assert.match(links[0], /\shref="\/files\/1"/)
	assert.match(links[0], /\srel="noopener noreferrer"/)
	assert.ok(classesOf(links[0]).includes('after:absolute') && classesOf(links[0]).includes('after:inset-0'))
	assert.match(html, /<a[^>]*><span class="sr-only"[^>]*>informe-final-2026\.pdf<\/span><span class="sr-only"[^>]*> \(se abre en una pestaña nueva\)<\/span><\/a>/, 'its name is the name of the file, followed by the notice of the new tab')
	assert.match(html, /^<div[^>]*class="[^"]*\bhover:bg-ui-hover\b/)
	assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<button/, 'nothing interactive inside the link')
	assert.equal([...html.matchAll(/class="sr-only"/g)].length, 3, 'the name and the notice of the new tab inside the link, and the live region')
})

test('openable makes the name a button that stretches over the box, with no link', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'openable removable')
	assert.doesNotMatch(html, /<a\b/)
	const buttons = tagsOf(html, 'button', /(?<!active:)after:absolute/)
	assert.equal(buttons.length, 1)
	assert.match(buttons[0], /^<button type="button"/)
	assert.match(html, /<button[^>]*after:absolute[^>]*><span class="sr-only"[^>]*>informe-final-2026\.pdf<\/span><\/button>/)
	assert.match(html, /^<div[^>]*class="[^"]*\bhover:bg-ui-hover\b/)
	assert.doesNotMatch(await render(context), /hover:bg-ui-hover/, 'an attachment that opens nothing does not answer the pointer')
})

test('orientation, size and as choose the recipe, and ui and class add to it', { timeout: 30_000 }, async (context) => {
	const card = await render(context, 'orientation="card" size="sm" removable class="mine" bind:ui="{ media: \'my-media\', name: \'my-name\' }" as="li"')
	assert.match(card, /^<li[^>]*class="[^"]*\bflex-col\b[^"]*\brounded-lg\b[^"]*\bw-\[var\(--ui-attachment-width,var\(--ui-attachment-card-width-sm\)\)\][^"]* mine"/)
	assert.match(card, /<div[^>]*class="[^"]*\baspect-\(--ui-attachment-card-ratio\)[^"]*\bw-full\b[^"]* my-media"/)
	assert.match(card, /<p[^>]*class="[^"]*\btext-sm\b[^"]* my-name"/)
	assert.match(card, /\bend-1\.5\b[^"]*\btop-1\.5\b|\babsolute\b[^"]*\bend-1\.5\b/, 'the actions of a card float over the thumbnail')
	const row = attachmentTheme({ orientation: 'row', size: 'sm' })
	assert.ok(row.media().split(' ').includes('size-(--ui-attachment-media-size-sm)'))
	assert.ok(attachmentTheme({ orientation: 'row', size: 'md' }).media().split(' ').includes('size-(--ui-attachment-media-size-md)'))
	assert.ok(attachmentTheme({ state: 'error' }).base().split(' ').includes('border-ui-invalid'))
	assert.ok(attachmentTheme().live().split(' ').includes('sr-only'))
})

test('the actions of a card are surface buttons and the ones of a row ghost buttons', { timeout: 30_000 }, async (context) => {
	assert.match(await render(context, 'orientation="card" removable'), /<button[^>]*class="[^"]*\bbg-tone-2\b/)
	assert.doesNotMatch(await render(context, 'removable'), /<button[^>]*class="[^"]*\bbg-tone-2\b/)
})

test('a group is a list of attachments: a <ul role="list"> in a column, a grid or a row in a scroll area', { timeout: 30_000 }, async (context) => {
	const items = '<Attachment as="li" name="a.pdf" /><Attachment as="li" name="b.png" />'
	const list = unescape(await renderComponent(context, 'AttachmentGroup', `<Component aria-label="Adjuntos">${items}</Component>`, { also: ['Attachment', 'ScrollArea'] }))
	assert.match(list, /^<ul(?=[^>]*\srole="list")(?=[^>]*\saria-label="Adjuntos")[^>]*class="[^"]*\bflex-col\b[^"]*\bgap-2\b/)
	assert.equal([...list.matchAll(/<li\b/g)].length, 2)
	assert.doesNotMatch(list, /overflow-x-auto/)
	const grid = unescape(await renderComponent(context, 'AttachmentGroup', `<Component layout="grid">${items}</Component>`, { also: ['Attachment', 'ScrollArea'] }))
	assert.match(grid, /^<ul[^>]*class="[^"]*\bgrid\b[^"]*\[--ui-attachment-width:100%\]/)
	const scroll = unescape(await renderComponent(context, 'AttachmentGroup', `<Component layout="scroll" aria-label="Adjuntos" class="mine">${items}</Component>`, { also: ['Attachment', 'ScrollArea'] }))
	assert.match(scroll, /^<div[^>]*class="[^"]*\boverflow-x-auto\b[^"]*\bw-full\b/)
	const [scrolled] = tagsOf(scroll, 'ul', /./)
	assert.match(scrolled, /\srole="list"/)
	assert.match(scrolled, /\saria-label="Adjuntos"/)
	assert.ok(classesOf(scrolled).includes('flex-row') && classesOf(scrolled).includes('mine') && classesOf(scrolled).includes('[--ui-attachment-width:var(--ui-attachment-scroll-width)]'))
	assert.ok(attachmentGroupTheme({ layout: 'scroll' }).base().split(' ').includes('w-max'))
})

test('the texts are in the messages, per language, and ui.defaults.attachment and attachmentGroup are validated', () => {
	const english = resolveUIMessages('en').attachment
	assert.equal(english.remove, 'Remove {name}')
	assert.equal(english.doneAnnouncement, '{name}: upload complete')
	assert.equal(resolveUIMessages('es').attachment.remove, 'Quitar {name}')
	assert.equal(resolveUIMessages('pt', { messages: { pt: { attachment: { remove: 'Remover {name}' } } } }).attachment.remove, 'Remover {name}')
	assert.equal(resolveUIMessages('pt', { messages: { pt: { attachment: { remove: 'Remover {name}' } } } }).attachment.retry, 'Reintentar {name}', 'what is missing falls back to Spanish')
	validateDefaults({ attachment: { orientation: 'card', size: 'sm', class: 'app-attachment' }, attachmentGroup: { layout: 'grid', class: 'app-group' } })
	assert.throws(() => validateDefaults({ attachment: { orientation: 'column' } }), /invalid defaults\.attachment\.orientation/)
	assert.throws(() => validateDefaults({ attachmentGroup: { layout: 'masonry' } }), /invalid defaults\.attachmentGroup\.layout/)
})
