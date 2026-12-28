import { defineMeekoConfig } from '@meekojs/meeko/framework'

const namespaces = ['common', 'overview', 'login', 'sources', 'source', 'editor', 'translations', 'moderation', 'metrics', 'monitoring', 'performance', 'health', 'snapshots', 'agent'] as const

/** The catalogs of one language: the dashboard's namespaces and the Shell of meeko-docs. */
function catalogs(locale: 'en' | 'es'): Record<string, string> {
	const files: Record<string, string> = Object.fromEntries(namespaces.map((name) => [name, `app/locales/${locale}/${name}.json`]))
	files.shell = `node_modules/meeko-docs/locales/${locale}/shell.json`
	return files
}

export default defineMeekoConfig({
	// URL con nombre de portless (https://dashboard.meeko.localhost) sin envolver el script; ver dev.portless.
	dev: { portless: { name: 'dashboard.meeko' } },
	// The identity of Meeko's documentation webs: the tokens of @meekojs/ui and the same themes.
	theme: { default: 'dark' },
	viewTransitions: true,
	modules: ['@meekojs/ui', '@meekojs/editor', '@meekojs/icon', 'meeko-docs', '@meekojs/i18n'],
	// The icons that no template writes: those of the sections in the sidebar (app/utils/sections.ts).
	icon: { include: ['lucide:layout-dashboard', 'lucide:file-text', 'lucide:languages', 'lucide:shield-check', 'lucide:layers', 'lucide:chart-column', 'lucide:triangle-alert', 'lucide:gauge', 'lucide:activity', 'lucide:bot'] },
	// Bilingual interface: Spanish without a prefix (the usual URLs) and English under /en/…, from
	// the same pages. `shell` is the catalog of meeko-docs, whose components the moderation preview
	// renders. Each page loads its own namespace; `common` holds the header, errors and labels.
	i18n: {
		defaultLocale: 'es',
		catalogs: {
			es: catalogs('es'),
			en: catalogs('en'),
		},
		routes: {
			'/': ['overview'],
			'/login': ['login'],
			'/sources': ['sources'],
			'/sources/new': ['sources'],
			'/sources/draft': ['sources'],
			'/sources/[id]': ['source'],
			'/sources/[id]/edit': ['editor'],
			'/translations': ['translations'],
			'/translations/[id]': ['translations'],
			'/translations/[id]/new': ['translations'],
			// The preview of the announcements renders DocsAnnouncements of meeko-docs.
			'/moderation': ['moderation', 'shell'],
			'/metrics': ['metrics'],
			'/errors': ['monitoring'],
			'/errors/[id]': ['monitoring'],
			'/performance': ['performance'],
			'/health': ['health'],
			'/snapshots': ['snapshots'],
			'/agent': ['agent'],
			'/agent/[id]': ['agent'],
		},
		// Namespaces of every route, like `common` (@meekojs/i18n `global`, in progress): the Shell of
		// meeko-docs, also for the error page.
		global: ['shell'],
		// Its own cookie: the choice of the dashboard does not suggest a language to the public webs.
		cookie: { name: 'meeko-dashboard-locale' },
	},
	server: {
		adapter: 'bun',
		// F5: in production (`NODE_ENV=production` when building) it listens on every interface, behind
		// Caddy and the tunnel; server/runtime.ts refuses to start production without the
		// administrator login. Development stays on loopback. MEEKO_HOST overrides both; see README.
		host: process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
		port: 4310,
		contentSecurityPolicy: {
			'default-src': ["'self'"],
			'script-src': ["'self'"],
			// Meeko writes each component's styles in a <style> element.
			'style-src': ["'self'", "'unsafe-inline'"],
			'img-src': ["'self'"],
			'font-src': ["'self'"],
			'connect-src': ["'self'"],
			'object-src': ["'none'"],
			'base-uri': ["'none'"],
			'frame-ancestors': ["'none'"],
			'form-action': ["'self'"],
		},
		headers: {
			'X-Content-Type-Options': 'nosniff',
			'Referrer-Policy': 'same-origin',
			'X-Robots-Tag': 'noindex, nofollow',
		},
	},
	document: {
		lang: 'es',
		head: {
			title: 'Meeko Dashboard',
			meta: [
				{ name: 'robots', content: 'noindex, nofollow' },
				{ name: 'theme-color', content: '#000000' },
			],
			link: [
				// An icon replaces the previous one unless it has a key of its own.
				{ key: 'icon-fallback', rel: 'icon', type: 'image/png', sizes: '64x64', href: '/brand/favicon-64.png' },
				{ rel: 'icon', type: 'image/svg+xml', href: '/brand/meeko-logo.svg' },
				{ rel: 'apple-touch-icon', href: '/brand/apple-touch-icon.png' },
			],
		},
	},
})
