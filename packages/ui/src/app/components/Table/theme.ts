// The look of <UITable>. Each property is set by one part only: the padding of the cells by `density`, the grid
// by `layout`. A <UICard> also reaches the cells of a table in its body (../Card/theme.ts), with selectors more specific
// than these.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { inProse } from '../../theme/base/prose'
import { defineTheme } from '../../utils/theme'

/** The line under a row; the last row of the body, and the foot, have none. */
const rowLine = '[border-bottom:var(--ui-border-width)_solid_var(--ui-border)]'

/** The ring of the focus of the button of a row, drawn inside it: the row is its whole box and the container of the table clips what goes out. */
const rowFocus = 'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-solid focus-visible:outline-ui-focus focus-visible:-outline-offset-(--ui-focus-ring-width) focus-visible:inset-ring-(length:--ui-focus-halo-spread-inset) focus-visible:inset-ring-ui-focus/25'

/** What a cell holds that can be pressed or typed in: it goes over the stretched button of its row, so a press on it is not a press on the row. */
const aboveRowButton = '[&_:is(a,button,input,select,textarea,label,summary,[tabindex]):not([data-row-button])]:relative [&_:is(a,button,input,select,textarea,label,summary,[tabindex]):not([data-row-button])]:z-10'

/** The padding of a cell by density; `--ui-table-cell-padding-x` and `-y` replace it, on `:root` or on a container. Written whole: Tailwind finds a class by its text. */
const cellCompact = 'px-[var(--ui-table-cell-padding-x,var(--ui-space-2))] py-[var(--ui-table-cell-padding-y,var(--ui-space-1))]'
const cellNormal = 'px-[var(--ui-table-cell-padding-x,var(--ui-space-3))] py-[var(--ui-table-cell-padding-y,var(--ui-space-2))]'
const cellComfortable = 'px-[var(--ui-table-cell-padding-x,var(--ui-space-3))] py-[var(--ui-table-cell-padding-y,var(--ui-space-4))]'

/**
 * Receta de `UITable`: `layout`, `density`, `hideCaption`, `numeric`, `nowrap`, `edge`, `rowHeader` y `clickable`, con los slots `base`
 * (el contenedor que desplaza), `table`, `caption`, `section`, `row`, `bodyRow`, `rowButton` (el botón de una fila que se
 * pulsa, sólo con `clickable`), `headerCell`, `cell`, `empty` y `footerCell`. Sin ellas es una tabla nativa de densidad `normal`.
 *
 * @example
 * ```ts
 * import { tableTheme } from '@meekojs/ui/theme'
 *
 * const { table, cell } = tableTheme({ density: 'compact' })
 * ```
 */
export const tableTheme = defineTheme({
	slots: {
		// `min-w-0`: the scroll box never lends the table's width to a grid track, which would stretch the page.
		// `relative`: what a cell hides for a screen reader stays inside this box, and never widens the page.
		base: ['relative max-w-full min-w-0 overflow-x-auto overscroll-x-contain', focusRing, inProse],
		table: [
			'ui-surface-neutral w-full border-separate border-spacing-0 bg-ui-surface text-left font-sans text-[length:var(--ui-table-font-size,var(--ui-font-size-md))] text-ui-foreground tabular-nums',
			// A table scrolls before a word breaks, also inside a card, whose text may break anywhere.
			'[overflow-wrap:normal]',
			// A row is scanned: a link the app writes in a cell marks itself when the pointer reaches it.
			'[&_a:not(.meeko-ui-component)]:no-underline [&_a:not(.meeko-ui-component)]:decoration-current [&_a:not(.meeko-ui-component):hover]:underline',
			// A type breaks at its spaces, and a name is never cut: `anywhere` would let the column shrink to a few
			// letters (`docs/en/do|ctor.md`). `break-word` only cuts what does not fit even in a whole line, and it
			// does not count for the width of the column, so a grid column stays inside the table.
			'[&_code]:font-mono [&_code]:text-(length:--ui-prose-code-size) [&_code]:[overflow-wrap:break-word]',
		],
		caption: 'text-ui-muted [text-align:inherit]',
		section: '',
		row: '',
		// A selected row (`aria-selected`, from `rowSelected`) takes the soft accent, the one of a chosen item.
		bodyRow: 'hover:bg-ui-hover aria-selected:bg-ui-accent-soft aria-selected:hover:bg-ui-accent-soft',
		// The one control of a pressable row (`rowClick`): an empty button in a cell that covers the row, so the row is one target. Out of the flow, it adds no line to its cell.
		rowButton: ['absolute inset-0 m-0 size-full cursor-pointer border-0 bg-transparent p-0', rowFocus],
		headerCell: ['align-middle font-medium whitespace-nowrap text-ui-muted [background-color:var(--ui-table-header-background,transparent)] [color:var(--ui-table-header-color,var(--ui-foreground-muted))]', rowLine],
		cell: ['align-middle [tr:last-child>&]:[border-bottom:0]', rowLine],
		// The one cell that says the table has no rows.
		empty: '',
		footerCell: 'align-middle [background-color:var(--ui-table-footer-background,transparent)] [border-top:var(--ui-border-width)_solid_var(--ui-border)]',
	},
	variants: {
		layout: {
			native: '',
			// Rows of a subgrid, where the browser has it: the columns line up across the whole table.
			grid: {
				table: 'supports-[grid-template-columns:subgrid]:grid supports-[grid-template-columns:subgrid]:grid-cols-(--table-columns)',
				caption: 'supports-[grid-template-columns:subgrid]:col-span-full',
				section: 'supports-[grid-template-columns:subgrid]:col-span-full supports-[grid-template-columns:subgrid]:grid supports-[grid-template-columns:subgrid]:grid-cols-subgrid',
				row: 'supports-[grid-template-columns:subgrid]:col-span-full supports-[grid-template-columns:subgrid]:grid supports-[grid-template-columns:subgrid]:grid-cols-subgrid',
				bodyRow: 'supports-[grid-template-columns:subgrid]:col-span-full supports-[grid-template-columns:subgrid]:grid supports-[grid-template-columns:subgrid]:grid-cols-subgrid',
				headerCell: 'supports-[grid-template-columns:subgrid]:flex supports-[grid-template-columns:subgrid]:min-w-0 supports-[grid-template-columns:subgrid]:items-center',
				cell: 'supports-[grid-template-columns:subgrid]:flex supports-[grid-template-columns:subgrid]:min-w-0 supports-[grid-template-columns:subgrid]:items-center',
				footerCell: 'supports-[grid-template-columns:subgrid]:flex supports-[grid-template-columns:subgrid]:min-w-0 supports-[grid-template-columns:subgrid]:items-center',
				empty: 'supports-[grid-template-columns:subgrid]:col-span-full',
			},
		},
		density: {
			compact: { headerCell: cellCompact, cell: cellCompact, footerCell: cellCompact },
			normal: { headerCell: cellNormal, cell: cellNormal, footerCell: cellNormal },
			comfortable: { headerCell: cellComfortable, cell: cellComfortable, footerCell: cellComfortable },
		},
		/** The caption names the table without being seen, when a heading already says it. */
		hideCaption: {
			true: { caption: 'absolute size-(--ui-border-width) overflow-hidden p-0 whitespace-nowrap [clip-path:inset(50%)]' },
			false: { caption: 'px-3 py-2' },
		},
		/** A column of numbers ends at the right edge, also its total in the foot. */
		numeric: {
			true: { headerCell: 'justify-end text-end', cell: 'justify-end text-end', footerCell: 'justify-end text-end' },
			false: { headerCell: '[text-align:inherit]', cell: '[text-align:inherit]', footerCell: '[text-align:inherit]' },
		},
		/** A cell that never breaks its text: a number, a code or a date. The header never breaks anyway. */
		nowrap: {
			true: { cell: 'whitespace-nowrap', footerCell: 'whitespace-nowrap' },
			false: '',
		},
		/** An extra cell at an edge of the row (`rowStart`, `rowEnd`): as narrow as its content, a checkbox or a menu. */
		edge: {
			true: { headerCell: 'w-px', cell: 'w-px', footerCell: 'w-px' },
			false: '',
		},
		/** A row that is pressed (`rowClick`): it is the box the button stretches over, and what its cells hold goes over the button. */
		clickable: {
			true: { bodyRow: ['relative cursor-pointer', aboveRowButton] },
			false: '',
		},
		/** A header of a row, in the body: it keeps the color of the text. */
		rowHeader: {
			true: { cell: 'font-medium text-ui-foreground' },
			false: '',
		},
	},
	defaultVariants: {
		layout: 'native',
		density: 'normal',
		hideCaption: false,
		numeric: false,
		nowrap: false,
		edge: false,
		rowHeader: false,
		clickable: false,
	},
})

/** Variantes de la receta de `UITable`, derivadas de `tableTheme`. */
export type TableThemeProps = ThemeVariants<typeof tableTheme>
