import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, Schema, ServerApp } from '../src/framework-server.ts'

import { createServerApp, defineApiRoute, defineServerRuntime, detectFileType, MemorySessionStore, safeFileName, SessionManager, UploadedFile } from '../src/framework-server.ts'

const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]
const bytes = (...parts: (number[] | string)[]): Uint8Array<ArrayBuffer> => new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? [...new TextEncoder().encode(part)] : part)))

test('detectFileType reads the type from the first bytes, never from the name or the declared type', async () => {
	const cases: [label: string, content: Uint8Array<ArrayBuffer>, expected: string | undefined][] = [
		['png', bytes(png), 'image/png'],
		['jpeg', bytes([0xff, 0xd8, 0xff, 0xe0, 0, 16]), 'image/jpeg'],
		['gif', bytes('GIF89a', [1, 0]), 'image/gif'],
		['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'image/webp'],
		['avif', bytes([0, 0, 0, 28], 'ftypavif', [0, 0, 0, 0]), 'image/avif'],
		['pdf', bytes('%PDF-1.7\n'), 'application/pdf'],
		['zip', bytes([0x50, 0x4b, 0x03, 0x04, 20, 0]), 'application/zip'],
		['gzip', bytes([0x1f, 0x8b, 0x08, 0]), 'application/gzip'],
		['utf-8 text with a BOM and accents', bytes([0xef, 0xbb, 0xbf], 'nombre;año\nÁlvaro;1990\n'), 'text/plain'],
		['html', bytes('  <!DOCTYPE html><p>hola'), 'text/html'],
		['html without doctype', bytes('<script>alert(1)</script>'), 'text/html'],
		['svg', bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'image/svg+xml'],
		['xml', bytes('<?xml version="1.0"?><feed/>'), 'application/xml'],
		['binary with NUL bytes', bytes([0x00, 0x01, 0x02, 0x41]), undefined],
		['invalid utf-8', bytes([0x41, 0xc3, 0x28]), undefined],
		['empty', bytes(), undefined],
	]
	for (const [label, content, expected] of cases) {
		// The name and the declared type lie: only the bytes count.
		assert.equal(await detectFileType(new File([content], 'photo.png', { type: 'image/png' })), expected, label)
	}
})

test('detectFileType keeps text whose sniffed window ends in the middle of a character', async () => {
	// 4095 ASCII bytes and then a two-byte "ñ": the window of 4096 bytes cuts it in half.
	assert.equal(await detectFileType(new File(['a'.repeat(4095) + 'ñ'], 'a.txt')), 'text/plain')
})

test('safeFileName keeps only a harmless base name', () => {
	const cases: [input: string, expected: string][] = [
		['informe.pdf', 'informe.pdf'],
		['../../etc/passwd', 'passwd'],
		['..\\..\\Windows\\win.ini', 'win.ini'],
		['C:\\fakepath\\foto.jpg', 'foto.jpg'],
		['/var/www/../shell.php', 'shell.php'],
		['..', 'file'],
		['', 'file'],
		['.htaccess', 'htaccess'],
		['nota.txt\u0000.exe', 'nota.txt.exe'],
		['línea\r\nnueva.txt', 'línea nueva.txt'],
		['factura\u202Efdp.exe', 'facturafdp.exe'],
		['cero\u200Bancho.txt', 'ceroancho.txt'],
		['a<b>c:d"e|f?g*h.txt', 'a_b_c_d_e_f_g_h.txt'],
		['espacios   y\ttab.txt', 'espacios y tab.txt'],
		['final con punto. . ', 'final con punto'],
		['CON', '_CON'],
		['con.txt', '_con.txt'],
		['LPT9.tar.gz', '_LPT9.tar.gz'],
		['console.txt', 'console.txt'],
		['Cafe\u0301.png', 'Café.png'],
		['日本語のファイル.pdf', '日本語のファイル.pdf'],
		['\uD800roto.txt', 'roto.txt'],
	]
	for (const [input, expected] of cases) assert.equal(safeFileName(input), expected, JSON.stringify(input))
})

test('safeFileName cuts a long name to 255 bytes of UTF-8 and keeps its extension', () => {
	const name = safeFileName(`${'ñ'.repeat(300)}.pdf`)
	assert.ok(new TextEncoder().encode(name).length <= 255)
	assert.ok(name.endsWith('ñ.pdf'))
})

test('safeFileName reads a very long name at once', () => {
	const started = performance.now()
	assert.equal(safeFileName(`${'a'.repeat(80_000)}.pdf`), `${'a'.repeat(251)}.pdf`)
	assert.equal(safeFileName(`a${'.'.repeat(80_000)}b`), `a${'.'.repeat(253)}b`)
	assert.equal(safeFileName(`a${'\u0301'.repeat(150_000)}${'\u0316'.repeat(150_000)}.pdf`), `\u00e1${'\u0301'.repeat(29)}.pdf`)
	assert.ok(performance.now() - started < 5000)
})

// The server side: declared rules per file field of a native form.

type Upload = { avatar?: File; docs?: File[]; title?: string }
const received: Upload[] = []
const uploadSchema: Schema<Upload> = {
	'~standard': {
		version: 1,
		validate(value) {
			const input = value as Upload
			if (input.title === 'mal') return { issues: [{ message: 'Título no válido.', path: [{ key: 'title' }] }] }
			return { value: input }
		},
	},
}

const origin = 'http://local.test'
const route = (form: object) => ({ default: defineApiRoute({ body: uploadSchema, status: 204, form: form as never, handler: ({ body }) => void received.push(body) }) })
const modules: Record<string, unknown> = {
	'/app/pages/upload.meeko': { renderWithState: () => ({ html: '<p>upload</p>', state: {} }) },
	'/server/api/avatar.post.ts': route({ files: { avatar: { accept: ['image/png', 'image/jpeg'], maxBytes: 64 }, docs: { accept: ['application/pdf'], maxFiles: 2, messages: { count: 'Dos como mucho.' } } } }),
	'/server/api/bad-accept.post.ts': route({ files: { avatar: { accept: ['image/*'] } } }),
	'/server/api/bad-size.post.ts': route({ files: { avatar: { maxBytes: 0 } } }),
}
const manifest: AppManifest = {
	version: 1,
	routes: [{ id: '/upload', file: '/app/pages/upload.meeko', layouts: [] }],
	server: {
		api: ['avatar', 'bad-accept', 'bad-size'].map((name) => ({ kind: 'api' as const, file: `/server/api/${name}.post.ts`, pathname: `/api/${name}`, method: 'POST', clientKey: name })),
		rpc: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

async function app(): Promise<ServerApp> {
	const runtime = defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), onError: () => {} }))
	return createServerApp({ manifest, production: false, runtime, load: async (key) => modules[key] })
}

function form(fields: Record<string, string | File | File[]>): FormData {
	const data = new FormData()
	data.set('return', '/upload')
	for (const [name, value] of Object.entries(fields)) for (const item of Array.isArray(value) ? value : [value]) data.append(name, item)
	return data
}

/** Posts a form and returns the code and issues of its flash cookie (`ok` on success). */
async function submit(server: ServerApp, path: string, data: FormData): Promise<{ code: string; issues?: unknown }> {
	const response = await server.fetch(new Request(`${origin}${path}`, { method: 'POST', body: data, headers: { origin } }))
	assert.equal(response.status, 303)
	const cookie = response.headers.getSetCookie().find((value) => value.startsWith('meeko-form='))!
	const flash = JSON.parse(Buffer.from(cookie.slice(cookie.indexOf('=') + 1, cookie.indexOf(';')), 'base64url').toString('utf8')) as { ok: boolean; code?: string; issues?: unknown }
	return { code: flash.ok ? 'ok' : flash.code!, ...(flash.issues ? { issues: flash.issues } : {}) }
}

test('declared file fields are checked on the server by their bytes, size, count and field', async () => {
	const server = await app()
	const image = (name: string, size = png.length) =>
		new File(
			[
				bytes(
					png,
					Array.from({ length: size - png.length }, () => 0),
				),
			],
			name,
			{ type: 'image/png' },
		)
	const pdf = (name: string) => new File([bytes('%PDF-1.4\n')], name, { type: 'application/pdf' })
	const html = new File(['<html><script>alert(1)</script></html>'], 'cat.png', { type: 'image/png' })
	const typeIssue = { path: 'avatar', message: 'Tipo de archivo no permitido.' }
	const cases: [label: string, fields: Record<string, string | File | File[]>, expected: { code: string; issues?: unknown }][] = [
		['a real png', { avatar: image('yo.png') }, { code: 'ok' }],
		['html disguised as png by name and Content-Type', { avatar: html }, { code: 'INVALID_BODY', issues: [typeIssue] }],
		['a pdf where only images go', { avatar: pdf('yo.png') }, { code: 'INVALID_BODY', issues: [typeIssue] }],
		['over maxBytes', { avatar: image('big.png', 65) }, { code: 'INVALID_BODY', issues: [{ path: 'avatar', message: 'El archivo es demasiado grande.' }] }],
		['two files where one goes', { avatar: [image('a.png'), image('b.png')] }, { code: 'INVALID_BODY', issues: [{ path: 'avatar', message: 'Demasiados archivos.' }] }],
		['maxFiles with its own message', { docs: [pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')] }, { code: 'INVALID_BODY', issues: [{ path: 'docs', message: 'Dos como mucho.' }] }],
		['a file in an undeclared field', { title: new File(['x'], 'x.txt') }, { code: 'FILES_NOT_ALLOWED' }],
		['a body without files', { title: 'hola' }, { code: 'ok' }],
		['an empty file input', { title: 'hola', avatar: new File([], '') }, { code: 'ok' }],
		['file and schema issues together', { title: 'mal', avatar: html }, { code: 'INVALID_BODY', issues: [typeIssue, { path: 'title', message: 'Título no válido.' }] }],
	]
	for (const [label, fields, expected] of cases) assert.deepEqual(await submit(server, '/api/avatar', form(fields)), expected, label)
	await server.close()
})

test('a valid upload reaches the schema and the handler with a safe name, the detected type and the original name apart', async () => {
	received.length = 0
	const server = await app()
	const photo = new File([bytes(png)], '../../a\u202Egnp.exe', { type: 'text/html' })
	const pdf = (name: string) => new File([bytes('%PDF-1.4\n')], name)
	assert.equal((await submit(server, '/api/avatar', form({ avatar: photo, docs: [pdf('C:\\x\\CON.pdf'), pdf('b.pdf')] }))).code, 'ok')
	const { avatar, docs } = received[0]!
	assert.ok(avatar instanceof UploadedFile && avatar instanceof File)
	assert.equal(avatar.name, 'agnp.exe')
	assert.equal(avatar.originalName, '../../a\u202Egnp.exe')
	assert.equal(avatar.type, 'image/png', 'the detected type, not the declared one')
	// Bun adds the charset to a text file when it writes the body.
	assert.equal(avatar.clientType.replace(';charset=utf-8', ''), 'text/html')
	assert.deepEqual(new Uint8Array(await avatar.arrayBuffer()), bytes(png))
	assert.deepEqual(
		docs!.map((file) => file.name),
		['_CON.pdf', 'b.pdf'],
	)
	await server.close()
})

test('invalid file rules are a server fault', async () => {
	const server = await app()
	for (const path of ['/api/bad-accept', '/api/bad-size']) {
		assert.equal((await submit(server, path, form({ title: 'hola' }))).code, 'INVALID_FORM_OPTIONS', path)
	}
	await server.close()
})
