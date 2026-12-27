import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { type watch as fsWatch, type FSWatcher } from 'node:fs'
import { appendFile, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { mock } from 'node:test'
import { pathToFileURL } from 'node:url'

import { createSettleDebounce, findLinkedMeeko, findLinkedPackages, linkWatchEnabled, warnLinkedMeekoRebuilds, watchLinkedMeeko } from '../src/framework/dev-link.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

/** A junction on Windows (no privilege needed), a directory symlink elsewhere. */
const link = (target: string, path: string) => symlink(target, path, process.platform === 'win32' ? 'junction' : 'dir')

/** Writes a minimal `@meekojs/meeko` package at `directory`. */
async function fakeMeeko(directory: string): Promise<void> {
	await mkdir(join(directory, 'dist'), { recursive: true })
	await writeFile(join(directory, 'package.json'), JSON.stringify({ name: '@meekojs/meeko', type: 'module', exports: { '.': { default: './dist/index.js' } } }))
	await writeFile(join(directory, 'dist', 'index.js'), 'export {};\n')
}

async function sandbox(context: { after(fn: () => Promise<void>): void }): Promise<string> {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'meeko-dev-link-')))
	context.after(() => removeDirectory(root))
	return root
}

test('a Meeko installed in node_modules is not linked', async (context) => {
	const root = await sandbox(context)
	const app = join(root, 'app')
	await fakeMeeko(join(app, 'node_modules', '@meekojs', 'meeko'))
	assert.equal(findLinkedMeeko(app), undefined)
})

test('a Meeko in the pnpm store, reached through a link, is not linked', async (context) => {
	const root = await sandbox(context)
	const app = join(root, 'app')
	// pnpm's layout: node_modules/@meekojs/meeko links into node_modules/.pnpm.
	const store = join(app, 'node_modules', '.pnpm', '@meekojs+meeko@1.2.0', 'node_modules', '@meekojs', 'meeko')
	await fakeMeeko(store)
	await mkdir(join(app, 'node_modules', '@meekojs'), { recursive: true })
	await link(store, join(app, 'node_modules', '@meekojs', 'meeko'))
	assert.equal(findLinkedMeeko(app), undefined)
	// A store shared by a workspace, above the app's own node_modules.
	const workspace = join(root, 'workspace')
	const shared = join(workspace, 'node_modules', '.pnpm', '@meekojs+meeko@1.2.0', 'node_modules', '@meekojs', 'meeko')
	await fakeMeeko(shared)
	const nested = join(workspace, 'apps', 'web')
	await mkdir(join(nested, 'node_modules', '@meekojs'), { recursive: true })
	await link(shared, join(nested, 'node_modules', '@meekojs', 'meeko'))
	assert.equal(findLinkedMeeko(nested), undefined)
})

test('a Meeko linked from a checkout is found with its dist', async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const app = join(root, 'app')
	await mkdir(join(app, 'node_modules', '@meekojs'), { recursive: true })
	await link(checkout, join(app, 'node_modules', '@meekojs', 'meeko'))
	assert.deepEqual(findLinkedMeeko(app), { directory: checkout, dist: join(checkout, 'dist') })
	// From a subdirectory of the app too, as Node resolves it.
	await mkdir(join(app, 'app', 'pages'), { recursive: true })
	assert.deepEqual(findLinkedMeeko(join(app, 'app', 'pages')), { directory: checkout, dist: join(checkout, 'dist') })
})

test('an app that does not resolve Meeko has nothing to watch', async (context) => {
	const root = await sandbox(context)
	const app = join(root, 'app')
	await mkdir(app, { recursive: true })
	assert.equal(findLinkedMeeko(app), undefined)
	assert.equal(findLinkedMeeko(join(root, 'missing')), undefined)
})

test('MEEKO_LINK_WATCH=0 and a supervised server turn the link watch off', () => {
	assert.equal(linkWatchEnabled({}), true)
	assert.equal(linkWatchEnabled({ MEEKO_LINK_WATCH: '1' }), true)
	assert.equal(linkWatchEnabled({ MEEKO_LINK_WATCH: '0' }), false)
	assert.equal(linkWatchEnabled({ MEEKO_DEV_SUPERVISED: '1' }), false)
})

test('the settle debounce runs once after the last trigger', (context) => {
	context.mock.timers.enable({ apis: ['setTimeout'] })
	const run = mock.fn()
	const debounce = createSettleDebounce(400, run)
	// A build writes files in bursts; each write extends the quiet period.
	for (let index = 0; index < 50; index++) {
		debounce.trigger()
		context.mock.timers.tick(100)
	}
	assert.equal(run.mock.callCount(), 0)
	assert.equal(debounce.pending, true)
	context.mock.timers.tick(299)
	assert.equal(run.mock.callCount(), 0)
	context.mock.timers.tick(1)
	assert.equal(run.mock.callCount(), 1)
	assert.equal(debounce.pending, false)
	// A later build restarts again.
	debounce.trigger()
	context.mock.timers.tick(400)
	assert.equal(run.mock.callCount(), 2)
	// A cancelled run never happens.
	debounce.trigger()
	debounce.cancel()
	context.mock.timers.tick(1000)
	assert.equal(run.mock.callCount(), 2)
	assert.equal(debounce.pending, false)
})

const pause = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds))

async function until(condition: () => boolean, message: () => string, timeout = 10_000): Promise<void> {
	const start = Date.now()
	while (!condition()) {
		if (Date.now() - start > timeout) throw new Error(message())
		await pause(25)
	}
}

test('the link watch reports writes to the linked build, not reads of it', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	await mkdir(join(checkout, 'dist', 'framework'), { recursive: true })
	const server = join(checkout, 'dist', 'framework', 'server.js')
	await writeFile(server, 'export {};\n')
	const files = [join(checkout, 'package.json'), join(checkout, 'dist', 'index.js'), server]
	// Last read hours ago: Windows updates the access time on the next read and reports it as a
	// change (with access time updates on), as when a fresh `meeko dev` loads a build from yesterday.
	const hoursAgo = new Date(Date.now() - 3 * 3_600_000)
	for (const file of files) await utimes(file, hoursAgo, (await stat(file)).mtime)
	await pause(200)
	let changes = 0
	const watcher = watchLinkedMeeko({ directory: checkout, dist: join(checkout, 'dist') }, () => {
		changes++
	})
	context.after(() => watcher.close())
	await pause(300)
	for (const file of files) await readFile(file)
	await readdir(join(checkout, 'dist'), { recursive: true })
	await pause(800)
	assert.equal(changes, 0, 'Reading the build is not a rebuild')
	await appendFile(server, '\n')
	await until(
		() => changes > 0,
		() => 'A write to dist was not reported',
	)
	const afterWrite = changes
	await writeFile(join(checkout, 'dist', 'added.js'), 'export {};\n')
	await until(
		() => changes > afterWrite,
		() => 'A new file in dist was not reported',
	)
	const afterAdd = changes
	await writeFile(files[0]!, `${await readFile(files[0]!, 'utf8')}\n`)
	await until(
		() => changes > afterAdd,
		() => 'A change of package.json was not reported',
	)
})

test('an unsupervised dev warns once per settled rebuild of the linked Meeko', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const previous = process.env.MEEKO_LINK_WATCH
	process.env.MEEKO_LINK_WATCH = '0'
	context.after(() => {
		if (previous === undefined) delete process.env.MEEKO_LINK_WATCH
		else process.env.MEEKO_LINK_WATCH = previous
	})
	const lines: string[] = []
	const warning = warnLinkedMeekoRebuilds(
		{ directory: checkout, dist: join(checkout, 'dist') },
		(text) => {
			lines.push(text)
		},
		150,
		{ loadedAt: Date.now() },
	)
	context.after(() => warning.close())
	await pause(300)
	// A build writes in bursts: one warning once it settles.
	const index = join(checkout, 'dist', 'index.js')
	for (let round = 0; round < 5; round++) {
		await appendFile(index, '\n')
		await pause(40)
	}
	await until(
		() => lines.length > 0,
		() => 'The rebuild was not reported',
	)
	await pause(600)
	assert.equal(lines.length, 1, lines.join(''))
	assert.equal(lines[0], `[meeko] Meeko enlazado cambió (${join(checkout, 'dist')}), pero este meeko dev no se reinicia solo (MEEKO_LINK_WATCH=0): ` + 'el servidor sigue con el código anterior y el navegador recibe el nuevo. Reinicia meeko dev.\n')
	// The next build warns again; a closed warning stays quiet.
	await appendFile(index, '\n')
	await until(
		() => lines.length === 2,
		() => `The second rebuild was not reported: ${lines.join('')}`,
	)
	warning.close()
	await appendFile(index, '\n')
	await pause(600)
	assert.equal(lines.length, 2)
})

test('findLinkedPackages finds the linked packages built for Meeko, also through another one', async (context) => {
	const root = await sandbox(context)
	const app = join(root, 'apps', 'site')
	const write = async (directory: string, manifest: object, dist = true): Promise<void> => {
		await mkdir(dist ? join(directory, 'dist') : directory, { recursive: true })
		await writeFile(join(directory, 'package.json'), JSON.stringify(manifest))
	}
	await write(app, { dependencies: { '@meekojs/docs': 'workspace:*', 'plain-tool': 'workspace:*', registry: '1.0.0' } }, false)
	await write(join(root, 'packages', 'docs'), { name: '@meekojs/docs', peerDependencies: { '@meekojs/meeko': '*' }, dependencies: { '@meekojs/ui': 'workspace:*' } }, false)
	await write(join(root, 'packages', 'ui'), { name: '@meekojs/ui', peerDependencies: { '@meekojs/meeko': '*' }, dependencies: { '@meekojs/docs': 'workspace:*' } })
	await write(join(root, 'packages', 'plain'), { name: 'plain-tool' })
	await write(join(app, 'node_modules', 'registry'), { name: 'registry', dependencies: { '@meekojs/meeko': '*' } })
	await mkdir(join(app, 'node_modules', '@meekojs'), { recursive: true })
	await link(join(root, 'packages', 'docs'), join(app, 'node_modules', '@meekojs', 'docs'))
	await link(join(root, 'packages', 'plain'), join(app, 'node_modules', 'plain-tool'))
	await mkdir(join(root, 'packages', 'docs', 'node_modules', '@meekojs'), { recursive: true })
	await link(join(root, 'packages', 'ui'), join(root, 'packages', 'docs', 'node_modules', '@meekojs', 'ui'))
	await mkdir(join(root, 'packages', 'ui', 'node_modules', '@meekojs'), { recursive: true })
	// A cycle between linked packages ends: each one is visited once.
	await link(join(root, 'packages', 'docs'), join(root, 'packages', 'ui', 'node_modules', '@meekojs', 'docs'))
	const ui = join(root, 'packages', 'ui')
	// `docs` has no `dist`, `plain-tool` does not use Meeko and `registry` is an install.
	assert.deepEqual(findLinkedPackages(app), [{ directory: ui, dist: join(ui, 'dist') }])
	assert.deepEqual(findLinkedPackages(join(root, 'missing')), [])
})

/** A supervisor whose server fails while `ready` is missing, as one that reads a `dist` halfway. */
async function supervisor(context: { after(fn: () => Promise<void>): void }, options: { burst?: 'meeko' | 'ui'; failAfter?: number; falseEvents?: boolean; gated?: boolean; late?: boolean; pausing?: boolean; ready?: boolean; slowClose?: number } = {}) {
	const root = await sandbox(context)
	const meeko = join(root, 'meeko')
	const ui = join(root, 'ui')
	await mkdir(join(meeko, 'dist'), { recursive: true })
	await mkdir(join(ui, 'dist'), { recursive: true })
	const ready = join(root, 'ready')
	const log = join(root, 'log')
	const gate = join(root, 'gate-')
	const settled = join(root, 'settled')
	if (options.ready) await writeFile(ready, '')
	await writeFile(log, '')
	const script = join(root, 'supervisor.mts')
	const module = pathToFileURL(resolve('src/framework/dev-link.ts')).href
	await writeFile(
		script,
		`import { EventEmitter } from "node:events";
import { appendFileSync, existsSync, readFileSync, watch, writeFileSync } from "node:fs";
import { isSupervisedDevelopment, linkVerifyDelay, runSupervisedDevelopment, superviseDevelopment } from ${JSON.stringify(module)};
const log = ${JSON.stringify(log)};
// The real watch, which logs "settled" once the supervisor has judged every event it got. Timers of one
// duration run in the order they were set, so this one runs after the one each event set or extended.
let judging = 0;
const reporting = (path, options, listener) => watch(path, options, (event, name) => {
  listener(event, name);
  judging++;
  setTimeout(() => { if (--judging === 0) appendFileSync(log, "settled\\n"); }, linkVerifyDelay);
});
// What a read looks like on Windows: an event without a name, with nothing written. The events keep
// coming, so their quiet period never ends.
const falseEvents = (_path, _options, listener) => {
  const timer = setInterval(() => listener("change", null), 40);
  return Object.assign(new EventEmitter(), { close() { clearInterval(timer); } });
};
${
	options.burst
		? `// The real watch, and a build that writes every 40 ms, less than the quiet period, until the test ends it. Each
// write is told in the tick that makes it: a machine that stalls delays the write and the quiet period alike,
// and the write, due first, extends it.
const bursting = (path, options, listener) => {
  if (path === ${JSON.stringify(join(options.burst === 'ui' ? ui : meeko, 'dist'))}) {
    let writes = 0;
    const timer = setInterval(() => {
      if (existsSync(${JSON.stringify(settled)})) return clearInterval(timer);
      writeFileSync(path + "/index.js", "export const at = " + ++writes + ";\\n");
      listener("rename", "index.js");
    }, 40);
  }
  return watch(path, options, listener);
};`
		: ''
}
${
	options.late
		? `// The real watch with every event held until the next server has started, as Windows can deliver them
// late. "settled" is logged once the supervisor has judged them and the restart they would cause has begun.
const held = [];
let started = false;
let holding;
const late = (path, options, listener) => {
  holding ??= setInterval(() => {
    if (readFileSync(log, "utf8").split("\\n").filter((line) => line === "start").length < 2) return;
    clearInterval(holding);
    started = true;
    for (const deliver of held.splice(0)) deliver();
    setTimeout(() => setTimeout(() => appendFileSync(log, "settled\\n"), linkVerifyDelay), linkVerifyDelay);
  }, 10);
  return watch(path, options, (event, name) => {
    if (started) listener(event, name);
    else held.push(() => listener(event, name));
  });
};`
		: ''
}
// The real watch, except the watch of the linked dist after its first event, which it passes on: then five
// events without a name, each when the quiet period of the last one ends, a build that pauses longer than that
// period and goes on writing. Each one is sent right after the supervisor judged the last one, so at each check
// of the restart one is waiting to be judged, whatever the clock of the machine. "settled" is logged with the
// last one, before the restart can begin.
const linkedDist = ${JSON.stringify(meeko)} + "/dist";
let paused = false;
const pausing = (path, options, listener) => watch(path, options, (event, name) => {
  if (path !== linkedDist) return listener(event, name);
  if (paused) return;
  paused = true;
  listener(event, name);
  let left = 5;
  const goOn = () => {
    listener("change", null);
    if (--left === 0) appendFileSync(log, "settled\\n");
    else setTimeout(goOn, linkVerifyDelay);
  };
  setTimeout(goOn, linkVerifyDelay);
});
if (isSupervisedDevelopment()) {
  appendFileSync(log, "start\\n");
  await new Promise((done) => setTimeout(done, ${options.failAfter ?? 0}));
  ${
		options.gated
			? `// Each server fails when the test opens the gate of its start.
  const gate = ${JSON.stringify(gate)} + readFileSync(log, "utf8").split("\\n").filter((line) => line === "start").length;
  while (!existsSync(gate)) await new Promise((done) => setTimeout(done, 10));`
			: ''
	}
  await runSupervisedDevelopment(async () => {
    if (!existsSync(${JSON.stringify(ready)})) throw new Error("halfway");
    appendFileSync(log, "ready\\n");
    return {};
  }, async () => { await new Promise((done) => setTimeout(done, ${options.slowClose ?? 0})); }).catch(() => { appendFileSync(log, "fail\\n"); process.exit(1); });
} else {
  // Each restart in the log, in order with "settled": the output reaches the test later.
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    if (String(chunk).includes("reiniciando")) appendFileSync(log, "restart\\n");
    return write(chunk, ...rest);
  };
  const dir = (directory) => ({ directory, dist: directory + "/dist" });
  // The quiet period of the restart is the one of the watch: the wrappers above count on timers of one duration.
  process.exitCode = await superviseDevelopment(dir(${JSON.stringify(meeko)}), { delay: linkVerifyDelay, stopTimeout: 1000, related: [dir(${JSON.stringify(ui)})]${options.burst ? ', watch: bursting' : options.falseEvents ? ', watch: falseEvents' : options.gated ? ', watch: reporting' : options.late ? ', watch: late' : options.pausing ? ', watch: pausing' : ''} });
}
`,
	)
	const running = spawn(process.execPath, ['--import', 'tsx', script], { cwd: resolve('.'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
	let output = ''
	running.stdout.on('data', (chunk: Buffer) => {
		output += chunk.toString()
	})
	running.stderr.on('data', (chunk: Buffer) => {
		output += chunk.toString()
	})
	const exited = new Promise<number | null>((done) => {
		running.once('exit', (code) => done(code))
	})
	context.after(async () => {
		running.kill()
		await exited
	})
	const lines = async (): Promise<string[]> => (await readFile(log, 'utf8')).split('\n').filter(Boolean)
	const count = async (line: string): Promise<number> => (await lines()).filter((item) => item === line).length
	const until = async (line: string, times: number): Promise<void> => {
		const start = Date.now()
		while ((await count(line)) < times) {
			if (Date.now() - start > 30_000) throw new Error(`${times} × ${line} did not arrive: ${(await lines()).join()}\n${output}`)
			await new Promise((done) => setTimeout(done, 25))
		}
	}
	return { meeko, ui, ready, lines, count, until, exited, settle: () => writeFile(settled, ''), open: (start: number) => writeFile(`${gate}${start}`, ''), output: () => output }
}

test('a server that fails on a package being written comes back when that package settles', { timeout: 90_000 }, async (context) => {
	const { meeko, ui, ready, count, until, output } = await supervisor(context, { ready: true })
	await until('ready', 1)
	// Meeko is rebuilt and the restart finds `@meekojs/ui` halfway. Before, nothing else restarted it.
	await rm(ready)
	await writeFile(join(meeko, 'dist', 'index.js'), 'export {};\n')
	await until('fail', 1)
	await new Promise((done) => setTimeout(done, 500))
	assert.equal(await count('start'), 2, 'nothing was written since it started: it is not retried')
	assert.match(output(), /próximo cambio de .*meeko.*ui/s)
	await writeFile(join(ui, 'dist', 'index.js'), 'export {};\n')
	await writeFile(ready, '')
	await until('ready', 2)
	// A build of that package does not restart a healthy server.
	await writeFile(join(ui, 'dist', 'index.js'), 'export const again = 1;\n')
	await new Promise((done) => setTimeout(done, 500))
	assert.equal(await count('start'), 3)
})

test('a server that read a package while it was written starts again by itself, waiting for it to settle', { timeout: 90_000 }, async (context) => {
	const { ui, ready, count, until } = await supervisor(context, { failAfter: 800 })
	await until('start', 1)
	await writeFile(join(ui, 'dist', 'index.js'), 'export {};\n')
	await until('fail', 1)
	await writeFile(ready, '')
	await until('ready', 1)
	assert.equal(await count('start'), 2)
})

test('a first server that fails with nothing written ends the supervisor with its code', { timeout: 90_000 }, async (context) => {
	const { count, exited } = await supervisor(context)
	assert.equal(await exited, 1)
	assert.equal(await count('start'), 1)
})

for (const [name, directory] of [
	['a related package', 'ui'],
	['the linked Meeko', 'meeko'],
] as const) {
	test(`a first server that fails during a burst of writes of ${name} starts again once it settles`, { timeout: 90_000 }, async (context) => {
		const running = await supervisor(context, { burst: directory, failAfter: 1000 })
		let code: number | null | undefined
		void running.exited.then((value) => {
			code = value
		})
		await running.until('fail', 1)
		await pause(600)
		assert.equal(code, undefined, `A burst whose quiet period has not ended counts as written\n${running.output()}`)
		assert.equal(await running.count('start'), 1, `Nothing starts while the package is written\n${running.output()}`)
		await writeFile(running.ready, '')
		await running.settle()
		await running.until('ready', 1)
		assert.equal(await running.count('start'), 2, running.output())
	})
}

test('a server started again after a write is not restarted by the late events of that write', { timeout: 90_000 }, async (context) => {
	// The events arrive after the retry has started the next server, which already loaded the write.
	const { count, meeko, output, ready, until } = await supervisor(context, { failAfter: 1000, late: true })
	await until('start', 1)
	await writeFile(join(meeko, 'dist', 'index.js'), 'export const written = 1;\n')
	await until('fail', 1)
	await writeFile(ready, '')
	await until('ready', 1)
	await until('settled', 1)
	assert.equal(await count('restart'), 1, output())
	assert.equal(await count('start'), 2, output())
})

test('a write while the previous server closes ends in a single new server', { timeout: 90_000 }, async (context) => {
	// The server takes longer to close than the quiet period, so the restart of the second write is asked for mid-close.
	const { count, lines, meeko, output, until } = await supervisor(context, { ready: true, slowClose: 1200 })
	await until('ready', 1)
	await writeFile(join(meeko, 'dist', 'index.js'), 'export const written = 1;\n')
	await until('restart', 1)
	await writeFile(join(meeko, 'dist', 'index.js'), 'export const written = 2;\n')
	await until('ready', 2)
	// Time for an extra restart to show up, if the queued one were still there.
	await new Promise((done) => setTimeout(done, 2500))
	assert.equal(await count('start'), 2, output())
	assert.equal(await count('restart'), 1, output())
	assert.equal((await lines()).filter((line) => line === 'ready').length, 2, output())
})

test('a build that pauses longer than the quiet period and goes on writing restarts the server once, when it ends', { timeout: 90_000 }, async (context) => {
	const { lines, meeko, output, until } = await supervisor(context, { ready: true, pausing: true })
	await until('ready', 1)
	await writeFile(join(meeko, 'dist', 'index.js'), 'export const written = 1;\n')
	await until('ready', 2)
	// The pause reported the write; the events after it still had to be judged, so the one restart follows them.
	assert.deepEqual(await lines(), ['start', 'ready', 'settled', 'restart', 'start', 'ready'], output())
})

test('a first server that fails among events that wrote nothing ends the supervisor with its code', { timeout: 90_000 }, async (context) => {
	const { count, exited, output } = await supervisor(context, { failAfter: 500, falseEvents: true })
	assert.equal(await exited, 1, output())
	assert.equal(await count('start'), 1, output())
})

test('the starts of a server that keeps failing while its packages are written are bounded', { timeout: 120_000 }, async (context) => {
	const { count, open, output, ui, until } = await supervisor(context, { gated: true })
	const waits = () => output().match(/próximo cambio/g)?.length ?? 0
	const waiting = async (times: number) => {
		const start = Date.now()
		while (waits() < times) {
			assert.ok(Date.now() - start < 30_000, output())
			await pause(25)
		}
	}
	/** One write of a package, which the watch has already judged when this returns. */
	const written = async () => {
		const settled = await count('settled')
		await writeFile(join(ui, 'dist', 'index.js'), `export const at = ${Date.now()};\n`)
		await until('settled', settled + 1)
	}
	// Every server is written under, so only the limit stops the retries, and it fails after the watch
	// has reported that write: a report after it fails would be the next change, which starts it again by
	// design. No writes follow while it waits, because nothing starts while a package is being written.
	for (let start = 1; start <= 7; start++) {
		await until('start', start)
		await written()
		await open(start)
		await until('fail', start)
	}
	// The first start, its six retries, and then it waits: without writes nothing starts it again.
	await waiting(1)
	for (let retry = 1; retry <= 6; retry++) assert.ok(output().includes(`reintento ${retry} de 6`), output())
	assert.equal(await count('start'), 7, output())
	await pause(2000)
	assert.equal(await count('start'), 7, output())
	assert.equal(waits(), 1, output())
	// The next change starts it once more, and it waits again without retrying.
	await written()
	await until('start', 8)
	await open(8)
	await until('fail', 8)
	await waiting(2)
	await pause(2000)
	assert.equal(await count('start'), 8, output())
	assert.equal(waits(), 2, output())
	assert.ok(!output().includes('reintento 7'), output())
})

/** A `fs.watch` whose events the test fires by hand: the platform does not produce them on demand. */
function fakeWatch() {
	const listeners = new Map<string, (event: string, name: string | null) => void>()
	const watchers = new Map<string, EventEmitter>()
	const watch = ((path: string, _options: unknown, listener: (event: string, name: string | null) => void) => {
		const watcher = Object.assign(new EventEmitter(), { close() {} })
		listeners.set(path, listener)
		watchers.set(path, watcher)
		return watcher as unknown as FSWatcher
	}) as unknown as typeof fsWatch
	return {
		watch,
		emit: (path: string, event: string, name: string | null) => listeners.get(path)?.(event, name),
		fail: (path: string) => watchers.get(path)?.emit('error', new Error('EPERM')),
	}
}

test('events that are not writes do not report the linked build; real builds do', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const dist = join(checkout, 'dist')
	const fake = fakeWatch()
	let changes = 0
	const watcher = watchLinkedMeeko(
		{ directory: checkout, dist },
		() => {
			changes++
		},
		{ watch: fake.watch, verifyDelay: 50 },
	)
	context.after(() => watcher.close())
	// Renames, events without a name, a missing file and watcher errors, with nothing written.
	fake.emit(dist, 'rename', 'index.js')
	fake.emit(dist, 'change', null)
	fake.emit(dist, 'change', 'gone.js')
	fake.emit(checkout, 'change', null)
	fake.emit(checkout, 'rename', 'package.json')
	fake.emit(checkout, 'rename', 'dist')
	fake.fail(dist)
	await pause(300)
	assert.equal(changes, 0, 'Events without a write are not a rebuild')
	// A real write is reported even when it comes with a bare event.
	await appendFile(join(dist, 'index.js'), '\n')
	fake.emit(dist, 'change', null)
	await until(
		() => changes === 1,
		() => 'The write was not reported',
	)
	await pause(200)
	assert.equal(changes, 1, 'One write, one report')
	// A build that rewrites nothing is quiet again.
	fake.emit(dist, 'rename', 'index.js')
	await pause(200)
	assert.equal(changes, 1)
	// dist removed and created again with other content.
	await rm(dist, { recursive: true })
	fake.emit(checkout, 'rename', 'dist')
	await pause(20)
	await mkdir(dist)
	await writeFile(join(dist, 'index.js'), 'export const x = 1;\n')
	fake.emit(checkout, 'rename', 'dist')
	await until(
		() => changes === 2,
		() => 'dist recreated was not reported',
	)
	// package.json written.
	await writeFile(join(checkout, 'package.json'), `${await readFile(join(checkout, 'package.json'), 'utf8')}\n`)
	fake.emit(checkout, 'change', 'package.json')
	await until(
		() => changes === 3,
		() => 'package.json was not reported',
	)
	// A file renamed in dist: the paths differ.
	await rename(join(dist, 'index.js'), join(dist, 'main.js'))
	fake.emit(dist, 'rename', 'main.js')
	await until(
		() => changes === 4,
		() => 'A renamed file was not reported',
	)
})

test('written() compares the build at once, without taking the change from its report', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const dist = join(checkout, 'dist')
	const fake = fakeWatch()
	let changes = 0
	const watcher = watchLinkedMeeko(
		{ directory: checkout, dist },
		() => {
			changes++
		},
		{ watch: fake.watch, verifyDelay: 100 },
	)
	context.after(() => watcher.close())
	assert.equal(watcher.written(), false, 'Nothing was written since the watch started')
	// An event that wrote nothing, still in its quiet period, is not a write.
	fake.emit(dist, 'change', null)
	assert.equal(watcher.written(), false)
	await pause(200)
	assert.equal(changes, 0)
	// A write without any event yet, and then one still in its quiet period.
	await appendFile(join(dist, 'index.js'), '\n')
	assert.equal(watcher.written(), true)
	assert.equal(watcher.written(), false, 'Each write counts once')
	fake.emit(dist, 'change', 'index.js')
	assert.equal(changes, 0, 'The event still waits for its quiet period')
	await until(
		() => changes === 1,
		() => 'The write seen by written() was not reported',
	)
	assert.equal(watcher.written(), false, 'The report saw the same build')
})

test('a write after the comparison is reported by its own event', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const dist = join(checkout, 'dist')
	const fake = fakeWatch()
	let changes = 0
	const watcher = watchLinkedMeeko(
		{ directory: checkout, dist },
		() => {
			changes++
			// The build keeps writing right after the comparison.
			if (changes === 1) void appendFile(join(dist, 'late.js'), 'x').then(() => fake.emit(dist, 'change', 'late.js'))
		},
		{ watch: fake.watch, verifyDelay: 30 },
	)
	context.after(() => watcher.close())
	await appendFile(join(dist, 'index.js'), '\n')
	fake.emit(dist, 'change', 'index.js')
	await until(
		() => changes === 2,
		() => `The second write was lost (${changes})`,
	)
})

test('a build written after the process loaded it, before the watch, is reported once', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const linked = { directory: checkout, dist: join(checkout, 'dist') }
	const fake = fakeWatch()
	let changes = 0
	const loaded = watchLinkedMeeko(
		linked,
		() => {
			changes++
		},
		{ watch: fake.watch, verifyDelay: 30, loadedAt: Date.now() - 60_000 },
	)
	context.after(() => loaded.close())
	await until(
		() => changes === 1,
		() => 'The build written before the watch was not reported',
	)
	await pause(200)
	assert.equal(changes, 1)
	let later = 0
	const current = watchLinkedMeeko(
		linked,
		() => {
			later++
		},
		{ watch: fake.watch, verifyDelay: 30, loadedAt: Date.now() + 60_000 },
	)
	context.after(() => current.close())
	await pause(200)
	assert.equal(later, 0)
})

test('an unsupervised dev stays quiet for events that wrote nothing', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const dist = join(checkout, 'dist')
	const fake = fakeWatch()
	const lines: string[] = []
	const warning = warnLinkedMeekoRebuilds(
		{ directory: checkout, dist },
		(text) => {
			lines.push(text)
		},
		50,
		{ watch: fake.watch, verifyDelay: 30, loadedAt: Date.now() },
	)
	context.after(() => warning.close())
	fake.emit(dist, 'change', null)
	fake.emit(dist, 'rename', 'index.js')
	fake.fail(dist)
	fake.emit(checkout, 'rename', 'dist')
	await pause(400)
	assert.deepEqual(lines, [])
	await appendFile(join(dist, 'index.js'), '\n')
	fake.emit(dist, 'change', null)
	await until(
		() => lines.length === 1,
		() => 'The rebuild was not reported',
	)
})

test('a build of 1000 files is read once when the watch starts and compared per event', { timeout: 30_000 }, async (context) => {
	const root = await sandbox(context)
	const checkout = join(root, 'meeko')
	await fakeMeeko(checkout)
	const dist = join(checkout, 'dist')
	for (let index = 0; index < 1000; index++) await writeFile(join(dist, `file-${index}.js`), 'export {};\n')
	const fake = fakeWatch()
	let changes = 0
	const started = performance.now()
	const watcher = watchLinkedMeeko(
		{ directory: checkout, dist },
		() => {
			changes++
		},
		{ watch: fake.watch, verifyDelay: 20 },
	)
	context.after(() => watcher.close())
	const initial = performance.now() - started
	fake.emit(dist, 'change', null)
	await pause(200)
	assert.equal(changes, 0)
	assert.ok(initial < 1000, `The first scan took ${initial} ms`)
	process.stdout.write(`# 1000 files: first scan ${initial.toFixed(1)} ms\n`)
})
