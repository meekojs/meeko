import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { scrollAreaTheme } from './theme'

/**
 * Props de `<UIScrollArea>`, una caja que desplaza su contenido con la barra nativa, fina y con los colores del tema
 * (`scrollbar-width: thin` y `scrollbar-color`, sin barra falsa hecha con JavaScript), y que no pasa el desplazamiento
 * a la página al llegar a un extremo (`overscroll-behavior: contain`). Para que desplace necesita un alto: `maxHeight`
 * (la escala de `--ui-scroll-area-max-height-*`), una clase (`h-64`) o el de su contenedor; `orientation="horizontal"`
 * desplaza hacia los lados dentro de su ancho.
 *
 * Con `label` (o `aria-labelledby`) es una región con nombre (`role="region"`) y entra en el orden del tabulador
 * (`tabindex="0"`), así que el teclado la desplaza con las flechas: necesario cuando dentro no hay nada enfocable, como
 * un texto largo. Si el contenido ya tiene enlaces o controles, el foco llega a través de ellos y el nombre sobra, salvo
 * que sirva de punto de referencia. Los demás atributos, como `id` o `style`, llegan al `<div>`. Su aspecto es la receta
 * `scrollAreaTheme` de `@meekojs/ui/theme`; la barra lee `--ui-scroll-area-thumb` y `--ui-scroll-area-track`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIScrollArea label="Registro de cambios" maxHeight="md"><p>Un texto largo…</p></UIScrollArea>
 * <UIScrollArea orientation="horizontal" class="rounded-md border"><UITable … /></UIScrollArea>
 * ```
 */
export type UIScrollAreaProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof scrollAreaTheme,
		{
			/**
			 * Nombre de la región desplazable: la convierte en `role="region"` con `tabindex="0"` para que el teclado la
			 * alcance. Úsalo cuando el contenido no tenga nada enfocable.
			 */
			readonly label?: string
			/** Eje en que desplaza: `vertical`, `horizontal` o `both`; `"vertical"` por defecto. */
			readonly orientation?: 'vertical' | 'horizontal' | 'both'
			/**
			 * Alto máximo de la escala de tokens: `sm`, `md`, `lg`, `xl` o `none`, sin máximo; `"none"` por defecto, y
			 * entonces el alto lo da una clase o el contenedor.
			 */
			readonly maxHeight?: 'none' | 'sm' | 'md' | 'lg' | 'xl'
			/** Clases adicionales del `<div>`: el borde, el radio o un alto propio. */
			readonly class?: string
		}
	>
