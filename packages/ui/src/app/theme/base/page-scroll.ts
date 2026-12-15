// The scroll of a page. It has a single vertical scrollbar: the one of the document, whose strip base.css keeps
// (`scrollbar-gutter: stable`) so that a short page and a long one have the same width, or the one of a zone of a
// shell as tall as the window, which then keeps its own strip. The height of the window is `--ui-viewport-height`
// (`100dvh` by default, tokens.css): a frame that embeds a layout sets it to measure the frame and not the window.

/**
 * The root of a shell as tall as the window, whose zones scroll instead of the document: it gives back the strip that
 * the document keeps for its scrollbar, which would be an empty band beside the one of the zone. `relative` holds what
 * is positioned inside (a `sr-only` text): otherwise it lengthens the document and brings its scrollbar back. Inside a `<main>` the shell is a preview in another page,
 * whose document still scrolls and keeps its strip.
 */
export const windowShell = 'relative h-(--ui-viewport-height) overflow-hidden [:root:has(&):not(:has(main_&))]:[scrollbar-gutter:auto]'

/** A header that sticks or floats over the page leaves what an anchor reaches clear of it. */
export const clearOfHeader = '[:root:has(&)]:[scroll-padding-block-start:calc(var(--ui-header-height)+var(--ui-space-4))]'
