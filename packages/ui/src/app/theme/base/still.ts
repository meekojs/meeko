/**
 * The classes of a treatment without its pointer states (`not-disabled:hover:*`, `not-disabled:active:*`): for a box
 * that is not a control, such as a card, a badge or a message, which a `<section>` or a `<span>` would match.
 */
export const still = (classes: string): string =>
	classes
		.split(' ')
		.filter((name) => !name.startsWith('not-disabled:'))
		.join(' ')

/** The classes of one treatment, as a string or aimed at the slots of a recipe. */
type Treatment = string | Readonly<Record<string, string>>

/** The same treatment without its pointer states, keeping its shape. */
type StillTreatment<C> = C extends string ? string : { -readonly [S in keyof C]: string }

/**
 * The treatments of a selection of `appearance()` (`selection.variants.variant`) without their pointer states, with
 * the same keys and slots, for a recipe that does not react to the pointer.
 *
 * @example
 * ```ts
 * const selection = appearance({ variant: ['soft', 'solid'], color: true }, { slot: 'base' })
 * const variants = { ...selection.variants, variant: stillTreatments(selection.variants.variant) }
 * ```
 *
 * To keep the whole selection, use {@link stillSelection}.
 */
export const stillTreatments = <const V extends Readonly<Record<string, Treatment>>>(treatments: V): { -readonly [K in keyof V]: StillTreatment<V[K]> } => Object.fromEntries(Object.entries(treatments).map(([name, classes]) => [name, typeof classes === 'string' ? still(classes) : Object.fromEntries(Object.entries(classes).map(([slot, value]) => [slot, still(value)]))])) as { -readonly [K in keyof V]: StillTreatment<V[K]> }

/** The `variants` of a selection of `appearance()` with its `variant` axis still: `{ ...variants, variant: stillTreatments(variants.variant) }`. */
export const stillSelection = <const S extends { readonly variant: Readonly<Record<string, Treatment>> }>(variants: S): Omit<S, 'variant'> & { variant: { -readonly [K in keyof S['variant']]: StillTreatment<S['variant'][K]> } } => ({ ...variants, variant: stillTreatments(variants.variant) }) as never
