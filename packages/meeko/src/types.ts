import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import type { AutoImport } from './autoimports/registry'

import { discoverAutoImports } from './autoimports/registry'
import { compileWithAutoImports } from './autoimports/transform'
import { aliasCandidates } from './compiler/aliases'
import { moduleSpecifiers, replaceModuleSpecifiers } from './compiler/import-graph'
import { projectRoot } from './compiler/project-root'
import { resolveProjectAliases } from './framework/aliases'
import { writeFileAtomically } from './framework/atomic-write'
import { compilerDigest, declarationInputs, stampDeclaration, upToDateComponents } from './framework/declaration-stamp'

/** Stable ownership marker for generated component declarations. */
export const componentTypeDeclarationMarker = '// @meeko-generated component-declaration v1'

/**
 * Generated declaration of a component, under the project's `.meeko/types`. Only for a source of
 * the project (see `projectComponent`): the path of another one would leave `.meeko/types`.
 */
export function componentTypesPath(root: string, filename: string): string {
	return join(root, '.meeko', 'types', relative(root, resolve(filename))).replace(/\.meeko$/, '.d.meeko.ts')
}

/**
 * Whether a component is a source of the project: inside its root and outside `node_modules`.
 * Another one, such as a component of a linked or installed module (`packages/ui/dist/…`), ships
 * its adjacent `.d.meeko.ts` and gets no generated declaration.
 */
function projectComponent(root: string, filename: string): boolean {
	const path = relative(root, resolve(filename))
	return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path) && !path.split(sep).includes('node_modules')
}

/** Options of {@link generateTypes}. */
export interface GenerateTypesOptions {
	/**
	 * Escribe las declaraciones junto a fuentes de un módulo local durante el desarrollo, en lugar de en
	 * `.meeko/types`. En los dos casos cada una anota de qué se generó, y mientras eso no cambie no se
	 * vuelve a compilar su componente.
	 */
	readonly adjacent?: boolean
	/**
	 * Proyecto en cuyo `.meeko/types` se escriben las declaraciones; sin él, el del componente. Una app
	 * dentro de `tests/` con su propio `package.json` la comprueba el proyecto que la contiene.
	 */
	readonly projectRoot?: string
	/** Text of a `.meeko` that is not the saved one, such as a component open in the editor. */
	readonly read?: (filename: string) => string | undefined
	/**
	 * Autoimports of each project root, for declarations generated together: by default each component
	 * discovers them again, as `compileWithAutoImports` does.
	 */
	readonly autoImports?: (projectRoot: string) => Promise<readonly AutoImport[]>
	/** Called with each component that is compiled, not with those already up to date; only a test uses it. */
	readonly onGenerate?: (filename: string) => void
}

/**
 * Reduces the setup of a declaration to what `ComponentExposed` reads from it. TypeScript writes the
 * rest of what it infers there, and without a checker for the imports it renames the parameters of
 * `generic` inside a type argument (`choose: [item: T_1]`), which then do not exist (TS2304).
 */
function exposedSetupDeclaration(declaration: string): string {
	const file = ts.createSourceFile('component.d.ts', declaration, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const setup = file.statements.find((statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === '__setup')
	if (!setup?.type || !ts.isTypeLiteralNode(setup.type)) return declaration
	const exposed = setup.type.members.find((member) => member.getText(file).startsWith('[__meeko.exposedKey]'))
	const open = setup.parameters.pos - 1
	return `${declaration.slice(0, open)}(): {\n    ${exposed?.getText(file) ?? ''}\n}${declaration.slice(setup.type.end)}`
}

/** The autoimports of a declaration's inputs, serialized once per registry: the same one serves every component of a project. */
const serializedRegistries = new WeakMap<readonly AutoImport[], string>()
function serializedRegistry(registry: readonly AutoImport[]): string {
	let serialized = serializedRegistries.get(registry)
	if (serialized === undefined) serializedRegistries.set(registry, (serialized = JSON.stringify(registry)))
	return serialized
}

/** Text of a generated declaration, or `undefined` when it does not exist yet. */
async function previousDeclaration(output: string): Promise<string | undefined> {
	try {
		return await readFile(output, 'utf8')
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
		return undefined
	}
}

/** Genera declaraciones TypeScript para un componente y sus imports .meeko relativos. */
export async function generateTypes(source: string, filename: string, options: GenerateTypesOptions = {}): Promise<string[]> {
	if (!filename.endsWith('.meeko')) throw new TypeError(`meeko types necesita un componente .meeko: ${filename}`)
	const root = options.projectRoot ?? projectRoot(filename)
	const aliases = await resolveProjectAliases(projectRoot(filename))
	const outputOf = (path: string): string => (options.adjacent ? path.replace(/\.meeko$/, '.d.meeko.ts') : componentTypesPath(root, path))
	interface Declaration {
		readonly text: string
		/** Digest of what it comes from. */
		readonly inputs: string
		readonly components: string[]
	}
	// `undefined` is a declaration that is already up to date.
	const declarations = new Map<string, Declaration | undefined>()
	const collectChild = async (child: string): Promise<void> => collect(options.read?.(child) ?? (await readFile(child, 'utf8')), child)
	async function collect(content: string, path: string): Promise<void> {
		if (declarations.has(path)) return
		const target = relative(root, path).split(/[\\/]/)[0] === 'server' ? 'server' : 'client'
		const registry = await (options.autoImports ?? discoverAutoImports)(projectRoot(path))
		const inputs = declarationInputs([await compilerDigest(), ts.version, path, target, content, serializedRegistry(registry), JSON.stringify(aliases)])
		const imported = upToDateComponents((await previousDeclaration(outputOf(path))) ?? '', inputs)
		if (imported) {
			declarations.set(path, undefined)
			for (const component of imported) await collectChild(resolve(dirname(path), component))
			return
		}
		options.onGenerate?.(path)
		const generated = (await compileWithAutoImports(content, path, {}, target, registry, aliases)).code
		const result = ts.transpileDeclaration(generated, {
			fileName: `${path}.ts`,
			compilerOptions: { declaration: true, emitDeclarationOnly: true },
		})
		// Codes 9005-9039 are isolated-declaration inferences. Only the setup of a component with
		// defineExpose reaches the declaration, through ComponentExposed; there TypeScript still
		// writes the types it infers locally and `any` for the rest, instead of failing.
		const error = result.diagnostics?.find((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error && !(diagnostic.code >= 9005 && diagnostic.code <= 9039 && generated.includes('[__meeko.exposedKey]: __meeko_exposed')))
		if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))
		const components: string[] = []
		declarations.set(path, { text: `${componentTypeDeclarationMarker}\n${exposedSetupDeclaration(result.outputText)}`, components, inputs })
		for (const { value: specifier } of moduleSpecifiers(generated, path)) {
			if (!specifier.endsWith('.meeko')) continue
			// A component imported through a path alias (`@/widgets/Chart.meeko`): the first file that exists.
			const aliased = specifier.startsWith('.') ? undefined : aliasCandidates(aliases.aliases, specifier)
			if (!specifier.startsWith('.') && !aliased) continue
			const child = aliased ? aliased.find((candidate) => existsSync(candidate)) : resolve(dirname(path), specifier)
			// A component of a module outside the project keeps its own declaration: generating one here
			// wrote it outside `.meeko/types` (`<app>/packages/ui/dist/app/components`).
			if (!child || !projectComponent(root, child)) continue
			components.push(relative(dirname(path), child).replaceAll('\\', '/'))
			await collectChild(child)
		}
	}
	await collect(source, resolve(filename))
	const outputs: string[] = []
	for (const [path, declaration] of declarations) {
		const output = outputOf(path)
		if (!declaration) {
			outputs.push(output)
			continue
		}
		const relocated = replaceModuleSpecifiers(declaration.text, output, ({ value }) => {
			if (!value.startsWith('.') || value.endsWith('.meeko')) return value
			const original = resolve(dirname(path), value)
			const target = relative(dirname(output), original).replaceAll('\\', '/')
			return target.startsWith('.') ? target : `./${target}`
		})
		const rewritten = stampDeclaration(relocated, declaration.inputs, declaration.components)
		await mkdir(dirname(output), { recursive: true })
		const previous = await previousDeclaration(output)
		if (options.adjacent && previous !== undefined && !previous.startsWith(componentTypeDeclarationMarker)) continue
		if (previous !== rewritten) {
			if (options.adjacent) await writeFileAtomically(output, rewritten)
			else await writeFile(output, rewritten, 'utf8')
		}
		outputs.push(output)
	}
	return outputs
}
