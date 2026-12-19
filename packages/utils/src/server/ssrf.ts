import { isPublicAddress } from '@meekojs/meeko/server'
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

// La clasificación de direcciones es la del núcleo, la misma que aplica `safeFetch`: una sola lista de rangos.
export { isPublicAddress }

/** Protocolos que {@link publicUrlProblem} acepta si no se indican otros. */
export const DEFAULT_PUBLIC_URL_PROTOCOLS: readonly string[] = ['https:']

/** Resuelve un nombre de host a todas sus direcciones IP. */
export type HostLookup = (host: string) => Promise<readonly string[]>

/** Opciones de {@link publicUrlProblem}. */
export interface PublicUrlOptions {
	/** Resolutor de nombres; se sustituye en las pruebas. Por defecto `dns.lookup` con `all: true`. */
	lookup?: HostLookup
	/** Protocolos permitidos, con los dos puntos finales (`'https:'`). Por defecto sólo HTTPS. */
	protocols?: readonly string[]
}

async function resolveAll(host: string): Promise<readonly string[]> {
	const results = await dnsLookup(host, { all: true })
	return results.map((result) => result.address)
}

/**
 * Devuelve el motivo para no llamar a una URL que dio un tercero, o `null` si es segura de llamar.
 * Exige un protocolo permitido (por defecto sólo HTTPS), ninguna credencial en la URL y que **todas**
 * las IP a las que resuelve el host sean públicas ({@link isPublicAddress}). Si el host es una IP
 * literal, no resuelve nada.
 *
 * Resolver antes de conectar deja una ventana de carrera (DNS rebinding): para cerrarla, quien
 * llama debe conectar a la IP ya comprobada o repetir la comprobación en cada redirección.
 *
 * @since 1.18.0
 * @example
 * const problem = await publicUrlProblem(body.callbackUrl)
 * if (problem) throw new ApiError('INVALID_CALLBACK', 422, problem)
 */
export async function publicUrlProblem(url: string, options: PublicUrlOptions = {}): Promise<null | string> {
	const { lookup = resolveAll, protocols = DEFAULT_PUBLIC_URL_PROTOCOLS } = options
	let parsed: URL
	try {
		parsed = new URL(url)
	} catch {
		return 'La URL no es válida.'
	}
	if (!protocols.includes(parsed.protocol)) return `El protocolo ${parsed.protocol} no está permitido.`
	if (parsed.username || parsed.password) return 'La URL no puede llevar credenciales.'

	const host = parsed.hostname.startsWith('[') ? parsed.hostname.slice(1, -1) : parsed.hostname
	if (host === '') return 'La URL no tiene host.'
	if (isIP(host) !== 0) return isPublicAddress(host) ? null : 'La URL apunta a una dirección que no es pública.'

	let addresses: readonly string[]
	try {
		addresses = await lookup(host)
	} catch {
		return 'No se pudo resolver el host de la URL.'
	}
	if (addresses.length === 0) return 'No se pudo resolver el host de la URL.'
	return addresses.every(isPublicAddress) ? null : 'La URL resuelve a una dirección que no es pública.'
}
