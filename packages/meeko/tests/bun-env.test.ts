import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { buildProject } from '../src/framework/project.ts'
import { linkRepositoryPackages, repositoryRoot, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

// Bun loads the .env files before any code runs and expands each `$`: only a real Bun process shows it.
const skip = process.versions.bun ? false : 'needs Bun'
const hash = 'scrypt$16384$8$1$c2FsdA$aGFzaA'

/** Runs Bun in `cwd` with nothing of this process's environment but what a command needs. */
function bun(cwd: string, args: readonly string[], env: Record<string, string> = {}) {
	const { PATH, SystemRoot, TEMP } = process.env
	const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 60_000, windowsHide: true, env: { ...(PATH ? { PATH } : {}), ...(SystemRoot ? { SystemRoot } : {}), ...(TEMP ? { TEMP } : {}), ...env } })
	assert.equal(result.status, 0, result.stderr)
	return result.stdout
}

/** The environment that `restoreBunEnv` leaves in a Bun process started in `root`. */
function restored(root: string, { args = [], env = {} }: { args?: string[]; env?: Record<string, string> } = {}): Record<string, string | undefined> {
	const module = pathToFileURL(join(repositoryRoot, 'src', 'server', 'runtime', 'bun-env.ts')).href
	return JSON.parse(bun(root, [...args, '-e', `const { restoreBunEnv } = await import(${JSON.stringify(module)}); console.log(JSON.stringify(restoreBunEnv()))`], env)) as Record<string, string | undefined>
}

test('a value of .env that Bun emptied by expanding an unknown name is the text of the file again', { skip }, async (context) => {
	const root = await tempProject(context, 'bun-env')
	const cases: readonly (readonly [name: string, line: string, expected: string])[] = [
		['PLAIN', hash, hash],
		['SINGLE', `'${hash}'`, hash],
		['DOUBLE', `"${hash}"`, hash],
		['BRACES', 'a${UNKNOWN}b', 'a${UNKNOWN}b'],
		['MIXED', '$KNOWN-$UNKNOWN', '$KNOWN-$UNKNOWN'],
		['TWICE', 'a$$b', 'a$$b'],
		// What Bun expanded on purpose stays, and so does a `$` escaped for it.
		['REFERENCE', 'postgres://$KNOWN@db', 'postgres://user@db'],
		['LATER', 'x$DEFINED_LATER', 'xlater'],
		['DEFINED_LATER', 'later', 'later'],
		['DEFAULT', 'a${UNKNOWN:-b}', 'ab'],
		['ESCAPED', 'a\\$b', 'a$b'],
		['LONE', 'a$ b$', 'a$ b$'],
	]
	await writeFile(join(root, '.env'), cases.map(([name, line]) => `${name}=${line}\n`).join(''))
	const env = restored(root, { env: { KNOWN: 'user' } })
	assert.deepEqual(
		cases.map(([name]) => [name, env[name]]),
		cases.map(([name, , expected]) => [name, expected]),
	)
})

test('the real environment wins over .env, whatever its value', { skip }, async (context) => {
	const root = await tempProject(context, 'bun-env')
	await writeFile(join(root, '.env'), `HASH=${hash}\n`)
	assert.equal(restored(root, { env: { HASH: 'scrypt$1$real' } }).HASH, 'scrypt$1$real')
})

test('every file that Bun loads is restored, in its order of priority', { skip }, async (context) => {
	const root = await tempProject(context, 'bun-env')
	await writeProjectFiles(root, {
		'.env': 'ALL=env$A\nLOCAL=env$A\nMODE=env$A\n',
		'.env.local': 'LOCAL=local$A\n',
		'.env.production': 'MODE=production$A\n',
		'.env.development': 'MODE=development$A\n',
		'.env.custom': 'ALL=custom$A\n',
	})
	const pick = ({ ALL, LOCAL, MODE }: Record<string, string | undefined>) => ({ ALL, LOCAL, MODE })
	assert.deepEqual(pick(restored(root)), { ALL: 'env$A', LOCAL: 'local$A', MODE: 'development$A' })
	assert.deepEqual(pick(restored(root, { env: { NODE_ENV: 'production' } })), { ALL: 'env$A', LOCAL: 'local$A', MODE: 'production$A' })
	for (const args of [['--env-file=.env.custom'], ['--env-file', '.env.custom']]) assert.deepEqual(pick(restored(root, { args })), { ALL: 'custom$A', LOCAL: undefined, MODE: undefined })
})

test('meeko run by Bun gives the project the value of its .env', { skip }, async (context) => {
	const root = await tempProject(context, 'bun-env-cli')
	await writeProjectFiles(root, {
		'.env': `HASH=${hash}\n`,
		'app/pages/index.meeko': '<template><h1>Home</h1></template>\n',
		'meeko.config.ts': 'console.log(`hash:${process.env.HASH}`)\n\nexport default {}\n',
	})
	assert.ok(bun(root, [join(repositoryRoot, 'src', 'cli.ts'), 'routes', '.']).includes(`hash:${hash}\n`))
})

test('the output of the bun adapter has the value before the modules of the application run', { skip, timeout: 60_000 }, async (context) => {
	const root = await tempProject(context, 'bun-env-output')
	await initFrameworkProject(root)
	await mkdir(join(root, 'node_modules'), { recursive: true })
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	await writeProjectFiles(root, {
		'server/runtime.ts': 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nconsole.log(`hash:${process.env.HASH}`);\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n',
	})
	await prepareFrameworkTypes(root)
	const { output } = await buildProject(root, { adapter: 'bun' })
	await writeFile(join(root, '.env'), `HASH=${hash}\n`)
	// Imported, not run: the entry only listens as the main module.
	const stdout = bun(root, ['-e', `const { createBunApp } = await import(${JSON.stringify(pathToFileURL(join(output, 'index.js')).href)}); await (await createBunApp()).close()`])
	assert.ok(stdout.includes(`hash:${hash}\n`), stdout)
})
