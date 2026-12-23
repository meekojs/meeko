import type * as Fs from 'node:fs'
import type * as Util from 'node:util'

import { builtinModule } from '../safe-fetch/node-transport'

/** Not `NodeJS.ProcessEnv`: this reaches the published types, and a project may not have `@types/node`. */
type Environment = Record<string, string | undefined>

/** What Bun replaces in a value: `\$`, `${NAME}`, `${NAME:-default}` and `$NAME`. */
const reference = /\\\$|\$\{(\w*)(?::-([^}]*))?\}|\$(\w+)/g

/** `text` as Bun expands it, and whether a name without a value or a default was lost. */
function expand(text: string, env: Environment): { readonly value: string; readonly lost: boolean } {
	let lost = false
	const value = text.replace(reference, (match, braced: string | undefined, fallback: string | undefined, plain: string | undefined) => {
		if (match === '\\$') return '$'
		const known = env[braced ?? plain ?? '']
		if (known !== undefined) return known
		if (fallback !== undefined) return expand(fallback, env).value
		lost = true
		return ''
	})
	return { value, lost }
}

/** The files that Bun loaded when it started, the one that wins first. */
function loadedFiles(execArgv: readonly string[], mode: string | undefined): string[] {
	const given = execArgv.flatMap((argument, index) => (argument.startsWith('--env-file=') ? [argument.slice('--env-file='.length)] : argument === '--env-file' ? [execArgv[index + 1] ?? ''] : []))
	if (given.length) return given.reverse()
	const name = mode === 'production' || mode === 'test' ? mode : 'development'
	return [`.env.${name}.local`, '.env.local', `.env.${name}`, '.env']
}

/**
 * Bun loads the `.env` files of the working directory before any code runs and expands each `$NAME`,
 * also between single quotes, so a hash such as `scrypt$16384$8$…` arrives as `scrypt`. This gives
 * those variables the text of the file again when the expansion named a variable that does not
 * exist. A reference that does exist stays expanded, and a variable that the environment already set
 * is not one of Bun's: its value is not what the file expands to. It must run before the working
 * directory changes and before anything reads the environment. Returns `process.env`.
 */
export function restoreBunEnv(): Environment {
	const { env, execArgv } = process
	const { readFileSync } = builtinModule<typeof Fs>('node:fs')!
	const { parseEnv } = builtinModule<typeof Util>('node:util')!
	for (const file of loadedFiles(execArgv, env.NODE_ENV)) {
		let content: string
		try {
			content = readFileSync(file, 'utf8')
		} catch {
			// Bun loads the ones that exist.
			continue
		}
		for (const [name, text] of Object.entries(parseEnv(content))) {
			if (text === undefined || env[name] === undefined) continue
			const { value, lost } = expand(text, env)
			if (lost && env[name] === value) env[name] = text
		}
	}
	return env
}
