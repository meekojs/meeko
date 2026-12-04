import type { UIToggleGroupItem } from '../components/ToggleGroup/types'

import { listKeyTarget } from './popover'

/** Cuántos elige un grupo de conmutadores: uno como máximo (`single`) o cualquier número (`multiple`). */
export type ToggleGroupType = 'single' | 'multiple'

/** The model of a toggle group: the value that is on, or `undefined` (`single`); the values that are on (`multiple`). */
export type ToggleGroupModel<Value extends string = string, Type extends ToggleGroupType = ToggleGroupType> = Type extends 'multiple' ? readonly Value[] : Value | undefined

/** The values that a model holds, whatever its type: none, the one of a `single` group or the list of a `multiple` one. */
export function toggleGroupValues<Value extends string>(model: ToggleGroupModel<Value> | null | undefined): readonly Value[] {
	if (Array.isArray(model)) return model as readonly Value[]
	return model === undefined || model === null ? [] : [model as Value]
}

/**
 * The model after pressing `value`. In a `multiple` group it adds or removes it and keeps the order of the items; in a
 * `single` one it chooses it, or empties the group if it was the chosen one, unless `required` keeps one on.
 */
export function nextToggleGroupModel<Value extends string>(type: ToggleGroupType, items: readonly UIToggleGroupItem<Value>[], model: ToggleGroupModel<Value> | null | undefined, value: Value, required: boolean): ToggleGroupModel<Value> {
	const current = toggleGroupValues(model)
	const on = current.includes(value)
	if (type === 'single') return on && !required ? undefined : value
	const next = on ? current.filter((entry) => entry !== value) : [...current, value]
	const order = (entry: Value): number => {
		const index = items.findIndex((item) => item.value === entry)
		return index < 0 ? items.length : index
	}
	return [...next].sort((a, b) => order(a) - order(b))
}

/**
 * The item that a key moves the focus to, as the toolbar pattern of the APG does: with the arrows of the orientation
 * (the other two do nothing), `Home` and `End`; the arrows wrap and skip disabled items, and in a right-to-left
 * document the horizontal ones go the other way. `undefined` for any other key.
 */
export function toggleGroupKeyTarget(key: string, current: number, disabled: readonly boolean[], orientation: 'horizontal' | 'vertical' = 'horizontal', rtl = false): number | undefined {
	const forward = orientation === 'vertical' ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight'
	const back = orientation === 'vertical' ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft'
	const mapped = key === forward ? 'ArrowDown' : key === back ? 'ArrowUp' : key === 'Home' || key === 'End' ? key : undefined
	return mapped === undefined ? undefined : listKeyTarget(mapped, current, disabled.length, (index) => disabled[index] === true)
}

/**
 * The item that Tab reaches (the others are skipped, `tabindex="-1"`): the one that had the focus last, otherwise the
 * first that is on, otherwise the first that can be pressed. `-1` if none can.
 */
export function toggleGroupStop(disabled: readonly boolean[], pressed: readonly boolean[], focused: number | undefined): number {
	if (focused !== undefined && disabled[focused] === false) return focused
	const on = pressed.findIndex((entry, index) => entry && !disabled[index])
	return on >= 0 ? on : disabled.findIndex((entry) => !entry)
}
