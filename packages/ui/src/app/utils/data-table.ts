// The data side of <UIDataTable>, apart from the component so that it can be tested without rendering: what a cell
// shows as text, how rows are compared, filtered and cut into pages, and how a selection of ids changes.

/** The direction of a sort. */
export type DataTableDirection = 'asc' | 'desc'

/** What the sort of a table needs of a column: where its value comes from. */
export interface DataTableValueColumn<Row> {
	readonly key: string
	readonly accessor?: ((row: Row) => unknown) | undefined
	readonly format?: ((value: never, row: Row) => unknown) | undefined
}

/** The value of a column in a row: the one of its `accessor`, or the property of its key. */
export function dataTableValue<Row>(row: Row, column: DataTableValueColumn<Row>): unknown {
	return column.accessor ? column.accessor(row) : (row as Record<string, unknown>)[column.key]
}

/** The text a cell shows, without a snippet: the `format` of its column, or the value; `null` and `undefined` are empty. */
export function dataTableText<Row>(row: Row, column: DataTableValueColumn<Row>): string {
	const value = (row as Record<string, unknown>)[column.key]
	const shown = column.format ? (column.format as (value: unknown, row: Row) => unknown)(value, row) : dataTableValue(row, column)
	return shown == null ? '' : String(shown)
}

/** A text in the form that a filter compares: lower case and without accents, so «cafe» finds «Café». */
export function normalizeText(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

/** The rows whose visible columns contain every word of `query`, in any order; an empty `query` keeps them all. */
export function filterRows<Row>(rows: readonly Row[], columns: readonly DataTableValueColumn<Row>[], query: string): readonly Row[] {
	const words = normalizeText(query).split(/\s+/).filter(Boolean)
	if (words.length === 0) return rows
	return rows.filter((row) => {
		const text = normalizeText(columns.map((column) => dataTableText(row, column)).join('\n'))
		return words.every((word) => text.includes(word))
	})
}

/** A value of a sort, reduced to what can be compared: a number, a text, or `undefined` for a gap. */
function comparable(value: unknown): number | string | undefined {
	if (value == null || value === '') return undefined
	if (typeof value === 'number') return Number.isNaN(value) ? undefined : value
	if (typeof value === 'bigint') return Number(value)
	if (typeof value === 'boolean') return value ? 1 : 0
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.getTime()
	return String(value)
}

/**
 * Compares two values for a sort: numbers (and dates, and booleans) by magnitude, texts by the rules of the locale with
 * the digits taken as numbers («2» before «10»). A gap (`null`, `undefined`, an empty text) goes after everything, in
 * either direction, which `direction` leaves to the caller.
 */
export function compareValues(a: unknown, b: unknown, collator: Intl.Collator): number {
	return compareKeys(comparable(a), comparable(b), collator)
}

/** {@link compareValues} over values that {@link comparable} already reduced. */
function compareKeys(left: number | string | undefined, right: number | string | undefined, collator: Intl.Collator): number {
	if (left === undefined || right === undefined) return left === right ? 0 : left === undefined ? 1 : -1
	if (typeof left === 'number' && typeof right === 'number') return left - right
	return collator.compare(String(left), String(right))
}

/** The collators already built, by locale: a sort of the same locale does not build another. */
const collators = new Map<string, Intl.Collator>()

function collatorOf(locale: string | undefined): Intl.Collator {
	const key = locale ?? ''
	let collator = collators.get(key)
	if (!collator) collators.set(key, (collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })))
	return collator
}

/** The rows ordered by the column of `key` in `direction`; stable, so equal rows keep their order, and gaps always go last. */
export function sortRows<Row>(rows: readonly Row[], column: DataTableValueColumn<Row> | undefined, direction: DataTableDirection, locale?: string): readonly Row[] {
	if (!column) return rows
	const collator = collatorOf(locale)
	const sign = direction === 'desc' ? -1 : 1
	// The comparable key of each row is computed once, not at each comparison; a gap has no key.
	return rows
		.map((row, index) => ({ row, index, key: comparable(dataTableValue(row, column)) }))
		.sort((a, b) => {
			const gap = (a.key === undefined ? 1 : 0) - (b.key === undefined ? 1 : 0)
			return gap || compareKeys(a.key, b.key, collator) * sign || a.index - b.index
		})
		.map((entry) => entry.row)
}

/** The next sort when a column header is activated: ascending, then descending, then none. */
export function nextSort(current: { readonly key: string; readonly direction: DataTableDirection } | null | undefined, key: string): { readonly key: string; readonly direction: DataTableDirection } | null {
	if (!current || current.key !== key) return { key, direction: 'asc' }
	return current.direction === 'asc' ? { key, direction: 'desc' } : null
}

/** The rows of the page `page` (from 1) of `size` rows; `size` of 0 or less is a single page with all of them. */
export function pageRows<Row>(rows: readonly Row[], page: number, size: number): readonly Row[] {
	if (!(size > 0)) return rows
	return rows.slice((page - 1) * size, page * size)
}

/** The `aria-sort` of a column: `undefined` if it is not sortable, `none` while no sort is on it. */
export function ariaSortOf(sortable: boolean, sort: { readonly key: string; readonly direction: DataTableDirection } | null | undefined, key: string): 'ascending' | 'descending' | 'none' | undefined {
	if (!sortable) return undefined
	if (!sort || sort.key !== key) return 'none'
	return sort.direction === 'asc' ? 'ascending' : 'descending'
}

/** The ids with `keys` added or removed, keeping the order they had and without repeating any. */
export function toggleKeys<Key>(selected: readonly Key[], keys: readonly Key[], checked: boolean): readonly Key[] {
	if (!checked) {
		const removed = new Set(keys)
		return selected.filter((key) => !removed.has(key))
	}
	const present = new Set(selected)
	return [...selected, ...keys.filter((key) => !present.has(key))]
}

/** The most rows that a sort moves with a transition: every row is a named element of the View Transition, and a long page would cost more frames than the movement says. */
export const SORT_TRANSITION_MAX_ROWS = 50

/**
 * Whether sorting moves the rows with a View Transition: only with the rows in the browser (with `manual` the new
 * ones arrive later, and there is nothing to move to yet), with some rows to move, and up to `SORT_TRANSITION_MAX_ROWS` painted.
 */
export function animatesSort(rows: number, manual: boolean): boolean {
	return !manual && rows > 1 && rows <= SORT_TRANSITION_MAX_ROWS
}
