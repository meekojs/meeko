import { createContext } from '@meekojs/meeko'

/** The cookie where `<UISidebar persist>` keeps whether the sections are folded. */
export const sidebarCookie = 'meeko-dashboard-sidebar'

/**
 * Whether this request asks for the folded sidebar, which `app/plugins/sidebar.server.ts` provides on the server;
 * the layout keeps it in `useState`, so the browser hydrates the same shell.
 */
export const sidebarKey = createContext<boolean>('dashboard sidebar')

/** Whether the `Cookie` header of a request has the sidebar folded. */
export function sidebarCollapsed(cookie: string | null | undefined): boolean {
	return (cookie ?? '').split(/;\s*/).includes(`${sidebarCookie}=collapsed`)
}
