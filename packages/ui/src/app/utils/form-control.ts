import type { ReadonlySignal, Signal } from '@meekojs/meeko'

import { computed } from '@meekojs/meeko'

import type { UIFormField } from '../types/forms'

import { useFieldDescription } from './field-context'

/** What a form control reads from its own props, besides the attributes it forwards. Read on every access, so it follows them. */
export interface FormControlOptions<Field> {
	/** Ids that go after the ones the control receives: the description of a checkbox. */
	readonly alsoDescribedBy?: string | undefined
	/** `describedBy` of the control, which wins over the `aria-describedby` attribute and over the field. */
	readonly describedBy?: string | undefined
	/** The message of the control, which wins over the field's and marks the control as invalid. */
	readonly error?: string | undefined
	/** `form.field('x')` of `useForm`: its signal replaces the model, and its id, name, invalid and describedBy fill in what the props do not give. */
	readonly field?: UIFormField<Field> | undefined
	/** `invalid` of the control: `true` marks it, whatever the field says. */
	readonly invalid?: boolean | undefined
	/** The id of the message, for a control that paints its own; a field gives it its `<id>-error`. Without it there is no message. */
	readonly messageId?: string | undefined
	/** The message of the field is painted by something else, such as the `<UIField>` around a control with its label hidden. */
	readonly messageOutside?: boolean | undefined
}

/** The attributes of the control that a form field can fill in; the ones left over of the props (`rest`). Typed as the element does: any value, `null` and `undefined` mean none. */
export interface FormControlAttributes {
	readonly 'aria-describedby'?: unknown
	readonly 'aria-label'?: unknown
	readonly 'aria-labelledby'?: unknown
	readonly id?: unknown
	readonly name?: unknown
}

/** The text of an attribute that is a string or a number, and `undefined` for anything else. */
const text = (value: unknown): string | undefined => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined)

/** What a template binds to the control. */
export interface FormControl<Model, Field> {
	/** The `aria-invalid` of the control: `'true'` or no attribute. */
	readonly ariaInvalid: ReadonlySignal<'true' | undefined>
	/** The `aria-describedby` of the control: its `describedBy`, then the attribute, then the field's and the `<UIField>` around it (if its id is the control's), then `alsoDescribedBy`. */
	readonly describedBy: ReadonlySignal<string | undefined>
	/** The `id` of the control: the attribute, or the field's. */
	readonly id: ReadonlySignal<string | undefined>
	/** Whether the control is invalid, by its own prop or by its field. */
	readonly invalid: ReadonlySignal<boolean>
	/** The message to paint: `error`, or the field's unless something else describes the control. */
	readonly message: ReadonlySignal<string | undefined>
	/** The `id` of the message. */
	readonly messageId: ReadonlySignal<string | undefined>
	/** The `name` of the control: the attribute, or the field's. */
	readonly name: ReadonlySignal<string | undefined>
	/** The signal that holds the value: the field's if there is a field, the model otherwise. A template binds `value.value`. */
	readonly value: ReadonlySignal<Signal<Field> | Signal<Model>>
}

/**
 * What the controls of a form share: the signal of the value (the field's, or the model), and the `id`, `name`,
 * `aria-invalid` and `aria-describedby` that come from the props or, when the props do not give them, from the
 * `useForm` field. `own` is read on every access, so write it as `() => ({ field, invalid, describedBy })`.
 *
 * @example
 * ```ts
 * const control = useFormControl(model, () => ({ field, invalid, describedBy }), rest)
 * // <input model="control.value.value" bind:id="control.id.value" bind:aria-invalid="control.ariaInvalid.value" />
 * ```
 */
export function useFormControl<Model, Field = Model>(model: Signal<Model>, own: () => FormControlOptions<Field>, rest: FormControlAttributes): FormControl<Model, Field> {
	const describedByField = useFieldDescription()
	const id = computed(() => text(rest.id) ?? own().field?.id)
	const invalid = computed(() => {
		const { error, field, invalid: marked } = own()
		return marked === true || Boolean(error) || field?.invalid.value === true
	})
	const messageId = computed(() => {
		const { field, messageId: id } = own()
		return id === undefined ? undefined : field ? `${field.id}-error` : id
	})
	// A control with a `describedBy` of its own already has its message somewhere: painting the field's would repeat it.
	const message = computed(() => {
		const { describedBy, error, field, messageOutside } = own()
		if (messageId.value === undefined) return undefined
		const outside = messageOutside === true || (describedBy ?? text(rest['aria-describedby'])) !== undefined
		return error || (outside ? undefined : field?.error.value) || undefined
	})
	return {
		ariaInvalid: computed(() => (invalid.value ? 'true' : undefined)),
		describedBy: computed(() => {
			const { alsoDescribedBy, describedBy, field } = own()
			const explicit = describedBy ?? text(rest['aria-describedby'])
			const ids = [explicit ?? field?.describedBy.value, explicit === undefined ? describedByField(id.value) : undefined, message.value ? messageId.value : undefined, alsoDescribedBy]
			return [...new Set(ids.flatMap((value) => value?.split(' ') ?? []).filter(Boolean))].join(' ') || undefined
		}),
		id,
		invalid,
		message,
		messageId,
		name: computed(() => text(rest.name) ?? own().field?.name),
		value: computed(() => own().field?.value ?? model),
	}
}

/** The number a text stands for, or `null` when it has none: empty, blank or not a number. */
function numberOfText(text: null | string | undefined): null | number {
	if (text === null || text === undefined || text.trim() === '') return null
	const number = Number(text)
	return Number.isFinite(number) ? number : null
}

/**
 * The `aria-label` and `aria-labelledby` of the `<input>` of a checkbox or a switch: those that the app gives win over
 * `derived`, what the component takes from its `label`. `aria-labelledby` outranks `aria-label` in the name of a control,
 * so the label of the component only names the input while the app gives no `aria-label` of its own.
 */
export function choiceNames(rest: FormControlAttributes, derived: { readonly label?: string | undefined; readonly labelledby?: string | undefined }): { readonly 'aria-label': string | undefined; readonly 'aria-labelledby': string | undefined } {
	const given = text(rest['aria-label'])
	return { 'aria-label': given ?? derived.label, 'aria-labelledby': text(rest['aria-labelledby']) ?? (given === undefined ? derived.labelledby : undefined) }
}

/**
 * A number field's view of a signal that holds its value, as a `number | null`: with `asText`, the signal holds the
 * text of the number and an empty text is `null` (a half-typed entry such as `-` is `null` too, and leaves the text
 * empty); without it, the signal already holds a number. `source` and `asText` are read on every access, so the view
 * follows a field that changes. It is the adapter of `<UINumberInput modelAs="string">`: a `useForm` field kept as text
 * can be bound to it without converting on each change.
 *
 * @example
 * ```ts
 * const value = numberAsText(() => control.value.value as Signal<string>, () => true)
 * value.value = 5 // the text is '5'
 * value.value = null // the text is ''
 * ```
 */
export function numberAsText(source: () => Signal<null | number> | Signal<string>, asText: () => boolean): Signal<null | number> {
	return {
		get value() {
			const signal = source()
			return asText() ? numberOfText(signal.value as string) : (signal.value as null | number)
		},
		set value(next) {
			const signal = source()
			if (asText()) (signal as Signal<string>).value = next === null ? '' : String(next)
			else (signal as Signal<null | number>).value = next
		},
	}
}

/** The controls that `<UIAutoField>` can mount, by the name of its `control` prop. */
export type AutoFieldControl = 'checkbox' | 'date' | 'input' | 'number' | 'select' | 'switch' | 'textarea'

/** The control for a value of a field: a number is a number input, a boolean a checkbox and anything else (a string, `null`) an input. */
export function autoFieldControl(value: unknown): AutoFieldControl {
	if (typeof value === 'number') return 'number'
	if (typeof value === 'boolean') return 'checkbox'
	return 'input'
}
