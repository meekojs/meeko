import { isLocalHostname, requestHostname } from './dev-server-logs'

/**
 * The hostname under which a browser opened the page by `http:` outside its own machine, or
 * `undefined` when it accepts `Secure` cookies there: `localhost` and any `https:` address. This
 * server only sees `http:`, also behind a proxy or a tunnel that terminates TLS, so what the browser
 * sends decides: `Sec-Fetch-*` goes only to those trustworthy addresses.
 */
function insecureHostname(request: Request): string | undefined {
	const { headers } = request
	if (headers.has('sec-fetch-site') || headers.get('origin')?.startsWith('https:') || /^https\b/i.test(headers.get('x-forwarded-proto') ?? '')) return undefined
	const hostname = requestHostname(request)
	return hostname === undefined || isLocalHostname(hostname) ? undefined : hostname
}

/**
 * The warning of a response that writes a `Secure` cookie which the browser drops in silence: a
 * sign-in that seems to work and leaves nobody signed in. It names the cookie, never its value.
 */
export function droppedSecureCookieMessage(request: Request, response: Response): string | undefined {
	// Dropping the removal of a cookie that never arrived changes nothing.
	const cookie = response.headers.getSetCookie().find((header) => /;\s*secure\s*(?:;|$)/i.test(header) && !/;\s*max-age=0\s*(?:;|$)/i.test(header))
	const hostname = cookie === undefined ? undefined : insecureHostname(request)
	if (hostname === undefined) return undefined
	const name = JSON.stringify(cookie!.slice(0, cookie!.indexOf('=')))
	return `[meeko] La cookie ${name} lleva Secure y la página se abrió por http en ${JSON.stringify(hostname)}: el navegador la descarta sin avisar y, si es la de sesión, nadie queda identificado. Abra meeko dev por https o en localhost, o quítele Secure sólo en desarrollo: secure: production en SessionManager, con el production que recibe defineServerRuntime, o secure: false en la cookie propia.`
}
