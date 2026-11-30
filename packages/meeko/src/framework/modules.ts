import { resolve } from 'node:path'

import type { RouteRecord } from '../app/runtime/router'

import { createRouteManifest } from '../app/runtime/router'
import { discoverRouteMiddleware } from './route-middleware-discovery'
import { discoverLayouts, discoverRoutes } from './routes-discovery'

/**
 * Un layer de rutas: una carpeta con su propio árbol `app/pages`, cuyas páginas se muestran dentro
 * del shell del proyecto.
 *
 * @example
 * ```ts
 * import type { RouteLayer } from "@meekojs/meeko/build";
 *
 * const base: RouteLayer = { name: "base", root: "./layers/base" };
 * ```
 */
export interface RouteLayer {
	/** Identificador estable para diagnósticos y manifiestos: minúsculas, dígitos y guiones. */
	readonly name: string
	/** Carpeta que contiene el árbol `app/pages` del layer. */
	readonly root: string
}

/**
 * Un módulo programático que aporta rutas explícitas en lugar de un árbol `app/pages`. Sus rutas
 * declaran sus propios layouts.
 *
 * @example
 * ```ts
 * import type { RouteModule } from "@meekojs/meeko/build";
 *
 * const docs: RouteModule = {
 *   name: "docs",
 *   routes: () => [{ id: "/docs/[...slug]", file: "/srv/docs/Page.meeko", layouts: [] }],
 * };
 * ```
 */
export interface RouteModule {
	/** Identificador estable del módulo: minúsculas, dígitos y guiones. */
	readonly name: string
	/** Devuelve las rutas del módulo. */
	routes(): readonly RouteRecord[] | Promise<readonly RouteRecord[]>
}

/**
 * Opciones de {@link composeFrameworkRoutes}.
 *
 * @example
 * ```ts
 * import { composeFrameworkRoutes } from "@meekojs/meeko/build";
 * import type { ComposeRoutesOptions } from "@meekojs/meeko/build";
 *
 * const options: ComposeRoutesOptions = { projectRoot: process.cwd(), layers: [{ name: "base", root: "layers/base" }] };
 * const routes = await composeFrameworkRoutes(options);
 * ```
 */
export interface ComposeRoutesOptions {
	/** Carpeta del proyecto, cuyas páginas van primero y cuyo shell envuelve a los layers. */
	readonly projectRoot: string
	/** Layers con árbol `app/pages`, en orden. */
	readonly layers?: readonly RouteLayer[]
	/** Módulos programáticos, después de los layers. */
	readonly modules?: readonly RouteModule[]
	/**
	 * Layouts con nombre que añaden los módulos de Meeko (`meeko.addLayout`), por nombre. Los del
	 * proyecto y los de los layers ganan a estos.
	 * @since 1.5.0
	 */
	readonly layouts?: Readonly<Record<string, string>>
}

/**
 * Compone las rutas del proyecto, de sus layers y de módulos programáticos en un manifiesto.
 * Cualquier colisión de URL es un error: ninguna fuente sustituye en silencio a la aplicación, a
 * un layer o a otro módulo.
 *
 * @param options Proyecto, layers y módulos.
 * @returns El manifiesto de rutas ordenado.
 * @throws {Error} Si un nombre es inválido o se repite, una carpeta se repite o dos rutas colisionan.
 * @example
 * ```ts
 * import { composeFrameworkRoutes } from "@meekojs/meeko/build";
 *
 * const routes = await composeFrameworkRoutes({
 *   projectRoot: process.cwd(),
 *   layers: [{ name: "base", root: "layers/base" }],
 *   modules: [{ name: "health", routes: () => [{ id: "/health", file: "/srv/health/Page.meeko", layouts: [] }] }],
 * });
 * ```
 */
export async function composeFrameworkRoutes(options: ComposeRoutesOptions): Promise<readonly RouteRecord[]> {
	const names = new Set(['app'])
	const roots = new Set([resolve(options.projectRoot).toLowerCase()])
	for (const source of [...(options.layers ?? []), ...(options.modules ?? [])]) {
		if (!/^[a-z][a-z0-9-]*$/.test(source.name) || names.has(source.name)) {
			throw new Error(`Invalid or duplicate route source name: ${source.name}`)
		}
		names.add(source.name)
	}
	// Named layouts of the layers (each layer's `default` only serves its own pages), then the modules'.
	const layouts: Record<string, string> = {}
	for (const layer of options.layers ?? []) {
		for (const [name, file] of Object.entries(await discoverLayouts(resolve(layer.root)))) {
			if (name !== 'default' && !Object.hasOwn(layouts, name)) layouts[name] = file
		}
	}
	for (const [name, file] of Object.entries(options.layouts ?? {})) if (!Object.hasOwn(layouts, name)) layouts[name] = file
	// The app/middleware of the layers serves every page: the project's wins a name, then the first layer.
	const middlewareLayers = (options.layers ?? []).map((layer) => resolve(layer.root))
	const routes: RouteRecord[] = [...(await discoverRoutes(options.projectRoot, { layouts, middlewareLayers }))]
	for (const layer of options.layers ?? []) {
		const root = resolve(layer.root)
		if (roots.has(root.toLowerCase())) throw new Error(`Duplicate route root: ${root}`)
		roots.add(root.toLowerCase())
		// Layer pages render inside the project's shell and fall back to its error page.
		routes.push(...(await discoverRoutes(root, { shell: options.projectRoot, layouts, middlewareLayers })))
	}
	// The routes of a module run the global server route middleware of the layers and the project too, like its pages.
	const { serverGlobal } = await discoverRouteMiddleware(options.projectRoot, { layers: middlewareLayers })
	for (const module of options.modules ?? []) {
		for (const route of await module.routes()) {
			const serverMiddleware = [...new Set([...serverGlobal, ...(route.serverMiddleware ?? [])])]
			routes.push(serverMiddleware.length && route.render !== 'client' && route.render !== 'prerender' ? { ...route, serverMiddleware } : route)
		}
	}
	return createRouteManifest(routes)
}
