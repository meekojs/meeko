import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { ComposerSubmitOn } from '../../utils/composer'
import type { composerTheme, UIComposerRadius, UIComposerSize } from './theme'

export type { ComposerSubmitOn, UIComposerRadius, UIComposerSize }

/**
 * Lo que `<UIComposer>` pasa al snippet `submit`: si espera una respuesta (`loading`) y si lo escrito se puede enviar
 * (`canSubmit`: hay texto, o `allowEmpty`, y no está desactivado ni esperando).
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UIComposer on:submit="send">
 * 	<snippet name="submit" params="state"><UIButton type="submit" bind:disabled="!state.canSubmit">Enviar</UIButton></snippet>
 * </UIComposer>
 * ```
 */
export interface ComposerSubmitState {
	/** Hay una respuesta en camino: el botón por defecto es el de detener. */
	readonly loading: boolean
	/** Lo escrito se puede enviar ahora. */
	readonly canSubmit: boolean
}

/**
 * Snippets de `<UIComposer>`: `attachments` es la fila de adjuntos encima del texto, `actions` los botones al inicio de
 * la fila inferior, `submit` sustituye al botón de enviar y detener y `footer` es el texto tenue bajo la caja.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UIComposer on:submit="send">
 * 	<snippet name="actions"><UIIconButton label="Adjuntar" icon="plus" size="sm" /></snippet>
 * 	<snippet name="footer">Enter envía, Mayús + Enter salta de línea.</snippet>
 * </UIComposer>
 * ```
 */
export interface ComposerSnippets {
	/** Los adjuntos del mensaje, encima del texto: un `<UIAttachmentGroup>` con sus `<UIAttachment>`. */
	attachments?: []
	/** Botones al inicio de la fila inferior: adjuntar, elegir el modelo… */
	actions?: []
	/** Sustituye al botón de enviar y detener; recibe `{ loading, canSubmit }`. */
	submit?: [state: ComposerSubmitState]
	/** Texto tenue bajo la caja, fuera del borde: un aviso legal o la ayuda del teclado. */
	footer?: []
}

/**
 * Lo que `<UIComposer>` expone a su padre por una `ref:`.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const composer = useElementRef('composer')
 * const reply = (text: string) => { composer.value?.focus() }
 * ```
 */
export interface ComposerExposed {
	/** Pone el foco en el campo de texto. */
	focus(): void
	/** Vacía el campo y le devuelve su altura mínima. */
	clear(): void
}

/**
 * Props de `<UIComposer>`, la caja de envío de una conversación (con personas o con un modelo): un `<form>` con aspecto
 * de campo único, con un `<textarea>` nativo que crece con el texto, una fila de acciones y el botón de enviar. Es la zona
 * `composer` de `<UILayoutChat>`.
 *
 * El valor es el `model` (un `string`), o el campo sin modelo, y con `name` el formulario se envía sin JavaScript. El
 * campo crece de `rows` (`1`) a `maxRows` (`8`) líneas y a partir de ahí se desplaza, sin redimensionado manual: los
 * navegadores que conocen `field-sizing: content` lo hacen sin script y, en los demás, el componente fija la altura tras
 * hidratar. Con `submitOn="enter"` (por defecto) `Enter` envía y `Mayús`+`Enter` salta de línea; con `"mod-enter"`
 * envía `Ctrl`/`Cmd`+`Enter`. Nunca envía mientras un método de entrada (IME) compone texto, y con un puntero grueso
 * (`pointer: coarse`: un teléfono, una tableta) `Enter` salta de línea y se envía con el botón. No envía un texto vacío o
 * de espacios (salvo `allowEmpty`, para enviar sólo adjuntos), ni con `disabled` o `loading`.
 *
 * Al enviar emite `submit` con el texto recortado, vacía el campo (`clearOnSubmit`, `true` por defecto) y conserva el
 * foco en él. Con `loading` (llega una respuesta) el botón pasa a «Detener» y emite `stop`; el campo sigue editable, pero
 * no envía. Con `action` el formulario es nativo: emite `submit` y lo deja enviarse, sin vaciarlo ni retener el
 * evento. `disabled` desactiva el campo y los botones. El botón de enviar espera, activo, hasta hidratar: sólo entonces se
 * desactiva cuando no se puede enviar, para que sin JavaScript el formulario nativo funcione.
 *
 * Los textos son `composer.label`, `composer.send` y `composer.stop` de `ui.messages`, o `label`, `sendLabel` y
 * `stopLabel`. `placeholder`, `name`, `maxlength`, `minlength`, `required`, `readonly`, `spellcheck` y `autofocus` llegan al
 * `<textarea>`, y `action`, `method`, `id` y el resto de atributos del `<form>`, a la raíz. Con el snippet `footer`, el campo apunta a él con
 * `aria-describedby`. `ui` añade clases a sus slots: `base`, `field`, `attachments`, `input`, `toolbar`, `actions`,
 * `submit` y `footer`. Por una `ref:` expone `focus()` y `clear()`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UIComposer model="draft" placeholder="Escribe un mensaje" bind:loading="replying.value" on:submit="send" on:stop="cancel">
 * 	<snippet name="footer">El asistente puede equivocarse.</snippet>
 * </UIComposer>
 * ```
 */
export type UIComposerProps = Omit<ElementAttributes<'form'>, 'class'> &
	UIThemeProps<
		typeof composerTheme,
		{
			/** Tamaño de la caja: `sm`, `md` (por defecto) o `lg`. */
			size?: UIComposerSize
			/** Radio del contorno, de `none` a `full`; `"lg"` por defecto. */
			radius?: UIComposerRadius
			/** Líneas con las que empieza el campo; `1` por defecto. */
			rows?: number
			/** Líneas a las que deja de crecer; a partir de ahí se desplaza. `8` por defecto. */
			maxRows?: number
			/** Qué tecla envía: `enter` (por defecto; `Mayús`+`Enter` salta de línea) o `mod-enter` (`Ctrl`/`Cmd`+`Enter`). */
			submitOn?: ComposerSubmitOn
			/** Envía aunque no haya texto, para mensajes de sólo adjuntos; `false` por defecto. */
			allowEmpty?: boolean
			/** Vacía el campo al enviar, si el formulario no es nativo (sin `action`); `true` por defecto. */
			clearOnSubmit?: boolean
			/** Llega una respuesta: el botón pasa a «Detener» y no se envía hasta que acabe. */
			loading?: boolean
			/** Desactiva el campo y los botones. */
			disabled?: boolean
			/** Texto de ayuda del campo vacío. */
			placeholder?: string
			/** Nombre del campo en el envío del formulario. */
			name?: string
			/** Máximo de caracteres del texto. */
			maxlength?: number
			/** Mínimo de caracteres del texto, para el envío nativo. */
			minlength?: number
			/** El campo es obligatorio en el envío nativo. */
			required?: boolean
			/** El campo se puede leer y seleccionar, pero no cambiar. */
			readonly?: boolean
			/** Corrección ortográfica del navegador; la del documento por defecto. */
			spellcheck?: boolean
			/** Pone el foco en el campo al cargar. */
			autofocus?: boolean
			/** Nombre accesible del campo; por defecto, el mensaje `composer.label`. */
			label?: string
			/** Nombre accesible del botón de enviar; por defecto, el mensaje `composer.send`. */
			sendLabel?: string
			/** Nombre accesible del botón de detener; por defecto, el mensaje `composer.stop`. */
			stopLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			class?: string
		}
	>
