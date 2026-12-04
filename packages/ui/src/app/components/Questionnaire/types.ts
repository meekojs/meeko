import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { questionnaireTheme } from './theme'

/**
 * Una opción de una pregunta `single` o `multiple`: el texto basta, o un objeto con su `value` (lo que se envía) y su
 * `label` (lo que se ve; sin él, el `value`).
 *
 * @since 1.15.0
 * @example `{ value: 'pro', label: 'Plan Pro', description: 'Para equipos' }`
 */
export interface UIQuestionnaireOption {
	/** Lo que se guarda en la respuesta y se envía con el formulario. */
	readonly value: string
	/** El texto que se ve; por defecto, el `value`. */
	readonly label?: string
	/** Una línea de ayuda bajo la opción de una pregunta `multiple`. */
	readonly description?: string
	/** La opción no se puede elegir. */
	readonly disabled?: boolean
}

/**
 * Una pregunta de `<UIQuestionnaire>`: su `name` (la clave de la respuesta y el `name` del control), su `title` y su tipo.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const items: UIQuestionnaireItem[] = [
 * 	{ name: 'role', title: '¿Cuál es tu rol?', type: 'single', options: ['Diseño', 'Ingeniería'], required: true },
 * 	{ name: 'tools', title: '¿Qué herramientas usas?', type: 'multiple', options: ['Figma', 'Git', 'Linear'], skippable: true },
 * 	{ name: 'notes', title: '¿Algo más?', type: 'text', multiline: true, skippable: true },
 * ]
 * ```
 */
export interface UIQuestionnaireItem {
	/** Clave de su respuesta en `answers` y `name` de su control; única en el cuestionario. */
	readonly name: string
	/** El enunciado: el encabezado de la pregunta y el nombre accesible de su control. */
	readonly title: string
	/** Una ayuda bajo el enunciado, unida al control con `aria-describedby`. */
	readonly description?: string
	/** `single` (una opción, `UIRadioGroup`), `multiple` (varias, un `fieldset` de `UICheckbox`) o `text` (texto libre, `UIInput` o `UITextarea`). */
	readonly type: 'single' | 'multiple' | 'text'
	/** Las opciones de `single` y `multiple`. */
	readonly options?: readonly (string | UIQuestionnaireOption)[]
	/** Hay que responderla para avanzar y para enviar. */
	readonly required?: boolean
	/** Muestra el botón «Saltar», que avanza sin responder y borra lo escrito. Una pregunta `required` no se puede saltar. */
	readonly skippable?: boolean
	/** Con `type: 'text'`, el texto de ejemplo del campo. */
	readonly placeholder?: string
	/** Con `type: 'text'`, un `<textarea>` en lugar de un `<input>`. */
	readonly multiline?: boolean
	/** Con `type: 'text'` y sin `multiline`, el tipo del `<input>`: `text` (por defecto), `email`, `tel`, `url` o `number`. */
	readonly inputType?: 'text' | 'email' | 'tel' | 'url' | 'number'
	/** Con `type: 'text'`, el `autocomplete` del campo. */
	readonly autocomplete?: string
}

/** La respuesta a una pregunta: el texto de `single` y de `text`, o la lista de valores de `multiple`. */
export type UIQuestionnaireAnswer = string | readonly string[]

/**
 * Las respuestas de un cuestionario, un objeto por `name`: `{ role: 'Diseño', tools: ['Figma', 'Git'], notes: '…' }`.
 * Las preguntas sin responder o saltadas no aparecen.
 *
 * @since 1.15.0
 * @example `const answers = signal<UIQuestionnaireAnswers>({})`
 */
export type UIQuestionnaireAnswers = Readonly<Record<string, UIQuestionnaireAnswer>>

/**
 * Props de `<UIQuestionnaire>`, un cuestionario de varios pasos, un asistente que pregunta. Plataforma antes que
 * JavaScript: sin script es un `<form>` con todas las preguntas a la vista, cada una con su encabezado, su ayuda y su
 * control (`UIRadioGroup`, un `fieldset` de `UICheckbox`, `UIInput` o `UITextarea` dentro de un `UIField`), y se envía de
 * forma nativa a `action` con `method` (los atributos del `<form>` pasan tal cual), con la validación nativa de
 * `required`. Con JavaScript muestra una pregunta cada vez, con una barra de progreso (`<progress>`) y el texto
 * «Pregunta 2 de 5» (un `role="status"`, que se anuncia), y los botones Anterior, Saltar (sólo en una pregunta
 * `skippable`), Siguiente y, en la última, Enviar. Al avanzar el foco va al encabezado de la pregunta nueva. Una pregunta
 * `required` sin responder no deja avanzar: su `UIField` (o un mensaje `role="alert"` unido al grupo con
 * `aria-describedby`) muestra el error y el foco va a su primer control; Enter en un campo avanza igual que Siguiente.
 *
 * `model:answers` es el objeto de respuestas, por `name`, y `model:step` el paso actual (empieza en `0`; con `summary`, el
 * resumen es el paso `items.length`). El evento `submit` entrega las respuestas de las preguntas contestadas; sin `action`,
 * el componente cancela el envío nativo, y con `action`, lo deja seguir tras validar. Con `summary`, el último paso es un
 * resumen editable (una lista con un botón «Editar» por pregunta) antes de enviar. Los textos accesibles son `questionnaire`
 * de `ui.messages`. Su aspecto es la receta `questionnaireTheme` y `ui` añade clases a sus slots: `base`, `progress`,
 * `status`, `bar`, `question`, `title`, `optional`, `description`, `options`, `error`, `actions`, `end`, `summary`, `summaryList`,
 * `summaryItem`, `summaryTerm` y `summaryAnswer`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIQuestionnaire label="Alta" bind:items="questions" model:answers="answers" summary on:submit="send" />
 * ```
 */
export type UIQuestionnaireProps = Omit<ElementAttributes<'form'>, 'class'> &
	UIThemeProps<
		typeof questionnaireTheme,
		{
			/** Las preguntas, en el orden en que se hacen. */
			items: readonly UIQuestionnaireItem[]
			/** Nombre accesible del formulario (`aria-label`); por defecto, el mensaje `questionnaire.label`. */
			label?: string
			/** Añade un último paso con el resumen de las respuestas, editables, antes de enviar; `false` por defecto. */
			summary?: boolean
			/** Nivel de los encabezados de las preguntas, de `2` a `6`; `3` por defecto. */
			headingLevel?: 2 | 3 | 4 | 5 | 6
			/** Clases adicionales del `<form>`; equivale a `ui.base`. */
			class?: string
		}
	>
