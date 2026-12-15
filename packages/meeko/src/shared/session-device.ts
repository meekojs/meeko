/**
 * Navegador y sistema de un `User-Agent`, por su nombre comercial. Falta la parte que no se reconoce.
 *
 * @since 2.2.0
 * @example
 * ```ts
 * import type { SessionDeviceLabel } from "@meekojs/meeko/framework";
 *
 * const device: SessionDeviceLabel = { browser: "Chrome", system: "Windows" };
 * ```
 */
export interface SessionDeviceLabel {
	/** Como `Chrome`, `Safari` o `Samsung Internet`. */
	readonly browser?: string
	/** Como `Windows`, `Android` o `iOS`. */
	readonly system?: string
}

/** In order: most browsers also claim to be Chrome or Safari, so the specific names go first. */
const browsers: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
	['Edge', /Edg(?:e|A|iOS)?\//],
	['Opera', /(?:OPR|OPT|OPiOS|Opera)[/ ]/],
	['Samsung Internet', /SamsungBrowser\//],
	['Firefox', /(?:Firefox|FxiOS)\//],
	['Chrome', /(?:Chrome|Chromium|CriOS)\//],
	['Safari', /Version\/.*Safari\//],
]

/** In order: Android also says Linux, and an iPhone says `like Mac OS X`. */
const systems: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
	['iOS', /iPhone|iPad|iPod/],
	['Android', /Android/],
	['Windows', /Windows/],
	['ChromeOS', /CrOS/],
	['macOS', /Macintosh/],
	['Linux', /Linux|X11/],
]

const match = (names: typeof browsers, userAgent: string): string | undefined => names.find(([, pattern]) => pattern.test(userAgent))?.[0]

/**
 * Nombre legible del dispositivo de una sesión a partir de su `userAgent`, en partes para que cada
 * aplicación las una en su idioma. Es sólo una ayuda para reconocerlo: el navegador puede mentir, y un
 * iPad en modo escritorio se presenta como macOS.
 *
 * @param userAgent El de `AuthSession` o `SessionInfo`.
 * @since 2.2.0
 * @example
 * ```ts
 * import { sessionDeviceLabel, type AuthSession } from "@meekojs/meeko/framework";
 *
 * export function label(session: AuthSession): string {
 *   const { browser, system } = sessionDeviceLabel(session.userAgent);
 *   return browser && system ? `${browser} en ${system}` : (browser ?? system ?? "Dispositivo desconocido");
 * }
 * ```
 */
export function sessionDeviceLabel(userAgent: string | undefined): SessionDeviceLabel {
	if (!userAgent) return {}
	const browser = match(browsers, userAgent)
	const system = match(systems, userAgent)
	return { ...(browser ? { browser } : {}), ...(system ? { system } : {}) }
}
