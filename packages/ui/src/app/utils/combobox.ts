import type { Signal } from '@meekojs/meeko'

/**
 * `<UICombobox>`: what `Combobox.meeko` needs besides its template. The pure helpers (search with
 * accents removed, selection with `max`) are tested on their own; `createCombobox` keeps the state that
 * the template renders, the same in SSR and hydration, and attaches the keyboard and the pointer in the
 * browser. `<UISelect>` is the same list with one value and no search: `createSelect` (./select.ts) wraps it.
 */
import { computed, effect, onCleanup, signal, untrack } from '@meekojs/meeko'

import type { ComboboxOptionState, ComboboxSettings } from '../components/Combobox/types'
import type { SelectEntry, SelectGroup, SelectStatus } from '../components/Select/types'
import type { FieldDescription } from './field-context'

import { centerInScroller, scrollingAncestor } from './navigation'
import { createTypeahead, isComposingKey, listKeyTarget, normalizeText, typeaheadIndex, typeaheadKey } from './popover'
import { groupOptions, sameOption, selectLabel, selectValue } from './select-options'

/** The default search: the label contains the query, without accents or case. */
export function defaultComboboxFilter<T>(options: readonly T[], query: string, label: (option: T) => string): T[] {
	const wanted = normalizeText(query.trim())
	return wanted ? options.filter((option) => normalizeText(label(option)).includes(wanted)) : [...options]
}

/**
 * The selection after choosing `option`: the option itself in a single select; in a multiple one,
 * the list without it if it was chosen, or with it at the end unless `max` is reached. `undefined`
 * when nothing changes.
 */
export function toggleSelection<T>(selected: readonly T[], option: T, options: { multiple: boolean; max?: number | undefined; by?: ComboboxSettings<T>['by'] }): T[] | undefined {
	const chosen = selected.some((value) => sameOption(value, option, options.by))
	if (!options.multiple) return chosen && selected.length === 1 ? undefined : [option]
	if (chosen) return selected.filter((value) => !sameOption(value, option, options.by))
	if (options.max !== undefined && selected.length >= options.max) return undefined
	return [...selected, option]
}

/** Whether a value is a promise or another thenable. */
function thenable<T>(value: unknown): value is PromiseLike<T> {
	return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof (value as { then?: unknown }).then === 'function'
}

/** What `creatable` needs from the component: the event that carries the new text and the sentence of its entry. */
export interface ComboboxCreation {
	/** Called with the text of the entry «Create “text”» that the user chose. */
	readonly create: (text: string) => void
	/** The label of that entry for a text. */
	readonly label: (text: string) => string
}

/** What the template of `<UICombobox>` reads and the component runs. */
export function createCombobox<T>(props: ComboboxSettings<T>, model: Signal<unknown>, id: string, emit: (value: unknown) => void, creation?: ComboboxCreation, describedByField?: FieldDescription) {
	const listboxId = `${id}-listbox`
	const triggerId = computed(() => props.id ?? props.field?.id ?? `${id}-trigger`)
	const multiple = computed(() => props.multiple === true)
	/** The signal that holds the value: the form field's, or the model. */
	const target = (): { value: unknown } => props.field?.value ?? model
	const open = signal(false)
	/**
	 * Whether the options are in the DOM: from the first opening on. A closed list holds none, in SSR
	 * either: a page with long lists would send and hydrate every option of every closed one. They stay
	 * after closing, so the next opening does not rebuild them and the closing animation keeps its content.
	 */
	const rendered = signal(false)
	const active = signal(-1)
	const query = signal('')
	const typing = signal(false)
	const results = signal<readonly T[] | null>(null)
	const loading = signal(false)
	/** A required select that the form found empty, until it gets a value. */
	const failed = signal(false)

	const label = (option: T): string => selectLabel(option, props.labelBy)
	const selected = computed((): readonly T[] => {
		const value = target().value
		if (Array.isArray(value)) return value as T[]
		if (value === null || value === undefined) return []
		// `""`, the usual initial value of a form field, is no choice unless an option is `""`.
		if (value === '' && !props.options.some((option) => sameOption(option, '' as T, props.by))) return []
		return [value as T]
	})
	const shown = computed(() => results.value ?? props.options)
	/**
	 * With `creatable`, the text being searched when no option of the list has that very label (without accents or
	 * case): the list ends with an entry that creates it. Not while an asynchronous search is still loading.
	 */
	const creatable = computed((): string | undefined => {
		if (props.creatable !== true || props.searchable !== true || !creation || !typing.value || loading.value) return undefined
		const text = query.value.trim()
		if (!text) return undefined
		const wanted = normalizeText(text)
		const same = (option: T): boolean => normalizeText(label(option)) === wanted
		return shown.value.some(same) || props.options.some(same) ? undefined : text
	})
	const found = computed(() => groupOptions(shown.value, props, listboxId))
	const groups = computed((): SelectGroup<T>[] => {
		const text = creatable.value
		if (text === undefined || !creation) return found.value
		const index = found.value.reduce((count, group) => count + group.entries.length, 0)
		// The option is the text itself: the entry is told apart by `create`, and no option snippet draws it.
		const entry: SelectEntry<T> = { option: text as T, index, key: 'create', id: `${listboxId}-create`, label: creation.label(text), disabled: false, create: true }
		return [...found.value, { key: 'create', name: undefined, id: undefined, entries: [entry] }]
	})
	const entries = computed(() => groups.value.flatMap((group) => group.entries))
	const atMax = computed(() => multiple.value && props.max !== undefined && selected.value.length >= props.max)
	const isSelected = (entry: SelectEntry<T>): boolean => entry.create !== true && selected.value.some((value) => sameOption(value, entry.option, props.by))
	const isBlocked = (entry: SelectEntry<T>): boolean => entry.disabled || (atMax.value && entry.create !== true && !isSelected(entry))
	const stateOf = (entry: SelectEntry<T>): ComboboxOptionState => ({ selected: isSelected(entry), active: active.value === entry.index, disabled: isBlocked(entry) })
	const selectedEntries = computed(() => selected.value.map((option, index) => ({ option, key: `${index}:${selectValue(option, props)}`, label: label(option) })))
	const valueText = computed(() => selected.value.map(label).join(', '))
	const inputText = computed(() => (typing.value ? query.value : multiple.value ? '' : valueText.value))
	const activeId = computed(() => (open.value && active.value >= 0 ? entries.value[active.value]?.id : undefined))
	const hiddenValues = computed(() => (props.name === undefined && props.field === undefined ? [] : multiple.value ? selected.value.map((option) => selectValue(option, props)) : [selected.value[0] === undefined ? '' : selectValue(selected.value[0], props)]))
	const name = computed(() => props.name ?? props.field?.name)
	/** The clear button shows only while there is something to clear. */
	const showClear = computed(() => props.clearable === true && props.disabled !== true && selected.value.length > 0)
	const invalid = computed(() => (props.invalid === true || props.field?.invalid.value === true || (failed.value && selected.value.length === 0) ? 'true' : undefined))
	/**
	 * What a screen reader hears about a list that is searched: loading, nothing found or how many options are left.
	 * A list of fixed options says nothing, and neither does a closed one.
	 */
	const status = computed((): SelectStatus => {
		if (!open.value || (props.searchable !== true && props.filter === undefined)) return { state: 'off' }
		if (loading.value) return { state: 'loading' }
		const count = found.value.reduce((total, group) => total + group.entries.length, 0)
		return count ? { state: 'results', count } : { state: 'empty' }
	})
	// The ids the application gives, or else those of the field and of the <UIField> around the control (when it is the control of that field).
	const describedBy = computed(() => (props.describedBy !== undefined ? props.describedBy : [...new Set([props.field?.describedBy.value, describedByField?.(triggerId.value)].flatMap((ids) => ids?.split(' ') ?? []).filter(Boolean))].join(' ') || undefined))
	/** The id of the message that says why a required control found empty is invalid. */
	const requiredId = `${id}-required`
	/** Whether the application already shows an error for this control: a <UIField> names its own in `describedBy` (`<id>-error`), and the field of useForm carries its message. */
	const ownError = computed(() => Boolean(props.field?.error?.value) || (describedBy.value ?? '').split(' ').includes(`${triggerId.value}-error`))
	/** A required control that the form found empty says why, unless the application already does. */
	const requiredError = computed(() => failed.value && selected.value.length === 0 && !ownError.value)
	/** What describes the trigger: the application's ids, and the message of `required` while it shows. */
	const triggerDescription = computed(() => [describedBy.value, requiredError.value ? requiredId : undefined].filter(Boolean).join(' ') || undefined)

	// One object per element: the compiler writes each binding of a template several times over.
	const triggerAttributes = computed(() => ({ id: triggerId.value, 'aria-controls': listboxId, 'aria-expanded': open.value ? ('true' as const) : ('false' as const), 'aria-activedescendant': activeId.value, 'aria-label': props.label, 'aria-describedby': triggerDescription.value, 'aria-invalid': invalid.value, 'aria-required': props.required ? ('true' as const) : undefined, disabled: props.disabled }))
	const listOption = (entry: SelectEntry<T>) => {
		const chosen = isSelected(entry)
		const blocked = isBlocked(entry)
		return { id: entry.id, 'data-index': entry.index, 'aria-selected': chosen ? ('true' as const) : ('false' as const), 'aria-disabled': blocked ? ('true' as const) : undefined, 'data-active': active.value === entry.index ? '' : undefined, 'data-selected': chosen ? '' : undefined, 'data-disabled': blocked ? '' : undefined }
	}

	/** The first option that is not disabled, from `from` in a direction; `-1` if none. */
	const firstEnabled = (from = 0, direction: 1 | -1 = 1): number => {
		const list = entries.value
		for (let index = from; index >= 0 && index < list.length; index += direction) if (!list[index]!.disabled) return index
		return -1
	}
	const selectedIndex = (): number => entries.value.findIndex((entry) => isSelected(entry) && !entry.disabled)
	/** The active option of a list that has none yet: the chosen one, or the first. */
	const initialIndex = (): number => {
		const chosen = selectedIndex()
		return chosen >= 0 ? chosen : firstEnabled()
	}

	// The list closes: no active option, no search. It opens: the chosen option, or the first.
	effect(() => {
		const isOpen = open.value
		untrack(() => {
			if (isOpen && !rendered.value) rendered.value = true
			if (!isOpen) {
				if (active.value !== -1) active.value = -1
				if (typing.value) typing.value = false
				if (query.value) query.value = ''
			} else if (active.value < 0) active.value = initialIndex()
		})
	})
	// A search moves the active option to the first result; options that arrive with the list open get theirs.
	effect(() => {
		const list = entries.value
		untrack(() => {
			if (!open.value) return
			if (typing.value || active.value >= list.length) active.value = firstEnabled()
			else if (active.value < 0) active.value = initialIndex()
		})
	})
	// The search: nothing with an empty query, the default filter, or the component's own, perhaps async.
	let controller: AbortController | undefined
	effect(() => {
		const wanted = typing.value ? query.value.trim() : ''
		const options = props.options
		const filter = props.filter
		untrack(() => {
			controller?.abort()
			controller = undefined
			if (!wanted) {
				results.value = null
				loading.value = false
				return
			}
			if (!filter) {
				results.value = defaultComboboxFilter(options, wanted, label)
				return
			}
			const current = new AbortController()
			controller = current
			const found = filter(wanted, { options, signal: current.signal })
			if (!thenable<readonly T[]>(found)) {
				results.value = found
				loading.value = false
				return
			}
			loading.value = true
			Promise.resolve(found).then(
				(list) => {
					if (current.signal.aborted) return
					results.value = list
					loading.value = false
				},
				(error: unknown) => {
					if (current.signal.aborted) return
					loading.value = false
					results.value = []
					queueMicrotask(() => {
						throw error
					})
				},
			)
		})
	})
	onCleanup(() => controller?.abort())

	const openList = (where: 'selected' | 'first' | 'last' = 'selected'): void => {
		if (props.disabled) return
		if (where !== 'selected') active.value = where === 'first' ? firstEnabled() : firstEnabled(entries.value.length - 1, -1)
		open.value = true
	}
	const close = (): void => {
		open.value = false
	}
	/** A new value: on the form field or the model, without the error of `required`, and in the `change` event. */
	const write = (value: unknown): void => {
		target().value = value
		failed.value = false
		emit(value)
	}
	const choose = (index: number): void => {
		const entry = entries.value[index]
		if (!entry || isBlocked(entry)) return
		if (entry.create) {
			// The application adds the option and writes the model: the text is not a value yet.
			creation?.create(entry.option as string)
			typing.value = false
			query.value = ''
			if (multiple.value) active.value = firstEnabled()
			else close()
			return
		}
		const next = toggleSelection(selected.value, entry.option, { multiple: multiple.value, max: props.max, by: props.by })
		if (next) write(multiple.value ? next : (next[0] ?? null))
		if (multiple.value) {
			if (typing.value) {
				typing.value = false
				query.value = ''
			}
			active.value = entries.value.findIndex((candidate) => candidate.key === entry.key)
		} else close()
	}

	/** Drops the selection (`null`, or `[]` in a multiple select), closes the list and gives the focus back to the trigger. */
	let rootElement: HTMLElement | null = null
	const clear = (): void => {
		if (!showClear.value) return
		write(multiple.value ? [] : null)
		if (typing.value) typing.value = false
		close()
		rootElement?.querySelector<HTMLElement>('[data-meeko-select-trigger]')?.focus()
	}

	const typeahead = createTypeahead()
	/** Enter or Space handled by the key: the click that the button would also fire is not a toggle. */
	let keyClick = false
	const keydown = (event: KeyboardEvent): void => {
		if (props.disabled || isComposingKey(event)) return
		const key = event.key
		const searchable = props.searchable === true
		if (!open.value) {
			if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || (key === ' ' && !searchable)) {
				event.preventDefault()
				keyClick = key === 'Enter' || key === ' '
				openList(key === 'ArrowUp' && selected.value.length === 0 ? 'last' : 'selected')
			} else if (!searchable && (key === 'Home' || key === 'End')) {
				event.preventDefault()
				openList(key === 'Home' ? 'first' : 'last')
			} else if (!searchable && typeaheadKey(event)) {
				const index = typeaheadIndex(
					entries.value.map((entry) => entry.label),
					typeahead.push(key),
					selectedIndex(),
					(candidate) => entries.value[candidate]!.disabled,
				)
				openList()
				if (index >= 0) active.value = index
			}
			return
		}
		if (key === 'Escape') {
			event.preventDefault()
			close()
			return
		}
		if (key === 'Tab') {
			// A select that only selects commits the active option when the focus leaves, as a native one does (APG); the key
			// is left alone, so the focus moves on. A search keeps what was typed and a multiple choice is made option by option.
			if (!searchable && !multiple.value && active.value >= 0) choose(active.value)
			close()
			return
		}
		if (key === 'Enter' || (key === ' ' && !searchable)) {
			event.preventDefault()
			keyClick = true
			if (active.value >= 0) choose(active.value)
			return
		}
		if (key === 'ArrowUp' && event.altKey) {
			event.preventDefault()
			if (active.value >= 0 && !multiple.value) choose(active.value)
			else close()
			return
		}
		if (searchable && (key === 'Home' || key === 'End')) return
		const target = listKeyTarget(key, active.value, entries.value.length, (index) => entries.value[index]!.disabled, false)
		if (target !== undefined) {
			event.preventDefault()
			if (target >= 0) active.value = target
			return
		}
		if (!searchable && typeaheadKey(event)) {
			const index = typeaheadIndex(
				entries.value.map((entry) => entry.label),
				typeahead.push(key),
				active.value,
				(candidate) => entries.value[candidate]!.disabled,
			)
			if (index >= 0) active.value = index
		}
	}
	const keyup = (event: KeyboardEvent): void => {
		// A button fires its click on the keyup of Space: the keydown already handled it.
		if (event.key === ' ' && keyClick) event.preventDefault()
		if (event.key === ' ' || event.key === 'Enter')
			queueMicrotask(() => {
				keyClick = false
			})
	}
	const triggerClick = (): void => {
		if (keyClick) {
			keyClick = false
			return
		}
		if (open.value) close()
		else openList()
	}
	/** The arrow of a searchable combobox, for the pointer only: it opens or closes the list, and the input keeps (or takes) the focus. */
	const arrowClick = (): void => {
		if (props.disabled) return
		if (open.value) close()
		else {
			rootElement?.querySelector<HTMLElement>('[data-meeko-select-trigger]')?.focus()
			openList()
		}
	}
	const inputClick = (): void => {
		if (!open.value) openList()
	}
	const input = (event: Event): void => {
		query.value = (event.currentTarget as HTMLInputElement).value
		typing.value = true
		openList()
	}
	const optionOf = (event: Event): number | undefined => {
		const option = (event.target as Element | null)?.closest?.('[role=option]')
		const index = option?.getAttribute('data-index')
		return index === null || index === undefined ? undefined : Number(index)
	}
	/** A press on the list keeps the focus on the trigger or the input, as `aria-activedescendant` needs. */
	const keepFocus = (event: Event): void => event.preventDefault()
	/** The click is cancelled: inside a `<label>` the browser would forward it to the first control, and the list would open again. */
	const optionClick = (event: Event): void => {
		event.preventDefault?.()
		const index = optionOf(event)
		if (index !== undefined) choose(index)
	}
	const optionHover = (event: Event): void => {
		const index = optionOf(event)
		if (index !== undefined && index !== active.value && !entries.value[index]?.disabled) active.value = index
	}
	/** The required input found no value: the trigger shows the error and takes the focus. */
	const reportInvalid = (event: Event): void => {
		event.preventDefault()
		failed.value = true
		const root = (event.currentTarget as Element).closest('[data-meeko-select]')
		root?.querySelector<HTMLElement>('[data-meeko-select-trigger]')?.focus()
	}

	/** In the browser: dismissal outside the component, the active option in view and the reset of the form that holds it. */
	const mount = (root: HTMLElement | null): (() => void) => {
		if (!root) return () => {}
		rootElement = root
		const document = root.ownerDocument
		// What was typed before hydration is a search, as it would be now; without the focus it ended,
		// and an ended search leaves the text of the selection.
		const field = root.querySelector<HTMLInputElement>('input[role=combobox]')
		if (field && field.value !== untrack(() => inputText.value)) {
			if (document.activeElement === field) {
				query.value = field.value
				typing.value = true
				openList()
			} else field.value = untrack(() => inputText.value)
		}
		// Nodes of this document; `instanceof Node` would need the global of its window.
		const node = (target: EventTarget | null): Node | undefined => (target !== null && typeof (target as Node).nodeType === 'number' ? (target as Node) : undefined)
		const outside = (event: Event): void => {
			const target = node(event.target)
			if (open.value && target && !root.contains(target)) close()
		}
		const focusout = (event: Event): void => {
			const next = node((event as FocusEvent).relatedTarget)
			if (open.value && next && !root.contains(next)) close()
		}
		// A reset goes back to the value the control was mounted with, as in a native control, and tells the model.
		const initial = untrack(() => target().value)
		const form = root.closest('form')
		const reset = (event: Event): void => {
			if (event.defaultPrevented) return
			close()
			failed.value = false
			if (
				!Object.is(
					untrack(() => target().value),
					initial,
				)
			)
				write(initial)
		}
		document.addEventListener('pointerdown', outside, true)
		root.addEventListener('focusout', focusout)
		form?.addEventListener('reset', reset)
		const reveal = (current: string): boolean => {
			const option = document.getElementById(current)
			if (option && typeof option.scrollIntoView === 'function') option.scrollIntoView({ block: 'nearest' })
			return option !== null
		}
		/** The first active option of an open list goes to its middle, with its neighbours in view; only the list scrolls. */
		const center = (): void => {
			const option = activeId.value === undefined ? null : document.getElementById(activeId.value)
			const scroller = option && scrollingAncestor(option)
			// A list that fits has no scroll: an ancestor outside of it, such as a modal, stays where it is.
			if (option && scroller && root.contains(scroller)) centerInScroller(scroller, option, 'block')
		}
		let frame = 0
		let centered = false
		const stop = effect(() => {
			const current = activeId.value
			if (current === undefined) {
				centered = false
				return
			}
			if (!centered) {
				centered = true
				// In a frame, once the list is shown and has its options.
				frame = requestAnimationFrame(center)
				return
			}
			// The results of a search are not in the DOM yet: they arrive with the same update.
			if (!reveal(current)) queueMicrotask(() => reveal(current))
		})
		return () => {
			stop()
			cancelAnimationFrame(frame)
			document.removeEventListener('pointerdown', outside, true)
			root.removeEventListener('focusout', focusout)
			form?.removeEventListener('reset', reset)
			typeahead.clear()
			rootElement = null
		}
	}

	return {
		listboxId,
		triggerId,
		multiple,
		triggerAttributes,
		listOption,
		open,
		rendered,
		active,
		loading,
		status,
		groups,
		entries,
		selected,
		selectedEntries,
		valueText,
		inputText,
		activeId,
		hiddenValues,
		name,
		showClear,
		invalid,
		describedBy,
		requiredId,
		requiredError,
		isSelected,
		isBlocked,
		stateOf,
		keydown,
		keyup,
		triggerClick,
		arrowClick,
		inputClick,
		input,
		keepFocus,
		optionClick,
		optionHover,
		reportInvalid,
		clear,
		mount,
		openList,
		close,
		choose,
		write,
	}
}
