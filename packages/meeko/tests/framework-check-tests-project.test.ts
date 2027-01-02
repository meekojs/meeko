import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

import { generateAppTypes } from '../src/framework/check-app'
import { checkFrameworkProject } from '../src/framework/check-project'

test('framework project check type-checks tests/ only when the app has that folder', async () => {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const root = await mkdtemp(join(parent, 'check-tests-'))
	try {
		await mkdir(join(root, 'app', 'pages'), { recursive: true })
		await mkdir(join(root, 'server', 'core'), { recursive: true })
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), '<template><p>Home</p></template>\n')
		await writeFile(join(root, 'server', 'core', 'total.ts'), 'export const total = (values: number[]): number => values.reduce((sum, value) => sum + value, 0);\n')
		const projectFile = join(root, '.meeko', 'tsconfig.tests.json')
		// Without tests/ nothing changes: no project is generated.
		await checkFrameworkProject(root)
		await assert.rejects(access(projectFile), { code: 'ENOENT' })
		// With tests/, a type error in a test is reported, also through the aliases of the server.
		await mkdir(join(root, 'tests', 'server'), { recursive: true })
		const file = join(root, 'tests', 'server', 'total.test.ts')
		await writeFile(file, 'import { total } from "#server/core/total";\nexport const sum: string = total([1, 2]);\n')
		await assert.rejects(checkFrameworkProject(root), /tsconfig\.tests\.json[\s\S]*total\.test\.ts/)
		await writeFile(file, 'import { total } from "#server/core/total";\nexport const sum: number = total([1, 2]);\n')
		assert.deepEqual(await checkFrameworkProject(root), [])
		// The editor needs the reference in tsconfig.json: without it, a warning that does not fail the check.
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [] }\n')
		assert.deepEqual(
			(await checkFrameworkProject(root)).map((diagnostic) => [diagnostic.code, diagnostic.severity]),
			[['MEEK152', 'warning']],
		)
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./.meeko/tsconfig.tests.json" }] }\n')
		assert.deepEqual(await checkFrameworkProject(root), [])
		// Without the folder, the project stays while tsconfig.json references it, with nothing to report.
		await rm(join(root, 'tests'), { recursive: true })
		assert.deepEqual(await checkFrameworkProject(root), [])
		await access(projectFile)
		// Removing the reference too removes the project.
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [] }\n')
		await checkFrameworkProject(root)
		await assert.rejects(access(projectFile), { code: 'ENOENT' })
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('a .meeko that a file of tests/ imports has its types, also in an app with its own package.json', async () => {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const root = await mkdtemp(join(parent, 'check-tests-components-'))
	const write = async (path: string, source: string): Promise<void> => {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), source)
	}
	const mounted = (initial: string): string => `import { hydrate } from './Counter.meeko'\nhydrate(document.body, { initial: ${initial} })\n`
	try {
		await write('package.json', '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await write('app/pages/index.meeko', '<template><p>Home</p></template>\n')
		await write('tests/standalone/package.json', '{"private":true,"type":"module"}\n')
		for (const folder of ['tests/fixture', 'tests/standalone']) {
			await write(`${folder}/Label.meeko`, '<script lang="ts">\nconst props = defineProps<{ text: string }>()\n</script>\n<template><b>{props.text}</b></template>\n')
			await write(`${folder}/Counter.meeko`, '<script lang="ts">\nimport * as Label from \'./Label.meeko\'\nconst props = defineProps<{ initial: number }>()\n</script>\n<template><Label bind:text="String(props.initial)" /></template>\n')
			await write(`${folder}/main.ts`, mounted('2'))
		}
		// Nothing imports it: a fixture that does not compile on purpose is left alone.
		await write('tests/fixture/Broken.meeko', '<template><p>{props.</p></template>\n')

		assert.deepEqual(await checkFrameworkProject(root), [])
		await assert.rejects(access(join(root, 'tests', 'standalone', '.meeko')), { code: 'ENOENT' })

		// A test that imports it to see it fail stops neither the check nor the declarations of a build.
		await write('tests/env.d.ts', "declare module '*.meeko'\n")
		await write('tests/broken.test.ts', "export const broken = import('./fixture/Broken.meeko')\n")
		assert.deepEqual(await checkFrameworkProject(root), [])
		await generateAppTypes(root)

		await write('tests/fixture/main.ts', mounted("'two'"))
		await assert.rejects(checkFrameworkProject(root), /tests\/fixture\/main\.ts.*TS2322/)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('a .meeko outside the component folders that only a .ts of the application imports has its types', async () => {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const root = await mkdtemp(join(parent, 'check-script-components-'))
	const write = async (path: string, source: string): Promise<void> => {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), source)
	}
	const home = (script: string, template: string): string => `<script lang="ts">\n${script}\nconst props = defineProps<{ title: string }>()\n</script>\n<template>${template}</template>\n`
	try {
		await write('package.json', '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await write('app/homes/Title.meeko', home('', '<h1>{props.title}</h1>'))
		await write('app/homes/Classic.meeko', home("import * as Title from './Title.meeko'", '<Title bind:title="props.title" />'))
		for (const name of ['Static', 'Exported', 'Aliased', 'Mail']) await write(`app/homes/${name}.meeko`, home('', '<p>{props.title}</p>'))
		await write('app/utils/homes.ts', "export const HOMES = defineLazyComponents({ classic: () => import('../homes/Classic.meeko') })\n")
		await write('app/utils/others.ts', "import * as Static from '../homes/Static.meeko'\nimport * as Aliased from '@/homes/Aliased.meeko'\nexport * as Exported from '../homes/Exported.meeko'\nexport const OTHERS = { Static, Aliased }\n")
		await write('server/utils/mail.ts', "import * as Mail from '../../app/homes/Mail.meeko'\nexport const mail = (title: string): string => Mail.renderToString({ title })\n")
		const page = (title: string): string => `<template><component is="HOMES.classic" bind:title="${title}" /></template>\n`
		await write('app/pages/index.meeko', page("'Home'"))

		assert.deepEqual(await checkFrameworkProject(root), [])

		await write('app/pages/index.meeko', page('3'))
		await assert.rejects(checkFrameworkProject(root), /app[\\/]pages[\\/]index\.meeko.*TS2322/)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('a .meeko that does not compile and only a .ts imports is reported once, with its file, line and error', async () => {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	// As in CI: nothing has written a declaration before.
	const root = await mkdtemp(join(parent, 'check-broken-components-'))
	const write = async (path: string, source: string): Promise<void> => {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), source)
	}
	const failure = async (): Promise<string> => {
		const error: unknown = await checkFrameworkProject(root).then(
			() => assert.fail('the check passed'),
			(reason: unknown) => reason,
		)
		// The diagnostics name the files with the separator of the system.
		return (error as Error).message.replaceAll('\\', '/')
	}
	const times = (message: string, file: string): number => message.split(`/app/${file}.meeko:1:`).length - 1
	const broken = '<template><p>{props.</p></template>\n'
	try {
		await write('package.json', '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await write('app/pages/index.meeko', '<template><p>Home</p></template>\n')
		await write('app/homes/Classic.meeko', broken)
		await write('app/badges/Classic.meeko', broken)
		await write('app/homes/Parent.meeko', '<script lang="ts">\nimport * as Child from \'./Child.meeko\'\n</script>\n<template><Child /></template>\n')
		await write('app/homes/Child.meeko', broken)
		await write('app/utils/homes.ts', "export const HOMES = defineLazyComponents({ classic: () => import('../homes/Classic.meeko'), parent: () => import('../homes/Parent.meeko') })\n")
		await write('app/utils/badges.ts', "import * as Classic from '../badges/Classic.meeko'\nexport const BADGES = { Classic }\n")

		const message = await failure()
		for (const file of ['homes/Classic', 'badges/Classic', 'homes/Child']) assert.equal(times(message, file), 1, `${file} in:\n${message}`)
		assert.match(message, /homes\/Classic\.meeko:1:\d+ MEEK\d+: /)
		assert.doesNotMatch(message, /TS2307/, 'its imports are not another error')

		// Next to an error of the page, and when the page has the same component.
		await write('app/pages/index.meeko', "<script lang=\"ts\">\nimport * as Classic from '../homes/Classic.meeko'\nconst count: number = 'x'\n</script>\n<template><Classic /><p>{count}</p></template>\n")
		await write('app/pages/other.meeko', broken)
		const both = await failure()
		for (const file of ['homes/Classic', 'badges/Classic', 'homes/Child', 'pages/other']) assert.equal(times(both, file), 1, `${file} in:\n${both}`)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
