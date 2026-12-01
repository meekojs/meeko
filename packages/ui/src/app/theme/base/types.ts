import type { hueNames } from './hues'
import type { variants } from './variants'

/** Catálogo de estilos compartidos. */
export type Variants = typeof variants
/** Propiedades que puede seleccionar una receta. */
export type VariantKey = keyof Variants

/**
 * Color de los componentes de `@meekojs/ui`: los semánticos y `auto`, el acento de la superficie en la que está el
 * elemento (`primary` en la página y en las superficies neutras).
 */
export type AppearanceColor = Extract<keyof Variants['color'], string>
/** Tono crudo de Radix Colors; solo se acepta si `appearance()` recibe la paleta `hues`. */
export type Hue = (typeof hueNames)[number]
/** Tratamiento visual que se combina con un color. */
export type AppearanceVariant = Extract<keyof Variants['variant'], string>
/** Tamaño de control. */
export type AppearanceSize = Extract<keyof Variants['size'], string>
/** Radio del contorno. */
export type AppearanceRadius = Extract<keyof Variants['radius'], string>

/**
 * Paleta opcional de tonos crudos que exporta `@meekojs/ui/theme/hues`: sus nombres. Cada uno añade la clase
 * `tone-<nombre>`, que pinta la hoja `@meekojs/ui/hues`.
 */
export interface HuePalette {
	readonly names: readonly Hue[]
}

/** Segundo argumento de `appearance()`. */
export interface AppearanceConfig {
	/** Slot de una receta con `slots` que recibe las clases; sin él van a la raíz (`base`). */
	readonly slot?: string
	/** Habilita los tonos crudos de Radix Colors además de los colores semánticos. */
	readonly hues?: HuePalette
}

/** `true` si la configuración incluye la paleta de tonos crudos. */
export type HasHues<C> = C extends { readonly hues: HuePalette } ? true : false
/** Slot elegido en la configuración, o `undefined`. */
export type SlotOf<C> = C extends { readonly slot: infer S extends string } ? S : undefined

/** Catálogo efectivo: con tonos crudos, `color` también admite los nombres de Radix, cada uno con su clase de tono. */
type Catalog<H extends boolean> = Omit<Variants, 'color'> & { readonly color: Variants['color'] & (H extends true ? { readonly [K in Hue]: `tone-${K}` } : unknown) }

/** Valores disponibles para una propiedad. */
export type VariantValue<K extends VariantKey, H extends boolean = false> = Extract<keyof Catalog<H>[K], string>

/** Habilita todos los valores con true o elige un subconjunto con una lista. */
export type AppearanceOptions<H extends boolean = false> = {
	[K in VariantKey]?: boolean | readonly VariantValue<K, H>[]
}

type EnabledSelection = true | readonly string[]

/** Las clases de un valor, dirigidas a un slot si se pidió; un valor vacío no necesita slot. */
type SlotClass<Class, S> = [S] extends [string] ? (Class extends '' ? '' : { [K in S]: Class }) : Class

type SelectedValues<K extends VariantKey, Selection, S, H extends boolean> = Selection extends true ? { -readonly [V in keyof Catalog<H>[K]]: SlotClass<Catalog<H>[K][V], S> } : Selection extends readonly string[] ? { -readonly [V in Extract<Selection[number], VariantValue<K, H>>]: SlotClass<Catalog<H>[K][V & keyof Catalog<H>[K]], S> } : never

/** Variantes habilitadas y sus valores, con las claves literales de cada selección. */
export type SelectedVariants<T extends AppearanceOptions<H>, S = undefined, H extends boolean = false> = {
	-readonly [K in keyof T & VariantKey as T[K] extends EnabledSelection ? K : never]: SelectedValues<K, T[K], S, H>
}

/**
 * Resultado de `appearance()`, listo para extenderse en `defineTheme()`. `compoundVariants` siempre está vacío: el
 * color y la variante pintan cada uno con sus clases. Se conserva para que `...appearance()` siga extendiendo una
 * receta junto a sus propias compuestas.
 */
export interface Appearance<T extends AppearanceOptions<H>, S = undefined, H extends boolean = false> {
	variants: SelectedVariants<T, S, H>
	compoundVariants: []
}

/** Props de una receta que habilita las propiedades principales del catálogo con sus colores semánticos. */
export interface AppearanceProps {
	variant?: AppearanceVariant
	color?: AppearanceColor
	size?: AppearanceSize
	radius?: AppearanceRadius
}
