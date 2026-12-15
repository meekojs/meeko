import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { sectionHeaderTheme } from './theme'

/**
 * Snippets de `<UISectionHeader>`: `eyebrow`, `title` y `description` sustituyen a sus props por contenido con marcado;
 * `leading` va antes del texto, `meta` bajo la descripción y `actions`, después del texto.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UISectionHeader title="Pedidos" layout="inline">
 * 	<snippet name="eyebrow"><UIBadge color="success">En vivo</UIBadge></snippet>
 * 	<snippet name="actions"><UIButton>Exportar</UIButton></snippet>
 * </UISectionHeader>
 * ```
 */
export interface SectionHeaderSnippets {
	/** Antetítulo con marcado (un `<UIBadge>`, un `<UIMarker>`); sustituye a `eyebrow`. */
	eyebrow?: []
	/**
	 * Contenido del encabezado con marcado (un texto editable, una palabra destacada), dentro de su `<h2>`; sustituye a `title`.
	 *
	 * @since 2.2.0
	 */
	title?: []
	/** Descripción con marcado (un enlace, un énfasis); sustituye a `description`. */
	description?: []
	/** Lo que va antes del texto: un botón de volver, una marca o un estado. */
	leading?: []
	/** Metadatos bajo la descripción: una fecha, un autor, unos contadores. */
	meta?: []
	/** Acciones: en columna en una pantalla estrecha y en fila desde `sm`. */
	actions?: []
}

/**
 * Props de `<UISectionHeader>`, el encabezado de un bloque de una página: un antetítulo, el título, una descripción,
 * unos metadatos y unas acciones. El título es un `<h2>`, o el nivel de `headingLevel`, y `headingId` le da un `id` para
 * nombrar la sección con `aria-labelledby`. Es distinto de `<UIPageHeader>`, el `<h1>` único de la página: éste va
 * dentro de ella, en cada sección, y puede repetirse. `size` fija la escala del título y el ritmo del bloque; `layout`,
 * su disposición, y `align`, su alineación en `stacked`. Su aspecto es la receta `sectionHeaderTheme` de
 * `@meekojs/ui/theme`; `ui` añade clases a sus slots: `base`, `leading`, `text`, `eyebrow`, `title`, `description`,
 * `meta`, `actions` y `aside`. Los demás atributos, como `id` o `data-*`, llegan a la raíz.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <section aria-labelledby="plans">
 * 	<UISectionHeader headingId="plans" eyebrow="Precios" title="Un plan para cada equipo" description="Cambia de plan cuando quieras." align="center" size="lg" />
 * </section>
 * <UISectionHeader title="Notas internas" size="sm" layout="inline" bind:headingLevel="3">
 * 	<snippet name="actions"><UIButton size="sm">Añadir</UIButton></snippet>
 * </UISectionHeader>
 * ```
 */
export type UISectionHeaderProps = Omit<ElementAttributes<'div'>, 'class' | 'title'> &
	UIThemeProps<
		typeof sectionHeaderTheme,
		{
			/** Texto del encabezado. El snippet `title` lo sustituye; da siempre uno de los dos. */
			readonly title?: string
			/** Antetítulo breve sobre el título. El snippet `eyebrow` lo sustituye. */
			readonly eyebrow?: string
			/** Texto de apoyo bajo el título, en texto atenuado y con la medida de lectura. El snippet `description` lo sustituye. */
			readonly description?: string
			/** `id` del título, para nombrar la sección con `aria-labelledby`. */
			readonly headingId?: string
			/**
			 * Nivel del encabezado, de `1` a `6`; `2` por defecto. Usa `1` sólo en una página sin `<UIPageHeader>`, como la
			 * portada de una web, y no saltes niveles: una subsección de un `2` es un `3`.
			 */
			readonly headingLevel?: 1 | 2 | 3 | 4 | 5 | 6
			/**
			 * Escala del título, que fija también el ritmo del bloque: `sm` (una subsección), `md`, `lg`, `xl` o `display`
			 * (una portada); `"md"` por defecto.
			 */
			readonly size?: 'sm' | 'md' | 'lg' | 'xl' | 'display'
			/**
			 * Disposición: `stacked`, en columna; `split`, el título a la izquierda y la descripción, los metadatos y las
			 * acciones a la derecha desde `lg`, o `inline`, el texto a la izquierda y las acciones a la derecha desde `sm`;
			 * `"stacked"` por defecto.
			 */
			readonly layout?: 'stacked' | 'split' | 'inline'
			/** Alineación en `stacked`: `start` o `center`; `"start"` por defecto. */
			readonly align?: 'start' | 'center'
			/** Elemento de la raíz: `div` o `header`, cuando encabeza un `<article>` o una `<section>`; `"div"` por defecto. */
			readonly as?: 'div' | 'header'
			/** Clases adicionales de la raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
