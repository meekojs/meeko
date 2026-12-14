import ts from '@typescript/typescript6'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { schemaTypesError, standardSchemaTypes } from '../src/framework/standard-schema-types.ts'

test('Standard Schema types reject nested erasure and accept recursive contracts', async () => {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko/standard-schema-types-'))
	const file = join(root, 'schemas.ts')
	try {
		await writeFile(
			file,
			`const schema = <I, O = I>() => ({ "~standard": { version: 1 as const, types: undefined as unknown as { input: I; output: O }, validate: (value: unknown) => ({ value: value as O }) } });
type Phantom<T> = { ok: string };
interface Recursive { value: string; children?: readonly Recursive[] }
const nestedAny = schema<{ nested: { value: any } }>();
const unionUnknown = schema<{ variant: { ok: string } | { bad: unknown } }>();
const intersectionNever = schema<{ payload: { ok: string } & { bad: never } }>();
const indexedAny = schema<{ lookup: Record<string, any> }>();
const tupleUnknown = schema<readonly [string, unknown]>();
const genericAny = schema<{ map: Map<string, any> }>();
const phantomAny = schema<Phantom<any>>();
const unsafeOutput = schema<string, { meta: unknown }>();
const recursive = schema<Recursive>();
const bare = schema<any>();
const files = schema<{ avatar: File; gallery: Blob[] }>();
const dates = schema<{ range: Date[] }>();
const transformedDate = schema<{ when: string }, { when: Date }>();
const coercedNumber = schema<{ age: unknown }, { age: number }>();
const coercedDate = schema<{ when: unknown }, { when: Date }>();
const notSchema = { validate: (value: unknown) => value };
`,
		)
		const program = ts.createProgram({
			rootNames: [file],
			options: {
				target: ts.ScriptTarget.ES2022,
				module: ts.ModuleKind.NodeNext,
				moduleResolution: ts.ModuleResolutionKind.NodeNext,
				strict: true,
				noEmit: true,
			},
		})
		const checker = program.getTypeChecker()
		const source = program.getSourceFile(file)
		assert.ok(source)
		const declarations = new Map<string, ts.Identifier>()
		for (const statement of source.statements) {
			if (!ts.isVariableStatement(statement)) continue
			for (const declaration of statement.declarationList.declarations) {
				if (ts.isIdentifier(declaration.name)) declarations.set(declaration.name.text, declaration.name)
			}
		}
		for (const name of ['nestedAny', 'unionUnknown', 'intersectionNever', 'indexedAny', 'tupleUnknown', 'genericAny', 'phantomAny', 'unsafeOutput']) {
			const expression = declarations.get(name)
			assert.ok(expression, name)
			assert.throws(() => standardSchemaTypes(expression, checker, () => new Error(`unsafe ${name}`)), new RegExp(`unsafe ${name}`))
		}
		// The error names where the erased type is, so a composed schema says which part fails.
		// It also says what to declare instead, for the types that a schema library gives most often.
		const where: ReadonlyArray<[string, RegExp]> = [
			['nestedAny', /concretos: el tipo de entrada tiene any en "nested\.value"\. Declara su forma;.*z\.json\(\)\)$/],
			['unionUnknown', /el tipo de entrada tiene unknown en "variant\.bad"\. Declara su forma;/],
			['indexedAny', /el tipo de entrada tiene any en "lookup\[string\]"\. Declara su forma;/],
			['tupleUnknown', /el tipo de entrada tiene unknown en "\[1\]"\. Declara su forma;/],
			['unsafeOutput', /el tipo de salida tiene unknown en "meta"\. Declara su forma;/],
			['bare', /el tipo de entrada es any\. Declara su forma;/],
			['dates', /el tipo de entrada tiene Date en "range\[\]"\. Un Date no viaja en JSON ni en la URL: .*z\.iso\.datetime\(\)/],
			['transformedDate', /el tipo de salida tiene Date en "when"\. Un Date no viaja/],
			['coercedNumber', /el tipo de entrada tiene unknown en "age"\. Una conversión admite cualquier entrada: .*z\.string\(\)\.pipe\(z\.coerce\.number\(\)\)/],
			['coercedDate', /el tipo de entrada tiene unknown en "when"\. Un Date no viaja/],
			['notSchema', /no es un Standard Schema: le falta "~standard"$/],
		]
		for (const [name, message] of where) assert.throws(() => standardSchemaTypes(declarations.get(name)!, checker, schemaTypesError(`schemas.ts: ${name}`)), message, name)
		// `File` and `Blob` are concrete by their name: their methods do not leak `TResult1`.
		assert.doesNotThrow(() => standardSchemaTypes(declarations.get('files')!, checker, () => new Error('files rejected')))
		const recursive = declarations.get('recursive')
		assert.ok(recursive)
		assert.doesNotThrow(() => standardSchemaTypes(recursive, checker, () => new Error('recursive rejected')))
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
