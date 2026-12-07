/**
 * The top bar of an application shell, shared by <UILayoutDashboard> and <UILayoutChat>: a row at the height of
 * `--ui-header-height` with the gutter of the app, a line under it and the surface of the page. Each layout adds
 * how it stays in place (the dashboard sticks it; the chat does not scroll it).
 */
export const shellBar = [
	'flex min-h-(--ui-header-height) flex-none items-center gap-3 px-(--ui-container-gutter-md)',
	'border-b-(length:--ui-border-width) border-b-ui-border bg-ui-surface',
]

/** The button that opens the drawer of the sidebar, and a bar with only that button, exist only where the sidebar is not in the row. */
export const menuOnly = 'sidebar:hidden'
