#!/usr/bin/env node
// meeko-feedback: report and track feedback on Meeko as GitHub Issues. Thin entry point.
import { COMMAND_HANDLERS } from './commands.ts'
import { CliError, EXIT, errorMessage, parseArgv, usageError } from './lib.ts'

const HELP = `Uso: meeko-feedback <comando> [opciones] [--json]

<n> es una incidencia: 12 (meekojs/meeko), ui#12, meekojs/ui#12 o su URL.

Comandos:
  doctor                         Comprueba gh, scopes, repo, Project y versiones
  search <términos…>             En todos los repositorios de Meeko [--state open|closed|all] [--limit N]
  report                         En el repositorio del componente: --type T --title "…" --component C --priority P
                                 [--body-file f | stdin] [--version X] [--source s] [--dry-run] [--force-new]
  comment <n>                    --body-file f | stdin [--key k]
  status <n>                     Estado, PRs, claim y campos del Project
  fixed-in <n>                   Implementada / fusionada / publicada / disponible en npm
  board                          [--status S] [--limit N]
  claim <n>                      [--agent id] [--branch b]
  unclaim <n>                    [--agent id]
  set-status <n> <Status>        Backlog|Ready|In Progress|In Review|Done
  release [paquete] <versión>    [--dry-run]  (paquete: @meekojs/ui, editor, icon…; por defecto el núcleo)
  project-setup                  [--dry-run]

Códigos de salida: 0 ok, 1 error, 2 uso, 3 posibles duplicados, 4 bloqueado, 5 claim de otro agente.`

function reportError(err: unknown, json: boolean) {
	const exitCode = err instanceof CliError ? err.exitCode : EXIT.ERROR
	const message = errorMessage(err)
	if (json) console.log(JSON.stringify({ error: message, exitCode, ...(err instanceof CliError ? err.data : {}) }, null, 2))
	else console.error(exitCode === EXIT.DUPLICATES ? message : `Error: ${message}`)
	return exitCode
}

async function main() {
	const wantsJson = process.argv.includes('--json')
	try {
		const { command, positionals, flags } = parseArgv(process.argv.slice(2))
		if (!command || flags.help) {
			console.log(HELP)
			return command || flags.help ? EXIT.OK : EXIT.USAGE
		}
		const handler = COMMAND_HANDLERS[command]
		if (!handler) throw usageError(`Comando desconocido: ${command}`)
		const result = await handler({ positionals, flags })
		console.log(flags.json ? JSON.stringify(result.data, null, 2) : result.text)
		return result.exitCode ?? EXIT.OK
	} catch (err) {
		return reportError(err, wantsJson)
	}
}

process.exitCode = await main()
