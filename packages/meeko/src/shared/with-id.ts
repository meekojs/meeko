import type { Input, Output, Schema } from '../server/schema'

/** A Standard Schema result: the value, or the issues. */
type Result<O> = { value: O; issues?: undefined } | { issues: readonly unknown[] }

const idIssue = { message: 'Invalid id: Expected a non-empty string', path: ['id'] }
const objectIssue = { message: 'Invalid type: Expected an object with an id' }

/**
 * El schema que devuelve {@link withId}: la entrada y la salida del schema del cuerpo con
 * `id: string`.
 *
 * @typeParam S Schema del cuerpo.
 * @since 1.18.0
 * @example
 * ```ts
 * import type { Schema, WithId } from "@meekojs/meeko/server";
 *
 * type UpdateNote = WithId<Schema<{ text: string }>>; // Schema<{ id: string } & { text: string }>
 * ```
 */
export type WithId<S extends Schema<object, object>> = Schema<{ id: string } & Input<S>, { id: string } & Output<S>>

function combine<O extends object>(id: string, result: Result<O>): Result<{ id: string } & O> {
	if (result.issues) return { issues: result.issues }
	return { value: { ...result.value, id } }
}

/**
 * Une `id: string` a un schema del cuerpo, para la entrada «id + cambios» de un `update` o un
 * `remove` (`{ id, ...cambios }`). Valida que `id` sea una cadena no vacía y entrega el resto de la
 * entrada, sin `id`, al schema del cuerpo, así que sirve con cualquier Standard Schema (Valibot,
 * Zod…): un objeto estricto, un `pipe` con transformaciones o una unión, que con `v.intersect`
 * habría que repetir. La salida es la del cuerpo con `id`. Un issue del `id` lleva la ruta `id`;
 * los del cuerpo, las suyas.
 *
 * Es un schema público: puede vivir en `shared/` (se importa de `@meekojs/meeko/framework`) o
 * componerse en el contrato (`input: withId(noteChanges)`).
 *
 * @param schema Schema del cuerpo, cuya entrada y salida son objetos.
 * @returns Un Standard Schema de `{ id: string } & cuerpo`.
 * @since 1.18.0
 * @example
 * ```ts
 * // shared/schemas/note.ts
 * import * as v from "valibot";
 * import { withId } from "@meekojs/meeko/framework";
 *
 * export const noteChanges = v.object({ text: v.pipe(v.string(), v.trim()) });
 * export const updateNote = withId(noteChanges); // { id: string; text: string }
 * ```
 */
export function withId<S extends Schema<object, object>>(schema: S): WithId<S> {
	type Body = Output<S>
	return {
		'~standard': {
			version: 1,
			vendor: 'meeko',
			validate: (value: unknown) => {
				if (!value || typeof value !== 'object' || Array.isArray(value)) return { issues: [objectIssue] }
				const { id, ...body } = value as Record<string, unknown>
				if (typeof id !== 'string' || id === '') return { issues: [idIssue] }
				const result = schema['~standard'].validate(body) as Result<Body> | PromiseLike<Result<Body>>
				return 'then' in result ? Promise.resolve(result).then((settled) => combine(id, settled)) : combine(id, result)
			},
		},
	} as WithId<S>
}
