import type { IconName } from '@meekojs/icon'
import type { PublicAnnouncement } from 'meeko-docs-content/moderation/shared'

/**
 * Un enlace de la barra lateral de `<DocsShell>`.
 *
 * @example
 * ```ts
 * const item: DocsShellNavigationItem = { label: 'useSignal', href: '/reference/use-signal' }
 * ```
 */
export interface DocsShellNavigationItem {
	/** Texto del enlace. */
	readonly label: string
	/** Destino, ya localizado. */
	readonly href: string
	/** Icono de `@meekojs/icon`. Su nombre va también en `icon.include` de `meeko.config.ts`. */
	readonly icon?: IconName
	/** Destacada desde el dashboard: lo dice una etiqueta a su lado. */
	readonly featured?: boolean
}

/** Una página en un idioma, para el selector y la sugerencia. */
export interface DocsShellLocale {
	readonly code: string
	readonly label: string
	readonly href: string
	readonly current: boolean
}

/**
 * Lo que `<DocsShell>` pinta: sólo datos ya resueltos. El Shell no lee la base de datos, ni la moderación,
 * ni las rutas; cada web construye su vista: `<DocsSiteShell>` en UI e i18n, y un adaptador del snapshot en el
 * framework. Lo que el lector cambia sale en eventos (`dismissAnnouncement`, `stayLocale`), y la búsqueda es el snippet
 * `search`, con el `<DocsSearch>` de cada web.
 *
 * @example
 * ```ts
 * const view: DocsShellView = {
 * 	product: { name: 'UI', repository: 'https://github.com/meekojs/meeko', homeHref: '/' },
 * 	current: '/installation',
 * 	navigation: [{ title: 'Empezar', items: [{ label: 'Instalación', href: '/installation' }] }],
 * 	locale: { requested: 'es', content: 'es', fallback: false },
 * 	locales: [{ code: 'es', label: 'Español', href: '/installation', current: true }],
 * 	announcements: [],
 * }
 * ```
 */
export interface DocsShellView {
	/** Armazón: `docs` (por defecto) lleva barra lateral e índice; `landing`, solo la cabecera con los enlaces del producto. */
	readonly layout?: 'docs' | 'landing'
	/** Identidad de la web y enlaces de la cabecera. */
	readonly product: {
		/** Nombre del producto, tras «Meeko» en la marca. */
		readonly name: string
		/** URL del repositorio. */
		readonly repository: string
		/** Portada, ya localizada. */
		readonly homeHref: string
		/** Marca que sustituye a «Meeko» más el producto, como en la web del framework. */
		readonly brandName?: string
		/** Logotipo de la marca; sin él, `/brand/meeko-logo.svg`. */
		readonly logo?: string
		/** Enlaces principales: en la cabecera de una portada y al final de la barra lateral. */
		readonly links?: readonly { readonly label: string; readonly href: string }[]
		/** Título de esos enlaces; sin él, «Ecosistema», el de las webs de un paquete. */
		readonly linksLabel?: string
	}
	/** Ruta actual, para marcar su enlace. */
	readonly current: string
	/** Grupos de la barra lateral, ya filtrados y moderados. Sin grupos, no hay barra lateral. */
	readonly navigation: readonly { readonly title: string; readonly items: readonly DocsShellNavigationItem[] }[]
	/** Índice de la página, al lado en una pantalla ancha. Sin él, lo forman las `<UISection>` de la página. */
	readonly toc?: readonly { readonly id: string; readonly text: string; readonly level: number }[]
	/** Página anterior y siguiente. */
	readonly pager?: {
		readonly previous?: { readonly label: string; readonly href: string }
		readonly next?: { readonly label: string; readonly href: string }
	}
	/** Enlace para editar la página y ruta de su fuente en el repositorio. */
	readonly edit?: { readonly href: string; readonly source: string }
	/** Idioma pedido y el del contenido. Con `fallback`, el Shell avisa y marca el artículo con su `lang`, no sus propios textos. */
	readonly locale: {
		readonly requested: string
		readonly content: string
		readonly fallback: boolean
		/** Enlace al original, en la nota de una página sin traducir o desactualizada. */
		readonly originalHref?: string | undefined
		/** El original cambió después de traducirse esta página, que sigue publicada: el Shell avisa, con `originalHref`. */
		readonly outdated?: boolean | undefined
		/** Idioma del original, el `hreflang` del aviso de `outdated`. */
		readonly original?: string | undefined
		/** Idioma que se sugiere al lector, calculado tras hidratar; sin él no hay sugerencia. */
		readonly suggested?: string | undefined
	}
	/** Esta página en cada idioma; con menos de dos no se pinta el selector. */
	readonly locales: readonly DocsShellLocale[]
	/** Avisos, bajo la cabecera. */
	readonly announcements: readonly PublicAnnouncement[]
}
