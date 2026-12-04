import { defineMeekoConfig } from '@meekojs/meeko/framework'
import { docsLocaleDefaults, docsShellCatalog, docsSiteDefaults } from 'meeko-docs/site-config'
import { readdirSync } from 'node:fs'

// Una guía, un namespace: app/locales/<idioma>/<guía>.json, con el primer segmento de su ruta en camelCase
// (/theme-toggle es themeToggle.json; /transitions y /transitions/project, transitions.json; /, index.json),
// que sólo cargan sus páginas.
const pageNamespaces = readdirSync(new URL('./app/locales/es', import.meta.url))
	.filter((file) => file.endsWith('.json') && file !== 'common.json')
	.map((file) => file.slice(0, -'.json'.length))
const pageCatalogs = (locale: string) => Object.fromEntries(pageNamespaces.map((name) => [name, `app/locales/${locale}/${name}.json`]))
// La ruta de cada página de app/pages (index.meeko es la de su carpeta) y el namespace de su primer segmento.
const pageRoutes = (readdirSync(new URL('./app/pages', import.meta.url), { recursive: true }) as string[])
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => file.endsWith('.meeko'))
	.map((file) => `/${file.slice(0, -'.meeko'.length)}`.replace(/\/index$/, '') || '/')
const namespaceOf = (route: string) => (route === '/' ? 'index' : route.split('/')[1]!.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()))

export default defineMeekoConfig({
	...docsSiteDefaults('ui', 'Componentes tipados, temas y documentación para construir interfaces con Meeko.'),
	server: { adapter: 'node', port: 4174 },
	// URL con nombre de portless (https://ui.meeko.localhost) sin envolver el script; ver dev.portless.
	dev: { portless: { name: 'ui.meeko' } },
	modules: ['@meekojs/ui', '@meekojs/ui/editor', '@meekojs/icon', 'meeko-docs', '@meekojs/i18n'],
	// Iconos de Lucide resueltos al compilar; include, los que la guía de /icons alterna con bind:name.
	icon: { collections: ['lucide'], include: ['lucide:sun', 'lucide:moon'] },
	// es sin prefijo (las URL de siempre) y en con /en/…, generada por el módulo desde la misma página: sus
	// textos salen del namespace de la página en cada idioma. `shell` es el catálogo del Shell compartido
	// (meeko-docs).
	i18n: {
		...docsLocaleDefaults(),
		catalogs: {
			es: { common: 'app/locales/es/common.json', ...pageCatalogs('es'), ...docsShellCatalog('es') },
			en: { common: 'app/locales/en/common.json', ...pageCatalogs('en'), ...docsShellCatalog('en') },
		},
		// El Shell se pinta en todas las rutas, también en la de error: su catálogo se carga siempre.
		global: ['shell'],
		// Cada namespace, sólo en las páginas de su guía (y en sus versiones /en/…).
		routes: Object.fromEntries(pageRoutes.filter((route) => pageNamespaces.includes(namespaceOf(route))).map((route) => [route, [namespaceOf(route)]])),
	},
})
