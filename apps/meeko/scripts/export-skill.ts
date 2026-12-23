// Write the SKILL.md of the database (its published revision, or its base text) to
// plugins/meeko/skills/meeko, so the plugin carries what the agent and the dashboard maintain. The
// references are not exported: agents read them through the public MCP server. It deletes nothing.
//
//   bun run skill:build [--check] [--out <dir>]
//
// Without --check it says whether the file changed: review its diff before committing it, since
// coding agents of other projects follow the skill. --check writes nothing and exits 1 if the file
// differs from the database;
// --out writes to <dir> instead of the skill folder (Bun runs the script in apps/meeko, so give an
// absolute path). Needs DATABASE_URL.
import { resolve } from 'node:path'

import { withContent } from './content.ts'

const usage = 'Usage: skill:export [--check] [--out <dir>]'

/** The flags of the command line, or `null` after printing why they are wrong. */
function parseArguments(args: readonly string[]) {
	const options: { check: boolean; outDir: string | undefined } = { check: false, outDir: undefined }
	for (let index = 0; index < args.length; index++) {
		const arg = args[index]
		const next = args[index + 1]
		if (arg === '--check') options.check = true
		else if (arg === '--out' && next) {
			options.outDir = resolve(next)
			index++
		} else {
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
		const { exportSkill } = await load('meeko-docs-content/db')
		try {
			const result = await exportSkill(undefined, { check: options.check, ...(options.outDir ? { outDir: options.outDir } : {}) })
			if (options.check) {
				if (result.differing.length) {
					console.error(`The skill files in ${result.outDir} differ from the database (${result.differing.length} of ${result.differing.length + result.unchanged.length}):\n${result.differing.map((file) => `- ${file}`).join('\n')}\nRun bun run skill:build to export them.`)
					process.exitCode = 1
				} else {
					console.log(`The ${result.unchanged.length} skill files in ${result.outDir} match the database.`)
				}
				return
			}
			console.log(`Exported the skill to ${result.outDir}: ${result.written.length} written, ${result.unchanged.length} unchanged`)
			if (result.written.length) {
				// The documentation agent and the dashboard write these files; coding agents of other projects follow them.
				console.log(`Changed files, to review before committing them (git diff -- ${result.outDir}):`)
				for (const file of result.written) console.log(`  ${file}`)
			}
		} catch (error) {
			console.error(`The skill could not be exported: ${error instanceof Error ? error.message : String(error)}`)
			process.exitCode = 1
		}
	})
}
