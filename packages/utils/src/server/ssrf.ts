import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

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

type IPv4 = readonly [number, number, number, number]

/** Redes IPv4 que no son de Internet: `[dirección, bits de prefijo]`. */
const NON_PUBLIC_V4: readonly (readonly [IPv4, number])[] = [
	[[0, 0, 0, 0], 8], // «esta red» y no especificada
	[[10, 0, 0, 0], 8], // privada
	[[100, 64, 0, 0], 10], // CGNAT
	[[127, 0, 0, 0], 8], // loopback
	[[169, 254, 0, 0], 16], // link-local, incluye 169.254.169.254 (metadatos de la nube)
	[[172, 16, 0, 0], 12], // privada
	[[192, 0, 0, 0], 24], // asignaciones del IETF
	[[192, 0, 2, 0], 24], // documentación
	[[192, 88, 99, 0], 24], // retransmisión 6to4 obsoleta
	[[192, 168, 0, 0], 16], // privada
	[[198, 18, 0, 0], 15], // pruebas de rendimiento
	[[198, 51, 100, 0], 24], // documentación
	[[203, 0, 113, 0], 24], // documentación
	[[224, 0, 0, 0], 4], // multicast
	[[240, 0, 0, 0], 4], // reservada y difusión 255.255.255.255
]

function parseIPv4(text: string): IPv4 | undefined {
	const parts = text.split('.')
	if (parts.length !== 4) return undefined
	const octets: number[] = []
	for (const part of parts) {
		if (!/^\d{1,3}$/.test(part)) return undefined
		const value = Number(part)
		if (value > 255) return undefined
		octets.push(value)
	}
	return octets as unknown as IPv4
}

function ipv4ToNumber([a, b, c, d]: IPv4): number {
	return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

function isPublicV4(address: IPv4): boolean {
	const value = ipv4ToNumber(address)
	return !NON_PUBLIC_V4.some(([network, bits]) => {
		const mask = (0xff_ff_ff_ff << (32 - bits)) >>> 0
		return (value & mask) === (ipv4ToNumber(network) & mask)
	})
}

/** Los ocho grupos de 16 bits de una IPv6, o `undefined` si el texto no es válida. */
function parseIPv6(text: string): readonly number[] | undefined {
	let source = text
	const zone = source.indexOf('%')
	if (zone !== -1) source = source.slice(0, zone)
	// Cola IPv4 incrustada (`::ffff:1.2.3.4`): pasa a dos grupos.
	if (source.includes('.')) {
		const lastColon = source.lastIndexOf(':')
		const v4 = parseIPv4(source.slice(lastColon + 1))
		if (!v4) return undefined
		const hex = (high: number, low: number) => ((high << 8) | low).toString(16)
		source = `${source.slice(0, lastColon + 1)}${hex(v4[0], v4[1])}:${hex(v4[2], v4[3])}`
	}
	const halves = source.split('::')
	if (halves.length > 2) return undefined
	const toGroups = (half: string) => (half === '' ? [] : half.split(':'))
	const head = toGroups(halves[0] ?? '')
	const tail = halves.length === 2 ? toGroups(halves[1] ?? '') : []
	const missing = 8 - head.length - tail.length
	if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined
	const fill = Array.from({ length: halves.length === 2 ? missing : 0 }, () => '0')
	const values = [...head, ...fill, ...tail].map((group) => (/^[\da-f]{1,4}$/i.test(group) ? Number.parseInt(group, 16) : Number.NaN))
	return values.some(Number.isNaN) ? undefined : values
}

function embeddedV4(high: number, low: number): IPv4 {
	return [high >> 8, high & 0xff, low >> 8, low & 0xff]
}

function isPublicV6(groups: readonly number[]): boolean {
	const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups
	const upperFiveZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0
	// IPv4 mapeada (`::ffff:a.b.c.d`): manda la IPv4.
	if (upperFiveZero && g5 === 0xff_ff) return isPublicV4(embeddedV4(g6, g7))
	// NAT64 (`64:ff9b::/96`): manda la IPv4 incrustada.
	if (g0 === 0x00_64 && g1 === 0xff_9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return isPublicV4(embeddedV4(g6, g7))
	// 6to4 (`2002::/16`): la IPv4 va en los bits 16 a 48.
	if (g0 === 0x20_02) return isPublicV4(embeddedV4(g1, g2))
	// Sólo `2000::/3` es unicast global; el resto (`::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`…) no.
	if ((g0 & 0xe0_00) !== 0x20_00) return false
	if (g0 === 0x20_01 && g1 < 0x02_00) return false // `2001::/23`: asignaciones del IETF y Teredo
	if (g0 === 0x20_01 && g1 === 0x0d_b8) return false // documentación
	if (g0 === 0x3f_ff && g1 < 0x10_00) return false // documentación (`3fff::/20`)
	return true
}

/**
 * Indica si `ip` es una dirección de Internet: ni privada, ni local, ni reservada. Equivale a
 * `ipaddress.ip_address(ip).is_global` de Python. Rechaza loopback, redes privadas, CGNAT
 * (`100.64.0.0/10`), link-local (incluida `169.254.169.254`), `fc00::/7`, `fe80::/10`, multicast,
 * difusión, rangos de documentación y la dirección no especificada; una IPv6 que incrusta una IPv4
 * (`::ffff:`, NAT64, 6to4) se juzga por la IPv4. Un texto que no es una IP devuelve `false`.
 *
 * @since 1.18.0
 * @example
 * isPublicAddress('93.184.216.34') // true
 * isPublicAddress('169.254.169.254') // false
 */
export function isPublicAddress(ip: string): boolean {
	const family = isIP(ip)
	if (family === 4) {
		const address = parseIPv4(ip)
		return address !== undefined && isPublicV4(address)
	}
	if (family === 6) {
		const groups = parseIPv6(ip)
		return groups !== undefined && isPublicV6(groups)
	}
	return false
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
