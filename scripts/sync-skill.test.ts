import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./hooks/sync-skill.sh', import.meta.url))
const skillSource = fileURLToPath(new URL('../plugins/meeko/skills/meeko/', import.meta.url))
const feedbackSource = fileURLToPath(new URL('../.claude/skills/meeko-feedback/', import.meta.url))
const hasShell = spawnSync('sh', ['-c', 'exit 0']).status === 0

const sandbox = mkdtempSync(join(tmpdir(), 'meeko-sync-skill-'))
after(() => rmSync(sandbox, { force: true, recursive: true }))

/** Crea una carpeta de destino con los archivos indicados y devuelve su ruta. */
function makeTarget(name: string, files: Record<string, string> = {}) {
	const target = join(mkdtempSync(join(sandbox, 'case-')), name)
	for (const [file, content] of Object.entries(files)) {
		mkdirSync(target, { recursive: true })
		writeFileSync(join(target, file), content)
	}
	return target
}

/** Ejecuta el script con los destinos dados, sin leer ni tocar la configuración del repositorio. */
function syncSkill(targets: string[], args = ['--force']) {
	const env = { ...process.env, MEEKO_SKILL_DIRS: targets.join('\n') }
	return spawnSync('sh', [script, ...args], { encoding: 'utf8', env })
}

describe('sync-skill.sh', { skip: !hasShell && 'necesita sh' }, () => {
	test('copia el skill a un destino nuevo y elimina lo que ya no existe en el origen', () => {
		const fresh = makeTarget('meeko')
		const stale = makeTarget('meeko', { 'SKILL.md': 'viejo', 'retirado.md': 'sobra' })

		const result = syncSkill([fresh, stale])

		assert.equal(result.status, 0, result.stderr)
		for (const target of [fresh, stale]) {
			assert.equal(readFileSync(join(target, 'SKILL.md'), 'utf8'), readFileSync(join(skillSource, 'SKILL.md'), 'utf8'))
		}
		assert.equal(existsSync(join(stale, 'retirado.md')), false)
	})

	test('copia en cada destino el skill que se llama como su carpeta', () => {
		const targets = [
			{ source: skillSource, target: makeTarget('meeko') },
			{ source: feedbackSource, target: makeTarget('meeko-feedback', { 'SKILL.md': 'viejo' }) },
		]

		const result = syncSkill(targets.map(({ target }) => target))

		assert.equal(result.status, 0, result.stderr)
		for (const { source, target } of targets) {
			assert.equal(readFileSync(join(target, 'SKILL.md'), 'utf8'), readFileSync(join(source, 'SKILL.md'), 'utf8'))
		}
	})

	const rejected = [
		{ name: 'un destino que no se llama meeko', target: () => makeTarget('otra', { 'SKILL.md': 'x' }), kept: 'SKILL.md' },
		{ name: 'una carpeta con contenido que no es el skill', target: () => makeTarget('meeko', { 'notas.txt': 'mías' }), kept: 'notas.txt' },
	]
	for (const { kept, name, target } of rejected) {
		test(`rechaza ${name} sin modificarlo`, () => {
			const path = target()
			const before = readFileSync(join(path, kept), 'utf8')

			const result = syncSkill([path])

			assert.equal(result.status, 1)
			assert.match(result.stderr, /destino rechazado/)
			assert.equal(readFileSync(join(path, kept), 'utf8'), before)
		})
	}

	test('fuera de main no copia salvo con --force', () => {
		const branch = spawnSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
		const target = makeTarget('meeko')

		const result = syncSkill([target], [])

		assert.equal(result.status, 0, result.stderr)
		assert.equal(existsSync(join(target, 'SKILL.md')), branch === 'main')
	})

	test('sin destinos configurados termina sin error', () => {
		const result = syncSkill([])

		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /sin destinos/)
	})
})
