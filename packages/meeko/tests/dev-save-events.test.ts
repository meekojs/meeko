import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, open, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

import { completeSaveEvents } from '../src/framework/dev-watch.ts'
import { meeko } from '../src/vite.ts'
import { tempProject } from './helpers/temp-project.ts'

/** A watched file with `text`, and the text it held at each `change` that the listeners received. */
async function watchedFile(context: TestContext, text: string) {
	const file = join(await tempProject(context, 'dev-saves'), 'page.meeko')
	writeFileSync(file, text)
	context.mock.timers.enable({ apis: ['setTimeout'] })
	const watcher = new EventEmitter()
	completeSaveEvents(watcher)
	const seen: string[] = []
	const all: string[] = []
	watcher.on('change', (path: string) => seen.push(readFileSync(path, 'utf8')))
	watcher.on('all', (event: string) => all.push(event))
	/** As chokidar does: the event, and then `all`. */
	const announce = (event = 'change') => {
		watcher.emit(event, file)
		watcher.emit('all', event, file)
	}
	/** Lets every wait of the watcher end, one millisecond at a time so that a timer can start another. */
	const settle = () => {
		for (let elapsed = 0; elapsed < 1_000; elapsed++) context.mock.timers.tick(1)
	}
	return { file, seen, all, announce, settle }
}

test('a save announced while the file is still empty reaches the listeners once, with its text', async (context) => {
	const { file, seen, all, announce, settle } = await watchedFile(context, '')
	announce()
	assert.deepEqual(seen, [], 'the listeners would read an empty file')
	writeFileSync(file, 'saved')
	settle()
	assert.deepEqual(seen, ['saved'])
	assert.deepEqual(all, ['change'])
})

test('a save whose event the watcher dropped, right after another, is announced', async (context) => {
	const { file, seen, announce, settle } = await watchedFile(context, 'first')
	announce()
	writeFileSync(file, 'second save')
	settle()
	assert.deepEqual(seen, ['first', 'second save'])
})

test('a complete save is announced at once and only once', async (context) => {
	const { seen, all, announce, settle } = await watchedFile(context, 'saved')
	announce()
	assert.deepEqual(seen, ['saved'])
	settle()
	assert.deepEqual(seen, ['saved'])
	assert.deepEqual(all, ['change'])
})

test('a file emptied on purpose is announced empty', async (context) => {
	const { seen, announce, settle } = await watchedFile(context, '')
	announce()
	settle()
	assert.deepEqual(seen, [''])
})

test('a file removed after its save is not announced again', async (context) => {
	const { file, seen, all, announce, settle } = await watchedFile(context, 'saved')
	announce()
	rmSync(file)
	announce('unlink')
	settle()
	assert.deepEqual(seen, ['saved'])
	assert.deepEqual(all, ['change', 'unlink'])
})

test('Vite announces a component written 30 ms after its file was emptied with its text', { timeout: 30_000 }, async (context) => {
	let server: ViteDevServer | undefined
	const root = await tempProject(context, 'dev-slow-save', () => server?.close())
	const page = (text: string) => `<template><p>${text}</p></template>\n`
	const file = join(root, 'app', 'components', 'Note.meeko')
	await mkdir(join(root, 'app', 'components'), { recursive: true })
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(file, page('before'))
	server = await createServer({ root, configFile: false, logLevel: 'silent', plugins: [meeko()], server: { middlewareMode: true, ws: false } })
	const { watcher } = server
	if (!(watcher as typeof watcher & { _readyEmitted?: boolean })._readyEmitted) await once(watcher, 'ready')
	// The directory is listed before its native watch has settled.
	await new Promise((done) => setTimeout(done, 200))
	const announced = once(watcher, 'change').then(() => readFile(file, 'utf8'))
	const handle = await open(file, 'w')
	await new Promise((done) => setTimeout(done, 30))
	await handle.writeFile(page('after'))
	await handle.close()
	assert.equal(await announced, page('after'))
})
