import { readdir } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'

import type { ApiEndpoint, ApiMethod, RpcEndpoint, ServerManifest, SocketEndpoint, TaskEndpoint } from '../runtime/discovery'

import { assertCallablePaths, assertClientSegments, clientKey, collisionKey, parts } from '../runtime/discovery'

async function files(directory: string): Promise<string[]> {
	let entries
	try {
		entries = await readdir(directory, { withFileTypes: true })
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
		throw error
	}
	const found: string[] = []
	for (const entry of entries) {
		if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
		const file = join(directory, entry.name)
		if (entry.isDirectory()) found.push(...(await files(file)))
		else if (entry.isFile() && /\.(?:ts|js|mts|mjs)$/.test(entry.name) && !/\.(?:test|spec|d)\.(?:ts|js|mts|mjs)$/.test(entry.name)) found.push(file)
	}
	return found.sort()
}

function rel(root: string, file: string): string {
	return relative(root, file)
		.split(sep)
		.join('/')
		.replace(/\.(?:ts|js|mts|mjs)$/, '')
}

function apiEndpoint(directory: string, file: string): ApiEndpoint {
	const path = rel(directory, file)
	const match = /^(.*)\.(get|post|put|patch|delete)$/.exec(path)
	if (!match) throw new Error(`El handler de API necesita el sufijo de su método (.get, .post, .put, .patch o .delete): ${file}`)
	const route = match[1]!.split('/')
	if (route.at(-1) === 'index') route.pop()
	if (route.length === 0) throw new Error(`Un handler de API no puede atender /api porque no tendría clave en el cliente generado: ${file}`)
	const pathname = `/api${route.length ? `/${route.join('/')}` : ''}`
	parts(pathname)
	return { kind: 'api', file, pathname, method: match[2]!.toUpperCase() as ApiMethod, clientKey: clientKey(pathname.slice(4)) }
}

function rpcEndpoint(directory: string, file: string): RpcEndpoint {
	const path = rel(directory, file)
	const route = path.split('/')
	if (route.some((part) => !/^[A-Za-z_$][\w$]*$/.test(part))) throw new Error(`Nombre de procedimiento RPC no válido: ${file}`)
	const id = route.join('.')
	return { kind: 'rpc', file, id, pathname: `/_meeko/rpc/${route.join('/')}` }
}

/**
 * Descubre de forma estática los endpoints de `server/api`, los procedimientos de `server/rpc`,
 * los canales de `server/socket` y, desde `2.0`, las tareas de `server/tasks`, para el build y el
 * desarrollo. No ejecuta ningún módulo. Desde `2.4`, con `layers`, también los de esas carpetas,
 * que comparten espacio de nombres con los del proyecto: una colisión entre fuentes falla igual.
 *
 * @param projectRoot Carpeta del proyecto.
 * @param options `layers`: carpetas de los layers cuyo `server/` también se descubre.
 * @returns El manifiesto del servidor, con rutas de archivo absolutas.
 * @throws {Error} Si un nombre de archivo no es válido o dos endpoints, procedimientos, canales o tareas colisionan.
 * @example
 * ```ts
 * import { discoverServerManifest } from "@meekojs/meeko/build";
 *
 * const manifest = await discoverServerManifest(process.cwd());
 * console.log(manifest.api.map((endpoint) => `${endpoint.method} ${endpoint.pathname}`));
 * ```
 * @see https://meekojs.com/docs/framework#api-y-rpc
 */
export async function discoverServerManifest(projectRoot: string, options: { readonly layers?: readonly string[] } = {}): Promise<ServerManifest> {
	const api: ApiEndpoint[] = []
	const rpc: RpcEndpoint[] = []
	const socket: SocketEndpoint[] = []
	const tasks = new Map<string, TaskEndpoint>()
	for (const source of [projectRoot, ...(options.layers ?? [])]) {
		const root = resolve(source, 'server')
		const apiRoot = join(root, 'api')
		const rpcRoot = join(root, 'rpc')
		const socketRoot = join(root, 'socket')
		const tasksRoot = join(root, 'tasks')
		api.push(...(await files(apiRoot)).map((file) => apiEndpoint(apiRoot, file)))
		rpc.push(...(await files(rpcRoot)).map((file) => rpcEndpoint(rpcRoot, file)))
		for (const file of await files(socketRoot)) {
			const name = rel(socketRoot, file)
			if (!/^[A-Za-z_$][\w$-]*$/.test(name)) throw new Error(`Nombre de canal Socket no válido en ${file}; usa un único archivo con nombre`)
			socket.push({ kind: 'socket', file, name, pathname: `/_meeko/socket/${name}` })
		}
		for (const file of await files(tasksRoot)) {
			const name = rel(tasksRoot, file)
			if (!/^[A-Za-z_$][\w$-]*$/.test(name)) throw new Error(`Nombre de tarea no válido en ${file}; usa un único archivo con nombre`)
			const previous = tasks.get(name)
			if (previous) throw new Error(`Colisión de tareas: ${previous.file} y ${file} resuelven las dos a ${name}`)
			tasks.set(name, { kind: 'task', file, name })
		}
	}
	const socketNames = new Map<string, string>()
	for (const endpoint of socket) {
		const previous = socketNames.get(endpoint.name)
		if (previous) throw new Error(`Colisión de canales Socket: ${previous} y ${endpoint.file} resuelven los dos a ${endpoint.name}`)
		socketNames.set(endpoint.name, endpoint.file)
	}
	const paths = new Map<string, string>()
	for (const endpoint of api) {
		const pathKey = `${endpoint.method} ${collisionKey(endpoint.pathname)}`
		const previous = paths.get(pathKey)
		if (previous) throw new Error(`Colisión de rutas de API: ${previous} y ${endpoint.file} resuelven los dos a ${pathKey}`)
		paths.set(pathKey, endpoint.file)
	}
	assertClientSegments(api)
	assertCallablePaths(
		api.map((endpoint) => ({ file: endpoint.file, path: `${endpoint.clientKey}.${endpoint.method.toLowerCase()}` })),
		'Colisión de nombres del cliente de API',
	)
	assertCallablePaths(
		rpc.map((endpoint) => ({ file: endpoint.file, path: endpoint.id })),
		'Colisión de procedimientos RPC',
	)
	return Object.freeze({ api: Object.freeze(api), rpc: Object.freeze(rpc), socket: Object.freeze(socket), ...(tasks.size ? { tasks: Object.freeze([...tasks.values()]) } : {}) })
}
