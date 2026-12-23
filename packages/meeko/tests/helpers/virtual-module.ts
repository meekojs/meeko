import nodeModule from 'node:module'

interface BunPlugins {
	plugin: (options: { name: string; setup(build: { module(specifier: string, load: () => { contents: string; loader: 'js' }): void }): void }) => void
}

/** Imports `url` with the module `specifier`, which only a build of Vite provides, replaced by `contents`. */
export async function importWithVirtualModule<T>(url: string, specifier: string, contents: string): Promise<T> {
	if (process.versions.bun) {
		const { plugin } = (globalThis as unknown as { Bun: BunPlugins }).Bun
		plugin({ name: specifier, setup: (build) => build.module(specifier, () => ({ contents, loader: 'js' })) })
		return (await import(url)) as T
	}
	const hooks = nodeModule.registerHooks({
		resolve: (requested, context, next) => (requested === specifier ? { url: `data:text/javascript,${encodeURIComponent(contents)}`, shortCircuit: true } : next(requested, context)),
	})
	try {
		return (await import(url)) as T
	} finally {
		hooks.deregister()
	}
}
