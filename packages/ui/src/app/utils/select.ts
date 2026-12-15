import type { Signal } from '@meekojs/meeko'

/**
 * `<UISelect>`: what `Select.meeko` needs besides its template. It is a combobox that only selects, so its
 * state, its keyboard and its list are the ones of `createCombobox` (./combobox.ts) without a search, with one
 * value or, with `multiple`, several. What is its own stays here: a trigger that the browser opens by itself until the script arrives
 * (`popovertarget`) and the focus back on the trigger after a choice.
 */
import { computed } from '@meekojs/meeko'

import type { ComboboxSettings } from '../components/Combobox/types'
import type { SelectEntry, SelectOptionState, SelectSettings } from '../components/Select/types'
import type { FieldDescription } from './field-context'

import { createCombobox } from './combobox'

/** What the template of `<UISelect>` reads and the component runs. */
export function createSelect<T>(props: SelectSettings<T>, model: Signal<unknown>, id: string, emit: (value: unknown) => void, describedByField?: FieldDescription) {
	// The search props belong to <UICombobox> and are a type error here; without the types they would still arrive.
	const settings = Object.create(props, { searchable: { value: false }, filter: { value: undefined } }) as ComboboxSettings<T>
	const list = createCombobox<T>(settings, model, id, emit, undefined, describedByField)
	const chosen = computed(() => list.selected.value.length > 0)
	/** What the `option` snippet receives: an option past `max` cannot be chosen either. */
	const stateOf = (entry: SelectEntry<T>): SelectOptionState => {
		const { selected, disabled } = list.stateOf(entry)
		return { selected, disabled }
	}

	let root: HTMLElement | null = null
	const focusTrigger = (): void => root?.querySelector<HTMLElement>('[data-meeko-select-trigger]')?.focus()
	/**
	 * `popovertarget` opens the list while there is no script, and tells the browser that a press on the
	 * trigger is not a press outside the list. Once the script is here it opens and closes, with its state.
	 */
	const triggerClick = (event: Event): void => {
		event.preventDefault()
		list.triggerClick()
	}
	/** A choice closes the list: the focus goes back to the trigger, also where a press does not focus a button. */
	const optionClick = (event: Event): void => {
		list.optionClick(event)
		if (!list.open.value) focusTrigger()
	}

	/** In the browser: what `createCombobox` attaches, which includes the reset of the form that holds the select. */
	const mount = (element: HTMLElement | null): (() => void) => {
		const release = list.mount(element)
		if (!element) return release
		root = element
		return () => {
			release()
			root = null
		}
	}

	return {
		listboxId: list.listboxId,
		triggerId: list.triggerId,
		triggerAttributes: list.triggerAttributes,
		listOption: list.listOption,
		open: list.open,
		rendered: list.rendered,
		active: list.active,
		groups: list.groups,
		entries: list.entries,
		multiple: list.multiple,
		chosen,
		selectedEntries: list.selectedEntries,
		label: list.valueText,
		hiddenValues: list.hiddenValues,
		name: list.name,
		showClear: list.showClear,
		isSelected: list.isSelected,
		stateOf,
		keydown: list.keydown,
		keyup: list.keyup,
		triggerClick,
		keepFocus: list.keepFocus,
		optionClick,
		optionHover: list.optionHover,
		reportInvalid: list.reportInvalid,
		requiredId: list.requiredId,
		requiredError: list.requiredError,
		clear: list.clear,
		mount,
		openList: list.openList,
		close: list.close,
		choose: list.choose,
	}
}
