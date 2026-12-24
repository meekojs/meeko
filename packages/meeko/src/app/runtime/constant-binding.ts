/**
 * Type-only wrapper of a `const` of the script on its way from the setup to the template. An object
 * widens the literal types of its properties, so without it `const size = 'sm'` would reach the
 * template as a `string`.
 */

/**
 * `T` inside an object, as TypeScript infers it from a `const`: `'sm'`, which still widens to
 * `string` where a `const` does (`let copy = size`, a type parameter inferred from it).
 *
 * The second part is always `unknown`, which adds nothing. It is there because TypeScript keeps the
 * literal type of an argument only when the type parameter is at the top level of the return type,
 * and a branch of a conditional type counts as such.
 */
export type ConstantBinding<T> = { readonly value: T } & ([T, 1] extends [never, 2] ? T : unknown)

/** Wraps a `const` of the script in the object that the setup returns. Only in the code of the type check. */
export function constantBinding<T>(value: T): ConstantBinding<T> {
	return { value } as ConstantBinding<T>
}
