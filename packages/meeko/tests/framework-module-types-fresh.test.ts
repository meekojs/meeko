import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject, prepareFrameworkTypes } from '../src/framework/check-project'
import { loadConfiguredModules } from '../src/framework/config'
import { checkFrameworkPageContracts } from '../src/framework/page-contracts-check'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

/**
 * A module that, like @meekojs/i18n with its catalogs, reads a project file that is not
 * meeko.config.ts in its setup and declares its contents with `addTypeTemplate`.
 */
const keysModule = `import { defineMeekoModule } from "@meekojs/meeko/framework";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export default defineMeekoModule({
  meta: { name: "keys" },
  setup(_options, meeko) {
    const keys = JSON.parse(readFileSync(join(meeko.rootDir, "keys.json"), "utf8"));
    meeko.addTypeTemplate("keys.d.ts", "export {};\\ndeclare global { interface ProbeKeys { " + keys.map((key) => JSON.stringify(key) + ": true;").join(" ") + " } }\\n");
  },
});
`

const page = (key: string): string => `<script lang="ts">\nconst probe = (key: keyof ProbeKeys): string => key;\n</script>\n<template><p>{probe(${JSON.stringify(key)})}</p></template>\n`

async function keysProject(context: test.TestContext, name: string): Promise<{ root: string; types: string }> {
	const root = await tempProject(context, name)
	await linkRepositoryPackages(root)
	await put(root, 'package.json', JSON.stringify({ name, private: true, type: 'module' }))
	await put(root, 'modules/keys/index.ts', keysModule)
	await put(root, 'meeko.config.ts', 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ modules: ["./modules/keys"] });\n')
	await put(root, 'keys.json', '["first"]')
	await put(root, 'app/pages/index.meeko', page('first'))
	return { root, types: join(root, '.meeko', 'types', 'modules', 'keys', 'keys.d.ts') }
}

test('a second check in the same process writes the module types of the files that changed since the first', { timeout: 180_000 }, async (context) => {
	const { root, types } = await keysProject(context, 'module-types-fresh-check')
	await checkFrameworkProject(root)
	assert.doesNotMatch(await readFile(types, 'utf8'), /"second"/)
	// The module's file changes and a page uses the new key; meeko.config.ts stays the same.
	await put(root, 'keys.json', '["first", "second"]')
	await put(root, 'app/pages/index.meeko', page('second'))
	await checkFrameworkProject(root)
	assert.match(await readFile(types, 'utf8'), /"second": true;/)
	// And a key that is gone is an error again, in the same process.
	await put(root, 'keys.json', '["first"]')
	await assert.rejects(checkFrameworkProject(root), /index\.meeko:\d+:\d+ TS\d+/)
	assert.doesNotMatch(await readFile(types, 'utf8'), /"second"/)
})

test('the project check of a long-lived process (the editor) does not write back the module types of an earlier run', { timeout: 180_000 }, async (context) => {
	const { root, types } = await keysProject(context, 'module-types-fresh-editor')
	await prepareFrameworkTypes(root)
	// What an editor or a dev server keeps in memory: the modules ran with the first contents.
	assert.match((await loadConfiguredModules(root)).modules.typeTemplates.get('keys/keys.d.ts') ?? '', /"first": true; \}/)
	await put(root, 'keys.json', '["first", "second"]')
	await checkFrameworkPageContracts(root)
	assert.match(await readFile(types, 'utf8'), /"second": true;/)
	// The later readers of the same process see that run, not the first one.
	assert.match((await loadConfiguredModules(root)).modules.typeTemplates.get('keys/keys.d.ts') ?? '', /"second": true;/)
})
