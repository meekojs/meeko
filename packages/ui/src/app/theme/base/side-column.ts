/**
 * A side column of a page: it stays under the header and scrolls on its own, with a scrollbar only while in use. The
 * thumb is `--ui-color-border-strong` of the page, not the context: the column is the chrome of the page, as the
 * scrollbar of base.css, and both keep the same color. Shared by <UILayoutDocs> and <UILayoutBlog>.
 */
export const sideColumn = [
	'sticky top-(--ui-header-height) [align-self:start] pt-8 pb-10 max-h-[calc(100dvh-var(--ui-header-height))]',
	'overflow-y-auto overscroll-contain [scrollbar-gutter:stable] [scrollbar-width:thin]',
	'[scrollbar-color:transparent_transparent] hover:[scrollbar-color:var(--ui-color-border-strong)_transparent] focus-within:[scrollbar-color:var(--ui-color-border-strong)_transparent]',
]
