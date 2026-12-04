// The look of <UIAttachment>: a file or an image that goes with a message, as a row (a medium, the name with its
// metadata and the actions) or as a card (the thumbnail above). Its corners and border are the ones of <UIItem>.
// With a destination or with `openable`, the name is a link or a button stretched over the whole box
// (`after:absolute after:inset-0`), and the actions, which come after it, stay clickable above it: nothing interactive
// is nested in another. The state of the file paints its status line (`tone-success`, `tone-danger`) and, in error, its border.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

// Written out, not derived from `focusRingInset`: Tailwind reads the classes as text from the source.
/** The ring of the focus of the link, drawn on the box that it stretches over and inside it, where a list clips it. */
const stretchedFocus = 'focus-visible:after:outline-(length:--ui-focus-ring-width) focus-visible:after:outline-solid focus-visible:after:outline-ui-focus focus-visible:after:-outline-offset-(--ui-focus-ring-width) focus-visible:after:inset-ring-(length:--ui-focus-halo-spread-inset) focus-visible:after:inset-ring-ui-focus/25'

/**
 * The classes of the root of an attachment that opens something: it answers the pointer as a link does. Not a variant,
 * so that the props of `UIAttachment` do not offer it: the component adds it with a destination or with `openable`.
 */
export const attachmentInteractive = 'hover:bg-ui-hover active:bg-ui-active transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0'

/**
 * Receta de `UIAttachment`: `orientation` (`row` o `card`), `size` (`sm` o `md`) y `state` (`idle`, `uploading`,
 * `processing`, `error` o `done`), con los slots `base`, `media`, `icon`, `content`, `name`, `nameStart`, `nameEnd`,
 * `link`, `meta`, `status`, `progress`, `actions` y `live`. Sin ellas es una fila `md` en reposo, con borde. La fila lee
 * su ancho de `--ui-attachment-width` (el ancho del contenedor, si no está) y la tarjeta, de `--ui-attachment-card-width-*`.
 *
 * @example
 * ```ts
 * import { attachmentTheme } from '@meekojs/ui/theme'
 *
 * const { base, media } = attachmentTheme({ orientation: 'card', state: 'error' })
 * ```
 */
export const attachmentTheme = defineTheme({
	slots: {
		base: 'relative flex w-[var(--ui-attachment-width,100%)] min-w-0 list-none rounded-md border-(length:--ui-border-width) border-solid border-ui-border font-sans text-ui-foreground',
		/** The medium: the thumbnail, the snippet or the icon of the kind of file, in a box that does not shrink. */
		media: 'relative flex flex-none items-center justify-center overflow-hidden rounded-sm bg-ui-control text-ui-muted [&>img]:absolute [&>img]:inset-0 [&>img]:size-full [&>img]:object-cover',
		icon: '',
		content: 'flex min-w-0 flex-1 flex-col gap-1',
		/** The name, of a line: the beginning shrinks with an ellipsis and the end (the extension) always shows. */
		name: 'm-0 flex min-w-0 font-medium leading-snug',
		nameStart: 'overflow-hidden text-ellipsis whitespace-pre',
		nameEnd: 'flex-none whitespace-pre',
		/** The link or the button of the name, without the look of one: it is the box. Its `::after` covers the root. */
		link: ['m-0 cursor-pointer border-0 bg-transparent p-0 text-inherit no-underline decoration-current after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-hidden', stretchedFocus],
		meta: 'm-0 flex flex-wrap items-center gap-x-1.5 leading-normal text-ui-muted',
		/** What happens to the file (uploading, processing, failed or uploaded), under its metadata. */
		status: 'm-0 flex items-center gap-1.5 leading-normal text-ui-muted',
		progress: 'block w-full',
		/** The actions: buttons or links, above the stretched link. */
		actions: 'relative flex flex-none items-center gap-1',
		/** The announcement of the end of the upload, for a screen reader. */
		live: 'sr-only',
	},
	variants: {
		orientation: {
			row: { base: 'items-center gap-3', content: 'self-center' },
			card: {
				base: 'flex-col items-stretch gap-0 overflow-hidden rounded-lg',
				media: 'aspect-(--ui-attachment-card-ratio) w-full rounded-none',
				content: 'px-3 pt-2 pb-3',
				actions: 'absolute end-1.5 top-1.5',
			},
		},
		size: {
			sm: { name: 'text-sm leading-snug', meta: 'text-xs leading-normal', status: 'text-xs leading-normal' },
			md: { name: 'text-md leading-snug', meta: 'text-sm leading-normal', status: 'text-sm leading-normal' },
		},
		state: {
			idle: '',
			uploading: '',
			processing: '',
			done: { status: 'tone-success text-tone-11' },
			error: { base: 'border-ui-invalid', status: 'tone-danger text-tone-11' },
		},
	},
	compoundVariants: [
		{ orientation: 'row', size: 'sm', class: { base: 'px-2.5 py-1.5', media: 'size-(--ui-attachment-media-size-sm)' } },
		{ orientation: 'row', size: 'md', class: { base: 'px-3 py-2', media: 'size-(--ui-attachment-media-size-md)' } },
		{ orientation: 'card', size: 'sm', class: { base: 'w-[var(--ui-attachment-width,var(--ui-attachment-card-width-sm))]' } },
		{ orientation: 'card', size: 'md', class: { base: 'w-[var(--ui-attachment-width,var(--ui-attachment-card-width-md))]' } },
	],
	defaultVariants: { orientation: 'row', size: 'md', state: 'idle' },
})

/** Variantes de la receta de `UIAttachment`, derivadas de `attachmentTheme`. */
export type AttachmentThemeProps = ThemeVariants<typeof attachmentTheme>

/** Disposición de un adjunto: `row` o `card`. */
export type UIAttachmentOrientation = NonNullable<AttachmentThemeProps['orientation']>
/** Tamaño de un adjunto: `sm` o `md`. */
export type UIAttachmentSize = NonNullable<AttachmentThemeProps['size']>
/** Estado de un adjunto: `idle`, `uploading`, `processing`, `error` o `done`. */
export type UIAttachmentState = NonNullable<AttachmentThemeProps['state']>
