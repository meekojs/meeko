// Write the skill documents of the database (the published revision of each, or its base text) to
// plugins/meeko/skills/meeko, so the repository and the plugin carry what the agent and the
// dashboard maintain. It writes only SKILL.md and references/<name>.md, never the generated
// ui-components.md, and deletes nothing.
//
//   pnpm skill:build [--check] [--out <dir>]
//
// Without --check it lists the files it changed: review their diff before committing it, since
// coding agents of other projects follow the skill. --check writes nothing, lists the files that
// differ from the database and exits 1 if there are any;
// --out writes to <dir> instead of the skill folder (pnpm runs the script in apps/meeko, so give an
// absolute path). Needs DATABASE_URL.
import { resolve } from 'node:path'

import { withContent } from './content.mjs'

const usage = 'Usage: skill:export [--check] [--out <dir>]'

/** The flags of the command line, or `null` after printing why they are wrong. */
function parseArguments(args) {
	const options = { check: false, outDir: undefined }
	for (let index = 0; index < args.length; index++) {
		const arg = args[index]
		if (arg === '--check') options.check = true
		else if (arg === '--out' && args[index + 1]) options.outDir = resolve(args[++index])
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
		const { exportSkill } = await load('meeko-docs-content/db')
		try {
			const result = await exportSkill(undefined, { check: options.check, ...(options.outDir ? { outDir: options.outDir } : {}) })
			if (options.check) {
				if (result.differing.length) {
					console.error(`The skill files in ${result.outDir} differ from the database (${result.differing.length} of ${result.differing.length + result.unchanged.length}):\n${result.differing.map((file) => `- ${file}`).join('\n')}\nRun pnpm skill:build to export them.`)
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
