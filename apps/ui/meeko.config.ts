import { defineMeekoConfig } from '@meekojs/meeko/framework'
import { docsLocaleDefaults, docsShellCatalog, docsSiteDefaults } from 'meeko-docs/site-config'
import { existsSync, readdirSync } from 'node:fs'

const camelCase = (segment: string) => segment.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
const jsonNames = (folder: string) => {
	const url = new URL(folder, import.meta.url)
	if (!existsSync(url)) return []
	return readdirSync(url)
		.filter((file) => file.endsWith('.json') && file !== 'common.json')
		.map((file) => file.slice(0, -'.json'.length))
}

// Una guía, un namespace: app/locales/<idioma>/<guía>.json, con el primer segmento de su ruta en camelCase
// (/theming es theming.json; /transitions y /transitions/project, transitions.json; /, index.json), que sólo
// cargan sus páginas. Un componente y un composable, también: /components/<nombre> lee
// app/locales/<idioma>/components/<nombre>.json, con el namespace de su nombre en camelCase (/components/date-input es
// dateInput), para que cada página cargue sólo sus textos. Las pantallas enteras de /demo/<familia> comparten
// app/locales/<idioma>/demo/<familia>.json, de namespace demo<Familia>.
const pieceFolders = ['components', 'composables']
const demoNamespace = (family: string) => camelCase(`demo-${family}`)
const catalogFiles = [...jsonNames('./app/locales/es'), ...[...pieceFolders, 'demo'].flatMap((folder) => jsonNames(`./app/locales/es/${folder}`).map((name) => `${folder}/${name}`))]
const pageNamespaces = catalogFiles.map((file) => (file.startsWith('demo/') ? demoNamespace(file.slice('demo/'.length)) : camelCase(file.split('/').at(-1)!)))
const collision = pageNamespaces.find((name, index) => pageNamespaces.indexOf(name) !== index)
if (collision) throw new Error(`Dos catálogos de páginas comparten el namespace ${collision}: cambia el nombre de uno.`)
const pageCatalogs = (locale: string) => Object.fromEntries(catalogFiles.map((file, index) => [pageNamespaces[index]!, `app/locales/${locale}/${file}.json`]))
// La ruta de cada página de app/pages (index.meeko es la de su carpeta) y su namespace: el de su primer segmento
// o, bajo /components/ y /composables/, el del segundo.
const pageRoutes = (readdirSync(new URL('./app/pages', import.meta.url), { recursive: true }) as string[])
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => file.endsWith('.meeko'))
	.map((file) => `/${file.slice(0, -'.meeko'.length)}`.replace(/\/index$/, '') || '/')
const namespaceOf = (route: string) => {
	if (route === '/') return 'index'
	const [, first, second] = route.split('/')
	// /demo/access-aside es de la familia access.
	if (first === 'demo' && second) return demoNamespace(second.replace(/-aside$/, ''))
	return camelCase(pieceFolders.includes(first!) && second ? second : first!)
}

/** Otros namespaces que carga una página, porque abre una pieza que los usa. */
const borrowedNamespaces: Record<string, string[]> = { '/components/app': ['useModal'] }

export default defineMeekoConfig({
	...docsSiteDefaults('ui', 'Componentes tipados, temas y documentación para construir interfaces con Meeko.'),
	server: { adapter: 'bun', port: 4174 },
	// Las pantallas enteras de app/pages/demo: fuera del sitemap, y su código, como lo tiene quien lo copia.
	docs: { site: 'ui', screens: { folder: 'demo', home: 'site' } },
	// Los de las pantallas, aparte de los de la web.
	components: { dirs: [{ path: 'app/demo/components' }] },
	// URL con nombre de portless (https://ui.meeko.localhost) sin envolver el script; ver dev.portless.
	dev: { portless: { name: 'ui.meeko' } },
	modules: ['@meekojs/ui', '@meekojs/editor', '@meekojs/icon', 'meeko-docs', '@meekojs/i18n'],
	// Iconos de Lucide resueltos al compilar; include, los que una página elige con un dato.
	icon: { collections: ['lucide'], include: ['lucide:chart-column', 'lucide:layout-dashboard', 'lucide:moon', 'lucide:package', 'lucide:shopping-cart', 'lucide:store', 'lucide:sun', 'lucide:tag', 'lucide:user', 'lucide:users'] },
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
		routes: Object.fromEntries(pageRoutes.filter((route) => pageNamespaces.includes(namespaceOf(route))).map((route) => [route, [namespaceOf(route), ...(borrowedNamespaces[route] ?? [])]])),
	},
})
