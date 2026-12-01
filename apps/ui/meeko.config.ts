import { defineMeekoConfig } from '@meekojs/meeko/framework'
import { docsLocaleDefaults, docsShellCatalog, docsSiteDefaults } from 'meeko-docs/site-config'
import { readdirSync } from 'node:fs'

// Una página, un namespace: app/locales/<idioma>/<página>.json, con el nombre de su archivo de app/pages en
// camelCase (theme-toggle.meeko es themeToggle.json; index.meeko, index.json), que sólo carga su ruta.
const pageNamespaces = readdirSync(new URL('./app/locales/es', import.meta.url))
	.filter((file) => file.endsWith('.json') && file !== 'common.json')
	.map((file) => file.slice(0, -'.json'.length))
const pageCatalogs = (locale: string) => Object.fromEntries(pageNamespaces.map((name) => [name, `app/locales/${locale}/${name}.json`]))
const pageRoute = (name: string) => (name === 'index' ? '/' : `/${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`)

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
		// Cada namespace de página, sólo en su ruta (y en su versión /en/…).
		routes: Object.fromEntries(pageNamespaces.map((name) => [pageRoute(name), [name]])),
	},
})
