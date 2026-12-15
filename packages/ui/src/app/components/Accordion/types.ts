import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { accordionTheme } from './theme'

/**
 * Una sección de `<UIAccordion>`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const items: UIAccordionItem[] = [{ value: 'shipping', title: 'Envíos' }, { value: 'returns', title: 'Devoluciones', disabled: true }]
 * ```
 */
export interface UIAccordionItem {
	/** Identifica la sección: es lo que contiene el modelo `open` cuando está abierta. Único en el acordeón. */
	readonly value: string
	/** Título de la sección: el texto de su `<summary>` y su nombre accesible, salvo que el snippet `title` pinte otra cosa. */
	readonly title: string
	/** No se puede abrir ni cerrar, y el teclado la salta. */
	readonly disabled?: boolean
}

/**
 * El modelo `open` de `<UIAccordion>`: el `value` de la sección abierta o `null` si todas están cerradas; con
 * `multiple`, la lista de los `value` abiertos.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const open = signal<AccordionModel<false>>('shipping') // string | null
 * const several = signal<AccordionModel<true>>(['shipping', 'returns']) // string[]
 * ```
 */
export type AccordionModel<Multiple extends boolean = false> = Multiple extends true ? string[] : string | null

/**
 * Snippets de `<UIAccordion>`: `item` es el contenido de cada sección, que recibe la sección, y `title`
 * sustituye el texto de su título.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIAccordion bind:items="items">
 * 	<snippet name="item" params="item"><p>Contenido de {item.title}</p></snippet>
 * </UIAccordion>
 * ```
 */
export interface AccordionSnippets {
	/** El contenido de una sección. */
	item: [item: UIAccordionItem]
	/** El título de cada sección, dentro de su `<summary>`; sin él, su `title`. Sólo contenido en línea: nada interactivo. */
	title?: [item: UIAccordionItem]
	/**
	 * Lo que se pinta en una sección mientras su contenido carga (un componente de dentro con `await useApi(…)`); sin él,
	 * un esqueleto. Cada sección espera por separado. El estado de carga se activa con `lazy` o con este snippet o `error`.
	 *
	 * @since 2.2.0
	 */
	loading?: []
	/**
	 * Lo que se pinta en una sección cuando su contenido no se pudo cargar, con el error y `retry`, que vuelve a cargarlo;
	 * sin él, un aviso con «Reintentar».
	 *
	 * @since 2.2.0
	 */
	error?: [error: Error, retry: () => void]
}

/**
 * Props de `<UIAccordion>`, varias secciones plegables. Cada sección es un `<details>` nativo con su `<summary>`, como
 * `<UIDisclosure>` y con el mismo aspecto: se abre con el teclado y sin JavaScript, y su contenido está en el documento
 * aunque esté plegado. Por defecto es exclusivo: todos los `<details>` comparten el atributo `name`, así que el
 * navegador cierra el abierto cuando se abre otro; con `multiple` cada sección es independiente. El modelo `open`
 * (`model:open`) sigue al evento `toggle` de cada una: es el `value` abierto (`string | null`) o, con `multiple`, la lista
 * de los abiertos (`string[]`). `layout` elige filas separadas por líneas o dentro de una card. `ui` añade clases a
 * sus slots: `base`, `item`, `summary`, `title`, `icon` y `body`. Los demás atributos, como `id` o `aria-label`, llegan
 * al elemento raíz.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIAccordion model:open="open" bind:items="items">
 * 	<snippet name="item" params="item"><p>{item.title}</p></snippet>
 * </UIAccordion>
 * <UIAccordion multiple layout="card" model:open="several" bind:items="items" headingLevel="3">
 * 	<snippet name="item" params="item"><p>{item.title}</p></snippet>
 * </UIAccordion>
 * ```
 */
export type UIAccordionProps<Multiple extends boolean = false> = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof accordionTheme,
		{
			/** Las secciones, en orden. */
			readonly items: readonly UIAccordionItem[]
			/** Varias secciones abiertas a la vez; el modelo `open` pasa a ser la lista de las abiertas. Exclusivo por defecto. */
			readonly multiple?: Multiple
			/**
			 * Disposición: `divided`, filas separadas por líneas, o `card`, dentro de una caja con borde; `"divided"`
			 * por defecto.
			 */
			readonly layout?: 'divided' | 'card'
			/**
			 * Nivel del encabezado (`2` a `6`) que envuelve el título dentro del `<summary>`, para que cada sección
			 * aparezca en la lista de encabezados. Sin él, el título es texto: elige el nivel que sigue al de la
			 * sección donde está el acordeón.
			 */
			readonly headingLevel?: 2 | 3 | 4 | 5 | 6
			/**
			 * Monta el contenido de cada sección la primera vez que se abre, en lugar de con la página, y lo conserva al
			 * cerrarla. Lo que carga (`await useApi(…)` en un componente de la sección) se pide entonces, con el snippet
			 * `loading` mientras llega. Sin ella, todas las secciones van en el HTML del servidor.
			 *
			 * @since 2.2.0
			 * @example `<UIAccordion lazy bind:items="items"><snippet name="item" params="item"><Answers bind:id="item.value" /></snippet></UIAccordion>`
			 */
			readonly lazy?: boolean
			/**
			 * Milisegundos que espera antes de pintar `loading`, para que una carga rápida no parpadee; 0 por defecto.
			 *
			 * @since 2.2.0
			 */
			readonly loadingDelay?: number
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
