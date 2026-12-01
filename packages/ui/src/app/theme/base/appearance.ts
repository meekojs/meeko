import type { Appearance, AppearanceConfig, AppearanceOptions, HasHues, SlotOf, VariantKey } from './types'

import { variants } from './variants'

/**
 * Selecciona del catálogo las variantes que admite una receta, para extenderlas en `defineTheme()`. El color añade
 * la clase de su tono (`tone-primary`, `tone-auto`…) y la variante, sus clases sobre ese tono (`bg-tone-9`…): no
 * hay compuestas color × variante, y `compoundVariants` queda vacío.
 *
 * Solo conoce los colores semánticos y `auto`. Los tonos crudos de Radix se habilitan pasando la paleta de
 * `@meekojs/ui/theme/hues` en `config.hues` (sus clases `tone-<nombre>` están en la hoja `@meekojs/ui/hues`). Con
 * `config.slot`, las clases van a ese slot de una receta con `slots` en lugar de a `base`.
 *
 * @example
 * ```ts
 * const badge = defineTheme({
 * 	...appearance({ variant: ['solid', 'soft'], color: true, radius: ['sm', 'full'] }),
 * 	defaultVariants: { variant: 'soft', color: 'neutral', radius: 'full' },
 * })
 * ```
 */
export function appearance<const T extends AppearanceOptions<HasHues<C>>, const C extends AppearanceConfig = NonNullable<unknown>>(options: T & Record<Exclude<keyof T, VariantKey>, never>, config?: C): Appearance<T, SlotOf<C>, HasHues<C>> {
	const slot = config?.slot
	const target = (className: string) => (slot && className ? { [slot]: className } : className)
	// The tone of a hue is a class of the sheet of @meekojs/ui/hues, not a utility that Tailwind must find.
	const catalog = (key: VariantKey): Readonly<Record<string, string>> => (key === 'color' && config?.hues ? { ...variants.color, ...Object.fromEntries(config.hues.names.map((hue) => [hue, `tone-${hue}`])) } : variants[key])

	const selected: Record<string, Record<string, unknown>> = {}
	for (const key of Object.keys(options) as VariantKey[]) {
		const values = options[key]
		if (!values || !Object.hasOwn(variants, key)) continue

		const source = catalog(key)
		const names = values === true ? Object.keys(source) : values.filter((value: string) => Object.hasOwn(source, value))
		selected[key] = Object.fromEntries(names.map((value) => [value, target(source[value] ?? '')]))
	}

	return { variants: selected, compoundVariants: [] } as unknown as Appearance<T, SlotOf<C>, HasHues<C>>
}
