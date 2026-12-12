import type { UIBreadcrumbItem, UICodeBlockProps, UIDrawerProps, UIFooterGroup, UIHeaderItem, UILinkTarget, UILocaleItem, UINavigationLink, UINavigationTreeGroup, UIPageProps, UIPaginationProps, UIProseProps, UITableOfContentsEntry, UITableOfContentsLayout } from '@meekojs/ui/runtime'

import type { ComponentProps as BreadcrumbProps } from '../../dist/app/components/Breadcrumb/Index.d.meeko.ts'
import type { ComponentProps as CodeBlockProps } from '../../dist/app/components/CodeBlock/Index.d.meeko.ts'
import type { ComponentProps as DrawerProps } from '../../dist/app/components/Drawer/Index.d.meeko.ts'
import type { ComponentProps as HeaderProps } from '../../dist/app/components/Header/Index.d.meeko.ts'
import type { ComponentProps as PaginationProps } from '../../dist/app/components/Pagination/Index.d.meeko.ts'

// The routes of an application, as `.meeko/types/routes.d.ts` declares them.
declare module '@meekojs/meeko/framework' {
	interface GeneratedRoutes {
		'/': Record<never, never>
		'/about': Record<never, never>
		'/users/[id]': { id: string }
	}
}

// A link goes to a URL or to a route, with its params correlated.
const links: UILinkTarget[] = [{ href: 'https://example.com', target: '_blank', rel: 'external' }, { to: '/about' }, { to: '/users/[id]', params: { id: '7' }, search: { tab: 'a' }, hreflang: 'en', resolve: false }]
const items: UINavigationLink[] = [
	{ label: 'A', to: '/', current: true },
	{ label: 'B', href: '/b' },
	{ label: 'C', to: '/about', current: false },
]
const header: HeaderProps = { items, sticky: false, size: '2xl', brand: { name: 'Meeko', product: 'UI', to: '/', image: { src: '/logo.svg', width: 24, height: 24 } } }
// Since 1.16 a link of the header or the footer takes an icon, and the header its attributes and its gutter.
const headerItems: UIHeaderItem[] = [{ label: 'A', to: '/', icon: 'M0 0' }]
const islandHeader: HeaderProps = { items: headerItems, gutter: 'none', 'data-theme': 'dark' }
const footerGroup: UIFooterGroup = { title: 'T', description: 'D', items: [{ label: 'C', href: '/c', icon: 'M0 0', strong: true }] }
const crumbs: UIBreadcrumbItem[] = [{ label: 'Inicio', to: '/' }, { label: 'Actual' }]
const breadcrumb: BreadcrumbProps = { items: crumbs }
const group: UINavigationTreeGroup = { title: 'G', icon: 'M0 0', open: false, items: [{ label: 'I', href: '/i', code: true, featured: true, aliases: ['/j'] }] }
const entry: UITableOfContentsEntry = { id: 'a', text: 'A', level: 2 }
const locale: UILocaleItem = { code: 'en', label: 'English', href: '/en', current: false }
const drawer: UIDrawerProps & DrawerProps = { title: 'Menú', side: 'end', closedBy: 'closerequest', triggerLabel: 'Abrir', closeOnNavigate: false }
const code: UICodeBlockProps & CodeBlockProps = { code: 'a', lang: 'ts', verdict: 'bad', mode: 'log', copy: true }
const pagination: UIPaginationProps & PaginationProps = { shown: 1, total: 2, busy: true, moreLink: { to: '/about' } }
const numbered: UIPaginationProps & PaginationProps = { page: 2, total: 57, pageSize: 10, siblings: 2, edges: true, disabled: false, pageLink: (page) => ({ to: '/users/[id]', params: { id: '7' }, search: { page: String(page) } }) }
const page: UIPageProps = { as: 'div', id: 'main', fill: true, lang: 'es', dir: 'rtl', 'data-testid': 'page' }

// @ts-expect-error A route that does not exist.
const missing: UILinkTarget = { to: '/missing' }
// @ts-expect-error A dynamic route needs its params.
const noParams: UILinkTarget = { to: '/users/[id]' }
// @ts-expect-error `to` and `href` exclude each other.
const both: UILinkTarget = { to: '/about', href: '/about' }
// @ts-expect-error A link needs a label in a list.
const noLabel: UINavigationLink = { href: '/a' }
// @ts-expect-error A verdict is good or bad.
const verdict: UICodeBlockProps = { verdict: 'maybe' }
// @ts-expect-error `closedBy` has the values of the attribute.
const closedBy: UIDrawerProps = { title: 'x', closedBy: 'never' }
// @ts-expect-error An entry needs its level.
const noLevel: UITableOfContentsEntry = { id: 'a', text: 'A' }
// @ts-expect-error The root of a page is a <main>: an attribute of <a> and <button> does not reach it.
const linkAttribute: UIPageProps = { interestfor: 'tip' }
// @ts-expect-error The root of a prose is not a link either.
const proseLinkAttribute: UIProseProps = { href: '/a' }
// @ts-expect-error A page links to a real route.
const pageLink: UIPaginationProps = { pageCount: 3, pageLink: () => ({ to: '/missing' }) }
// @ts-expect-error The columns are of <UILayoutDocs>.
const layout: UIPageProps = { layout: 'docs' }
// The view of a table of contents is its layout, and its type is named after it.
const tocLayout: UITableOfContentsLayout = 'collapsible'
// @ts-expect-error A view of the list.
const tocWide: UITableOfContentsLayout = 'wide'

void [links, header, islandHeader, footerGroup, breadcrumb, group, entry, locale, drawer, code, pagination, numbered, pageLink, page, linkAttribute, proseLinkAttribute, missing, noParams, both, noLabel, verdict, closedBy, noLevel, layout, tocLayout, tocWide]
