import { defineMeekoConfig } from '@meekojs/meeko/framework'

/** Features the site does not use; copying a code block writes to the clipboard. */
const permissions = [
	'accelerometer=()',
	'autoplay=()',
	'camera=()',
	'clipboard-read=()',
	'clipboard-write=(self)',
	'display-capture=()',
	'encrypted-media=()',
	'fullscreen=()',
	'geolocation=()',
	'gyroscope=()',
	'hid=()',
	'idle-detection=()',
	'magnetometer=()',
	'microphone=()',
	'midi=()',
	'payment=()',
	'picture-in-picture=()',
	'publickey-credentials-get=()',
	'screen-wake-lock=()',
	'serial=()',
	'usb=()',
	'xr-spatial-tracking=()',
].join(', ')

/** The sources Microsoft Clarity needs in the CSP (its "Clarity CSP" guide). */
const clarity = ['https://*.clarity.ms', 'https://c.bing.com']

export default defineMeekoConfig({
	// URL con nombre de portless (https://meeko.localhost) sin envolver el script; ver dev.portless.
	dev: { portless: { name: 'meeko' } },
	// meeko-docs without `docs.site`: only its components. The moderation and the sitemap of this site come
	// from the snapshot.
	modules: ['@meekojs/ui', '@meekojs/icon', 'meeko-docs', '@meekojs/i18n'],
	viewTransitions: true,
	// Spanish keeps the URLs of always, without prefix; English is served under /en/… from the same
	// pages. Nothing redirects by Accept-Language or cookie: the shell only suggests the reader's
	// language (app/components/SiteShell.meeko). The documentation comes from the snapshot in
	// the language of the URL, with the Spanish page and a notice when its translation is missing.
	i18n: {
		defaultLocale: 'es',
		catalogs: {
			es: {
				common: 'app/locales/es/common.json',
				docs: 'app/locales/es/docs.json',
				home: 'app/locales/es/home.json',
				shell: 'node_modules/meeko-docs/locales/es/shell.json',
			},
			en: {
				common: 'app/locales/en/common.json',
				docs: 'app/locales/en/docs.json',
				home: 'app/locales/en/home.json',
				shell: 'node_modules/meeko-docs/locales/en/shell.json',
			},
		},
		// The namespace of the shared shell (meeko-docs), painted on every route, the error page included.
		global: ['shell'],
		// Shared with the other sites of meekojs.com; on another host (localhost) it stays on that host.
		cookie: { name: 'meeko-locale', domain: 'meekojs.com' },
		routes: {
			'/': ['home'],
			'/docs': ['docs'],
			'/docs/[slug]': ['docs'],
			'/docs/reference': ['docs'],
			'/docs/reference/exports': ['docs'],
			'/docs/reference/[symbol]': ['docs'],
		},
	},
	// Canonical URLs, og:url, sitemap.xml and robots.txt use this origin.
	site: 'https://meekojs.com',
	// Both documents are served from the active documentation snapshot.
	sitemap: false,
	robots: false,
	// Light, dark or the system's, in the cookie and localStorage "meeko-theme" (the key the site
	// used before, so earlier choices still apply). Dark until the visitor chooses. Every page is
	// prerendered, so Meeko's inline script in <head> applies the stored theme before the first
	// paint, and the UIThemeToggle of the shell follows it.
	theme: { default: 'dark' },
	// Documentation is rendered from PostgreSQL on each request.
	server: {
		adapter: 'bun',
		port: 4173,
		// No inline script runs without its SHA-256, which the build adds to script-src on every
		// build (the theme script of `theme`, for example): changing a script needs no manual step.
		//
		// - script-src 'wasm-unsafe-eval': Pagefind compiles its WebAssembly search engine, in its
		//   worker and in the page. It allows compiling WebAssembly, not `eval` or `new Function`.
		// - style-src 'unsafe-inline': Meeko writes each component's styles in a <style> element, in
		//   the document and on client navigation, and Shiki colors code with `style` attributes, also
		//   in HTML that the client inserts. Hashes would have to cover every attribute value
		//   ('unsafe-hashes') and every style a navigation brings. Inline CSS runs no code, and with
		//   img-src, font-src and connect-src limited to 'self' and Clarity it cannot send data
		//   anywhere else.
		// - https://*.clarity.ms and https://c.bing.com: Microsoft Clarity, with cookies only after consent
		//   (app/plugins/clarity.client.ts), the domains its CSP guide lists. Its tag and script come
		//   from www.clarity.ms and scripts.clarity.ms, and it sends to [a-z].clarity.ms and c.bing.com.
		// - No `upgrade-insecure-requests`: every resource is same-origin and relative, so on HTTPS it
		//   changes nothing, and over plain HTTP (a local preview) it would break the site.
		// - No `require-trusted-types-for 'script'`: the `html` directive of Meeko and the Pagefind
		//   excerpts assign HTML strings to `innerHTML` without a Trusted Types policy.
		contentSecurityPolicy: {
			'default-src': ["'self'"],
			'script-src': ["'self'", "'wasm-unsafe-eval'", ...clarity],
			'style-src': ["'self'", "'unsafe-inline'"],
			'img-src': ["'self'", ...clarity],
			'font-src': ["'self'"],
			// Client navigation (each page's index.meeko.json), the Pagefind index and WebAssembly, and
			// what Clarity collects.
			'connect-src': ["'self'", ...clarity],
			'worker-src': ["'self'"],
			'object-src': ["'none'"],
			'base-uri': ["'none'"],
			'frame-ancestors': ["'none'"],
			'form-action': ["'self'"],
		},
		headers: {
			'X-Content-Type-Options': 'nosniff',
			'Referrer-Policy': 'strict-origin-when-cross-origin',
			'Permissions-Policy': permissions,
		},
	},
	document: {
		lang: 'es',
		// The canonical URL and og:url of each page, and og:title and og:description from its title
		// and description; the 404 page gets no address of its own.
		seo: true,
		head: {
			link: [
				// An icon replaces the previous one unless it has a key of its own.
				{ key: 'icon-fallback', rel: 'icon', type: 'image/png', sizes: '64x64', href: '/brand/favicon-64.png' },
				{ rel: 'icon', type: 'image/svg+xml', href: '/brand/meeko-logo.svg' },
				{ rel: 'apple-touch-icon', href: '/brand/apple-touch-icon.png' },
			],
			meta: [
				{ name: 'theme-color', content: '#000000' },
				{ property: 'og:type', content: 'website' },
				{ property: 'og:site_name', content: 'Meeko' },
				{ property: 'og:image', content: 'https://meekojs.com/brand/apple-touch-icon.png' },
			],
		},
	},
})
