import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const importPattern = /from\s+['"](\.[^'"]*?\.generated)(?:\.js)?['"]/g
/** El script `.ts` que lanza una orden de `package.json`. */
const generatorPattern = /\b(?:bun|node)\s+(\S+\.ts)\b/

/** Lista recursivamente los `.ts` de un directorio, sin entrar en `node_modules`. */
function sourcesIn(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		if (entry.name === 'node_modules') return []
		const path = join(directory, entry.name)
		if (entry.isDirectory()) return sourcesIn(path)
		return entry.name.endsWith('.ts') ? [path] : []
	})
}

/**
 * Un `*.generated.ts` está en `.gitignore`: no existe en un clon limpio. Todo paquete cuyo `src`
 * lo importe debe encadenar su generador en `build` y en `check`, o fallan en un clon limpio.
 */
test('los paquetes que importan fuentes generadas las generan en build y check', () => {
	for (const group of ['packages', 'apps']) {
		for (const name of readdirSync(join(root, group))) {
			const directory = join(root, group, name)
			if (!existsSync(join(directory, 'package.json')) || !existsSync(join(directory, 'src'))) continue
			const scripts: Record<string, string> = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).scripts ?? {}
			const generated = new Set<string>()
			for (const file of sourcesIn(join(directory, 'src'))) {
				for (const [, specifier] of readFileSync(file, 'utf8').matchAll(importPattern)) generated.add(resolve(file, '..', `${specifier}.ts`))
			}
			for (const file of generated) {
				const base = basename(file)
				const generator = Object.entries(scripts).find(([, command]) => generatorPattern.test(command) && readFileSync(join(directory, command.match(generatorPattern)![1]!), 'utf8').includes(base))
				assert.ok(generator, `${group}/${name}: ningún script genera ${base}`)
				for (const phase of ['build', 'check']) {
					assert.ok(
						scripts[phase]?.split('&&').some((step) => step.trim() === `bun run ${generator[0]}`),
						`${group}/${name}: "${phase}" debe ejecutar "${generator[0]}" antes de usar ${base}`,
					)
				}
			}
		}
	}
})
