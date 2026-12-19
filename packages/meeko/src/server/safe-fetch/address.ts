type IPv4 = readonly [number, number, number, number]

/** IPv4 networks that are not on the Internet: `[address, prefix bits]`. */
const NON_PUBLIC_V4: readonly (readonly [IPv4, number])[] = [
	[[0, 0, 0, 0], 8], // "this network" and unspecified
	[[10, 0, 0, 0], 8], // private
	[[100, 64, 0, 0], 10], // CGNAT
	[[127, 0, 0, 0], 8], // loopback
	[[169, 254, 0, 0], 16], // link-local, includes 169.254.169.254 (cloud metadata)
	[[172, 16, 0, 0], 12], // private
	[[192, 0, 0, 0], 24], // IETF assignments
	[[192, 0, 2, 0], 24], // documentation
	[[192, 88, 99, 0], 24], // deprecated 6to4 relay
	[[192, 168, 0, 0], 16], // private
	[[198, 18, 0, 0], 15], // benchmarking
	[[198, 51, 100, 0], 24], // documentation
	[[203, 0, 113, 0], 24], // documentation
	[[224, 0, 0, 0], 4], // multicast
	[[240, 0, 0, 0], 4], // reserved and broadcast 255.255.255.255
]

/** One decimal octet without leading zeros: `0177` is octal 127 for `inet_aton`, so it is not accepted. */
const DECIMAL_OCTET = /^(?:0|[1-9]\d{0,2})$/

/** A zone index (`%eth0`, `%12`) with the characters `net.isIP` accepts. */
const ZONE = /^%[\da-z.:-]+$/i

/** The four octets of a dotted-decimal IPv4, or `undefined`. */
function parseIPv4(text: string): IPv4 | undefined {
	const parts = text.split('.')
	if (parts.length !== 4) return undefined
	const octets: number[] = []
	for (const part of parts) {
		if (!DECIMAL_OCTET.test(part)) return undefined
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

/** The eight 16-bit groups of an IPv6, with or without zone, or `undefined`. */
function parseIPv6(text: string): readonly number[] | undefined {
	if (!text.includes(':')) return undefined
	let source = text
	const zone = source.indexOf('%')
	if (zone !== -1) {
		if (!ZONE.test(source.slice(zone))) return undefined
		source = source.slice(0, zone)
	}
	// Embedded IPv4 tail (`::ffff:1.2.3.4`) becomes two groups.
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
	// IPv4-mapped (`::ffff:a.b.c.d`): the IPv4 decides.
	if (upperFiveZero && g5 === 0xff_ff) return isPublicV4(embeddedV4(g6, g7))
	// NAT64 (`64:ff9b::/96`): the embedded IPv4 decides.
	if (g0 === 0x00_64 && g1 === 0xff_9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return isPublicV4(embeddedV4(g6, g7))
	// 6to4 (`2002::/16`): the IPv4 sits in bits 16 to 48.
	if (g0 === 0x20_02) return isPublicV4(embeddedV4(g1, g2))
	// Only `2000::/3` is global unicast; the rest (`::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`…) is not.
	if ((g0 & 0xe0_00) !== 0x20_00) return false
	if (g0 === 0x20_01 && g1 < 0x02_00) return false // `2001::/23`: IETF assignments and Teredo
	if (g0 === 0x20_01 && g1 === 0x0d_b8) return false // documentation
	if (g0 === 0x3f_ff && g1 < 0x10_00) return false // documentation (`3fff::/20`)
	return true
}

/** `4` or `6` when `text` is an IP address, `0` otherwise; like `net.isIP` without importing Node. */
export function ipFamily(text: string): 0 | 4 | 6 {
	if (parseIPv4(text)) return 4
	return parseIPv6(text) ? 6 : 0
}

/**
 * Indica si `ip` es una dirección de Internet: ni privada, ni local, ni reservada. Equivale a
 * `ipaddress.ip_address(ip).is_global` de Python. Rechaza loopback, redes privadas, CGNAT
 * (`100.64.0.0/10`), link-local (incluida `169.254.169.254`, la de metadatos de la nube),
 * `fc00::/7`, `fe80::/10`, multicast, difusión, rangos de documentación y la dirección no
 * especificada; una IPv6 que incrusta una IPv4 (`::ffff:`, NAT64, 6to4) se juzga por la IPv4. Un
 * texto que no es una IP devuelve `false`. {@link safeFetch} la aplica a cada dirección a la que
 * resuelve un host.
 *
 * @param ip Dirección IPv4 en decimal con puntos o IPv6, con o sin zona (`fe80::1%eth0`).
 * @since 2.4.0
 * @example
 * ```ts
 * import { isPublicAddress } from "@meekojs/meeko/server";
 *
 * isPublicAddress("93.184.216.34"); // true
 * isPublicAddress("169.254.169.254"); // false
 * isPublicAddress("::ffff:127.0.0.1"); // false
 * ```
 */
export function isPublicAddress(ip: string): boolean {
	const v4 = parseIPv4(ip)
	if (v4) return isPublicV4(v4)
	const v6 = parseIPv6(ip)
	return v6 !== undefined && isPublicV6(v6)
}
