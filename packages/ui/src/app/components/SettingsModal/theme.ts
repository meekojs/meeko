// The look of <UISettingsModal>: a <UIModal> of a fixed size, so that it does not jump from one section to the next, with
// the navigation beside the section. Its rows are those of <UISidebar>. Below the `compact` breakpoint the navigation is a
// row that scrolls sideways over the section. The first six slots go to the <UIModal>, over its own classes.
import { focusRingInset } from '../../theme/base/focus'
import { scrollFadeX } from '../../theme/base/scroll-fade'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISettingsModal`, con los slots `base`, `heading`, `title`, `description`, `close`, `body`, `nav`, `group`,
 * `groupTitle`, `list`, `item`, `link`, `icon`, `label`, `panel`, `panelHeading`, `panelTitle` y `panelDescription`.
 *
 * @example
 * ```ts
 * import { settingsModalTheme } from '@meekojs/ui/theme'
 *
 * const { nav, panel } = settingsModalTheme()
 * ```
 */
export const settingsModalTheme = defineTheme({
	slots: {
		base: ['w-[min(var(--ui-settings-modal-width),calc(100vw-var(--ui-space-8)-2*var(--modal-inset-x)))]', 'h-[min(var(--ui-settings-modal-height),calc(100dvh-var(--ui-space-8)-2*var(--modal-inset-y)))]'],
		heading: 'border-b-(length:--ui-border-width) border-b-ui-border pb-4 max-phone:pb-3',
		title: '',
		description: '',
		close: '',
		body: 'flex flex-1 overflow-hidden p-0 max-compact:flex-col max-phone:p-0',
		nav: [
			'flex w-(--ui-settings-modal-nav-width) flex-none flex-col gap-4 overflow-y-auto overscroll-contain border-e-(length:--ui-border-width) border-e-ui-border bg-ui-panel p-3 [scrollbar-width:thin]',
			'max-compact:w-auto max-compact:flex-row max-compact:gap-1 max-compact:overflow-x-auto max-compact:border-e-0 max-compact:p-2 max-compact:[scrollbar-width:none]',
			scrollFadeX,
		],
		group: 'grid flex-none gap-1',
		groupTitle: 'm-0 truncate px-2 py-1 text-sm/normal font-medium text-ui-muted max-compact:sr-only',
		list: 'm-0 grid list-none gap-0.5 p-0 max-compact:flex max-compact:gap-1',
		item: 'flex min-w-0 max-compact:flex-none',
		link: [
			'flex min-h-(--ui-control-height-md) min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1 text-start font-[inherit] text-md leading-normal text-ui-muted pointer-coarse:min-h-(--ui-control-height-lg)',
			'hover:bg-ui-hover hover:text-ui-foreground',
			'[&[aria-current]]:bg-ui-accent-soft [&[aria-current]]:text-ui-accent-text',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			focusRingInset,
		],
		icon: 'flex-none',
		label: 'min-w-0 flex-1 truncate',
		// The line under the row of a narrow screen is of the panel: the mask that fades the edges of the row would fade it too.
		panel: 'min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-5 max-compact:border-t-(length:--ui-border-width) max-compact:border-t-ui-border max-phone:p-4',
		panelHeading: 'mb-5',
		panelTitle: 'm-0 text-lg leading-snug font-semibold',
		panelDescription: 'mx-0 mt-1 mb-0 leading-normal text-ui-muted',
	},
})
