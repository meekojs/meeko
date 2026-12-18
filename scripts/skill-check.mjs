#!/usr/bin/env node
// Comprueba que la skill de agentes de Meeko (`plugins/meeko`) no se quede atrás del framework:
// las versiones y el catálogo generado de `@meekojs/ui`, que sirve el MCP público. También comprueba
// `packages/ui/since.json` y el manifiesto `catalog.json` de cada paquete publicado, que escribe la misma orden que el
// catálogo. Las guías (`references/*.md`) viven en la
// base: su versión y los códigos de diagnóstico los comprueba la compuerta al publicarlas.
// Uso: `node scripts/skill-check.mjs` (`pnpm skill:check`); sale con 1 y lista los problemas.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// La regla de la versión declarada la comparte la compuerta del agente
// de documentación (`packages/docs-content/src/agent/skill-check.ts`); Node le quita los tipos.
import { declaredVersion, majorMinor, versionHeaderLines } from '../packages/docs-content/src/agent/skill-check.ts'

const SKILL_FOLDER = 'plugins/meeko/skills/meeko'
const PLUGIN_MANIFEST = 'plugins/meeko/.claude-plugin/plugin.json'
const PLUGIN_README = 'plugins/meeko/README.md'
const CORE_MANIFEST = 'packages/meeko/package.json'
const CATALOG_FILE = 'packages/docs-content/src/content/ui-components.md'
const CATALOG_COMMAND = 'pnpm skill:catalog'
const SINCE_FILE = 'packages/ui/since.json'
/** Paquetes con manifiesto `catalog.json` (`packages/docs-content/src/content/package-catalog.ts`). */
const MANIFEST_FOLDERS = { '@meekojs/meeko': 'packages/meeko', '@meekojs/ui': 'packages/ui' }

/** El catálogo generado debe ser exactamente lo que el generador escribiría hoy. */
export function checkCatalog(current, generated) {
	if (current === undefined) return [`${CATALOG_FILE} no existe: ejecuta \`${CATALOG_COMMAND}\``]
	return current === generated ? [] : [`${CATALOG_FILE} está desactualizado respecto a @meekojs/ui: ejecuta \`${CATALOG_COMMAND}\``]
}

/** El índice de versiones de `@meekojs/ui` conoce sus símbolos de hoy; `reasons` dice por qué no, según el generador. */
export function checkSinceIndex(reasons) {
	return reasons.length ? [`${SINCE_FILE} está desactualizado (${reasons.join('; ')}): ejecuta \`${CATALOG_COMMAND}\``] : []
}

/** El manifiesto `catalog.json` de un paquete tiene una línea por cada entrada de `exports` y componente de hoy; `reasons` dice por qué no, según el generador. */
export function checkPackageCatalog(packageName, reasons) {
	return reasons.length ? [`${MANIFEST_FOLDERS[packageName]}/catalog.json está desactualizado (${reasons.join('; ')}): ejecuta \`${CATALOG_COMMAND}\``] : []
}

/** La versión del plugin sigue a la del paquete principal. */
export function checkPluginVersion(pluginVersion, coreVersion) {
	return pluginVersion === coreVersion ? [] : [`${PLUGIN_MANIFEST}: version ${pluginVersion} no coincide con ${CORE_MANIFEST} (${coreVersion})`]
}

/**
 * Cada archivo escrito a mano declara la mayor.menor del paquete principal. `files` va de nombre a texto.
 * `lines` limita dónde se busca la declaración.
 */
export function checkDeclaredVersions(coreVersion, files, lines = versionHeaderLines) {
	const expected = majorMinor(coreVersion)
	return Object.entries(files).flatMap(([name, text]) => {
		const declared = declaredVersion(text, lines)
		if (declared === undefined) return [`${name}: no declara la versión de @meekojs/meeko que cubre (esperaba ${expected})`]
		return declared === expected ? [] : [`${name}: declara ${declared} y @meekojs/meeko es ${expected}`]
	})
}

function readTree(folder, extensions) {
	return readdirSync(folder, { recursive: true })
		.filter((entry) => extensions.some((extension) => entry.endsWith(extension)))
		.map((entry) => ({ name: String(entry).replaceAll('\\', '/'), text: readFileSync(join(folder, entry), 'utf8') }))
}

/**
 * El catálogo que `pnpm skill:catalog` escribiría ahora, lo que le falta a `since.json` y a cada `catalog.json`, pedidos al generador con el
 * cargador de TypeScript de su paquete.
 */
function generatedReferences(root) {
	const output = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/ui-catalog.ts', '--json'], {
		cwd: join(root, 'packages/docs-content'),
		encoding: 'utf8',
		maxBuffer: 16 * 1024 * 1024,
		stdio: ['ignore', 'pipe', 'inherit'],
	})
	return JSON.parse(output)
}

/** Ejecuta todas las comprobaciones sobre el repositorio de `root` y devuelve los problemas. */
export function collectProblems(root = process.cwd()) {
	const coreVersion = JSON.parse(readFileSync(join(root, CORE_MANIFEST), 'utf8')).version
	const pluginVersion = JSON.parse(readFileSync(join(root, PLUGIN_MANIFEST), 'utf8')).version
	const skill = readTree(join(root, SKILL_FOLDER), ['.md'])
	const versioned = Object.fromEntries(skill.map(({ name, text }) => [`${SKILL_FOLDER}/${name}`, text]))
	let catalog
	try {
		catalog = readFileSync(join(root, CATALOG_FILE), 'utf8')
	} catch {
		catalog = undefined
	}
	let catalogProblems
	try {
		const generated = generatedReferences(root)
		catalogProblems = [
			...checkCatalog(catalog, generated.catalog),
			...checkSinceIndex(generated.since),
			...Object.keys(MANIFEST_FOLDERS).flatMap((name) => checkPackageCatalog(name, generated.manifests[name] ?? ['el generador no lo comprobó'])),
		]
	} catch (error) {
		catalogProblems = [`el generador del catálogo falló (${error instanceof Error ? error.message.split('\n')[0] : error}): ejecuta \`${CATALOG_COMMAND}\` para ver el error`]
	}
	return [
		...catalogProblems,
		...checkPluginVersion(pluginVersion, coreVersion),
		...checkDeclaredVersions(coreVersion, versioned),
		...checkDeclaredVersions(coreVersion, { [PLUGIN_README]: readFileSync(join(root, PLUGIN_README), 'utf8') }, Number.POSITIVE_INFINITY),
	]
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
	const problems = collectProblems()
	if (problems.length) {
		console.error(`El skill de Meeko está desactualizado:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
		process.exitCode = 1
	} else {
		console.log('El skill de Meeko está al día.')
	}
}
