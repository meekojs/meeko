// Utilidades compartidas por los hooks PreToolUse de Bash y PowerShell.
// Node 24 sin dependencias: se ejecutan antes de cada orden de shell y deben ser baratos.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, resolve } from 'node:path'

export interface HookInput {
	command: string
	cwd: string
}

export interface Word {
	quoted: boolean
	value: string
}

export interface Segment {
	args: string[]
	cwd: string
	name: string
	words: string[]
}

const SEPARATORS = new Set([';', '|', '&', '\n', '\r', '(', ')', '{', '}'])
const PREFIXES = new Set(['call', 'command', 'env', 'exec', 'nice', 'nohup', 'start', 'sudo', 'time'])
const CHANGE_DIRECTORY = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl'])
const SHELLS = new Set(['bash', 'cmd', 'dash', 'iex', 'invoke-expression', 'powershell', 'pwsh', 'sh', 'wsl', 'zsh'])

/**
 * Lee la entrada JSON del hook desde stdin. Devuelve `null` si no es válida.
 */
export function readHookInput(): HookInput | null {
	try {
		const input: { cwd?: unknown; tool_input?: { command?: unknown } } | null = JSON.parse(readFileSync(0, 'utf8'))
		const command = input?.tool_input?.command
		if (typeof command !== 'string' || !command.trim()) return null
		const cwd = input?.cwd
		return { command, cwd: typeof cwd === 'string' && cwd ? cwd : process.cwd() }
	} catch {
		return null
	}
}

/** Escribe la decisión de bloqueo con el formato de PreToolUse y termina. */
export function deny(reason: string): never {
	process.stdout.write(
		JSON.stringify({
			hookSpecificOutput: {
				hookEventName: 'PreToolUse',
				permissionDecision: 'deny',
				permissionDecisionReason: reason,
			},
		}),
	)
	process.exit(0)
}

/**
 * Divide una orden de Bash o PowerShell en segmentos de palabras.
 * Es una aproximación deliberadamente conservadora: respeta comillas y separa en `;`, `|`, `&`,
 * saltos de línea, paréntesis y llaves para detectar también órdenes anidadas.
 */
export function splitSegments(command: string): Word[][] {
	const segments: Word[][] = []
	let words: Word[] = []
	let word = ''
	let quoted = false
	let started = false
	const pushWord = () => {
		if (started) words.push({ quoted, value: word })
		word = ''
		quoted = false
		started = false
	}
	const pushSegment = () => {
		pushWord()
		if (words.length) segments.push(words)
		words = []
	}
	for (let index = 0; index < command.length; index++) {
		const char = command.charAt(index)
		if (char === "'" || char === '"') {
			const end = findClosingQuote(command, index)
			word += unescapeQuoted(command.slice(index + 1, end), char)
			quoted = true
			started = true
			index = end
		} else if (SEPARATORS.has(char)) {
			pushSegment()
		} else if (/\s/.test(char)) {
			pushWord()
		} else if ((char === '\\' || char === '`') && (command[index + 1] === '"' || command[index + 1] === "'")) {
			word += command.charAt(++index)
			started = true
		} else {
			word += char
			started = true
		}
	}
	pushSegment()
	return segments
}

function findClosingQuote(command: string, start: number) {
	const quote = command[start]
	for (let index = start + 1; index < command.length; index++) {
		const char = command[index]
		if (quote === '"' && (char === '\\' || char === '`') && command[index + 1] === '"') index++
		else if (char === quote) return index
	}
	return command.length
}

function unescapeQuoted(text: string, quote: string) {
	return quote === '"' ? text.replace(/[\\`]"/g, '"') : text
}

/**
 * Nombre normalizado de un ejecutable: sin ruta, en minúsculas y sin `.exe`, `.cmd`, `.bat` ni `.ps1`.
 */
export function executableName(value: string) {
	return basename(value.replace(/\\/g, '/'))
		.toLowerCase()
		.replace(/\.(?:exe|cmd|bat|ps1)$/, '')
}

/**
 * Recorre los segmentos de una orden (y las órdenes entre comillas que contienen, como
 * `pwsh -Command "..."` o `bash -c '...'`) siguiendo los `cd` para estimar el directorio de cada uno.
 */
export function visitSegments(command: string, cwd: string, visit: (segment: Segment) => void, depth = 0) {
	let current = cwd
	for (const segment of splitSegments(command)) {
		const first = segment.findIndex(({ value }) => !/^[A-Za-z_]\w*=/.test(value) && !PREFIXES.has(executableName(value)))
		const start = first === -1 ? segment.length : first
		const words = segment.slice(start).map((word) => word.value)
		const [executable] = words
		if (executable === undefined) continue
		const name = executableName(executable)
		if (CHANGE_DIRECTORY.has(name)) current = changeDirectory(current, words.slice(1))
		else visit({ args: words.slice(1), cwd: current, name, words })
		// Solo se analizan las cadenas que otra shell va a ejecutar; así un mensaje de commit o un `echo`
		// que mencionen una orden no la disparan.
		if (SHELLS.has(name) && depth < 3) {
			for (const word of segment.slice(start + 1)) {
				if (word.quoted && /\s/.test(word.value)) visitSegments(word.value, current, visit, depth + 1)
			}
		}
	}
}

function changeDirectory(cwd: string, args: string[]) {
	const target = args.find((arg) => !arg.startsWith('-'))
	if (!target || target === '-') return cwd
	if (target === '~') return homedir()
	return resolve(cwd, target.replace(/^~(?=[\\/])/, homedir()))
}
