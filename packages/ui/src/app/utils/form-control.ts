import type { ReadonlySignal, Signal } from '@meekojs/meeko'

import { computed } from '@meekojs/meeko'

import type { UIFormField } from '../types/forms'

/** What a form control reads from its own props, besides the attributes it forwards. Read on every access, so it follows them. */
export interface FormControlOptions<Field> {
	/** Ids that go after the ones the control receives: the description of a checkbox. */
	readonly alsoDescribedBy?: string | undefined
	/** `describedBy` of the control, which wins over the `aria-describedby` attribute and over the field. */
	readonly describedBy?: string | undefined
	/** `form.field('x')` of `useForm`: its signal replaces the model, and its id, name, invalid and describedBy fill in what the props do not give. */
	readonly field?: UIFormField<Field> | undefined
	/** `invalid` of the control: `true` marks it, whatever the field says. */
	readonly invalid?: boolean | undefined
}

/** The attributes of the control that a form field can fill in; the ones left over of the props (`rest`). Typed as the element does: any value, `null` and `undefined` mean none. */
export interface FormControlAttributes {
	readonly 'aria-describedby'?: unknown
	readonly id?: unknown
	readonly name?: unknown
}

/** The text of an attribute that is a string or a number, and `undefined` for anything else. */
const text = (value: unknown): string | undefined => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined)

/** What a template binds to the control. */
export interface FormControl<Model, Field> {
	/** The `aria-invalid` of the control: `'true'` or no attribute. */
	readonly ariaInvalid: ReadonlySignal<'true' | undefined>
	/** The `aria-describedby` of the control: its `describedBy`, then the attribute, then the field's, then `alsoDescribedBy`. */
	readonly describedBy: ReadonlySignal<string | undefined>
	/** The `id` of the control: the attribute, or the field's. */
	readonly id: ReadonlySignal<string | undefined>
	/** Whether the control is invalid, by its own prop or by its field. */
	readonly invalid: ReadonlySignal<boolean>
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
	const invalid = computed(() => {
		const { field, invalid: marked } = own()
		return marked === true || field?.invalid.value === true
	})
	return {
		ariaInvalid: computed(() => (invalid.value ? 'true' : undefined)),
		describedBy: computed(() => {
			const { alsoDescribedBy, describedBy, field } = own()
			return [describedBy ?? text(rest['aria-describedby']) ?? field?.describedBy.value, alsoDescribedBy].filter(Boolean).join(' ') || undefined
		}),
		id: computed(() => text(rest.id) ?? own().field?.id),
		invalid,
		name: computed(() => text(rest.name) ?? own().field?.name),
		value: computed(() => own().field?.value ?? model),
	}
}
