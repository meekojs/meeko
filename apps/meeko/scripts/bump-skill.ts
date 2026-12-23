// Raise the version that the skill for agents declares, without editing the database by hand: after raising
// the core (`packages/meeko`), `bun run skill:check` fails on every hand-written file until each one declares the new
// major and minor. This publishes one revision per file in the database (the skill documents live there, see
// docs/agent-skill.md), exports the files to plugins/meeko/skills/meeko and aligns the plugin: its manifest
// version (the full version of the core) and the version its README declares.
//
//   bun run skill:bump [<version>] [--dry-run] [--database-only]
//
// <version> is the full version of the core (by default the one in packages/meeko/package.json; the files only
// declare its major and minor). --dry-run reports what would change and writes nothing. --database-only only
// publishes the revisions, for running it where the database lives (the `content` image against the production
// database, see docs/releasing.md): export afterwards with `skill:export --out`. Needs DATABASE_URL, like
// bun run skill:build, and the core already at that version: the publication of each file checks it.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { withContent } from './content.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const usage = 'Usage: skill:bump [<version>] [--dry-run] [--database-only]'

/** The version and flags of the command line, or `null` after printing why they are wrong. */
function parseArguments(args: readonly string[]) {
	const options: { databaseOnly: boolean; dryRun: boolean; version: string | undefined } = { databaseOnly: false, dryRun: false, version: undefined }
	for (const arg of args) {
		if (arg === '--dry-run') options.dryRun = true
		else if (arg === '--database-only') options.databaseOnly = true
		else if (/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(arg) && options.version === undefined) options.version = arg
		else {
			console.error(`Unknown argument: ${arg}\n${usage}`)
			return null
		}
	}
	return options
}

const options = parseArguments(process.argv.slice(2))
if (!options) {
	process.exitCode = 1
} else {
	await withContent(async (load) => {
		const { bumpSkillVersion, exportSkill } = await load('meeko-docs-content/db')
		const { declaredVersion, majorMinor, withDeclaredVersion, withPluginVersion } = await load('meeko-docs-content/agent/skill-check')
		const coreVersion: string = JSON.parse(readFileSync(join(root, 'packages/meeko/package.json'), 'utf8')).version
		const version = options.version ?? coreVersion
		if (version !== coreVersion) {
			console.error(`The core is ${coreVersion}, not ${version}: raise packages/meeko first, the publication of each file checks it.`)
			process.exitCode = 1
			return
		}
		try {
			const result = await bumpSkillVersion(undefined, { version, dryRun: options.dryRun, root })
			console.log(`${options.dryRun ? 'Would declare' : 'Declare'} ${result.version}: ${result.bumped.length} file(s) ${options.dryRun ? 'to change' : 'published'}, ${result.current.length} already there`)
			for (const file of result.bumped) console.log(`  ${file}`)
			if (result.undeclared.length) {
				console.error(`These files declare no version in their first lines: write it by hand in the dashboard.\n${result.undeclared.map((file) => `- ${file}`).join('\n')}`)
				process.exitCode = 1
			}
			if (!options.dryRun && !options.databaseOnly) {
				const exported = await exportSkill()
				console.log(`Exported the skill: ${exported.written.length} written, ${exported.unchanged.length} unchanged`)
			}
		} catch (error) {
			console.error(`The skill could not be bumped: ${error instanceof Error ? error.message : String(error)}`)
			process.exitCode = 1
			return
		}
		if (options.databaseOnly) return
		// The plugin is not in the database: its manifest follows the full version of the core and its README declares the major and minor.
		const manifest = join(root, 'plugins/meeko/.claude-plugin/plugin.json')
		const readme = join(root, 'plugins/meeko/README.md')
		const edits: [file: string, edit: (text: string) => string][] = [
			[manifest, (text) => withPluginVersion(text, version)],
			[readme, (text) => (declaredVersion(text, Number.POSITIVE_INFINITY) === undefined ? text : withDeclaredVersion(text, majorMinor(version), Number.POSITIVE_INFINITY))],
		]
		for (const [file, edit] of edits) {
			const before = readFileSync(file, 'utf8')
			const after = edit(before)
			if (after !== before && !options.dryRun) writeFileSync(file, after)
			console.log(`${file.slice(root.length + 1)}: ${after === before ? 'already up to date' : options.dryRun ? 'would change' : 'updated'}`)
		}
	})
}
