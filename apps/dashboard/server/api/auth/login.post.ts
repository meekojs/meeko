import { verifyPassword } from '@meekojs/meeko/password'
import { ApiError, defineApiRoute } from '@meekojs/meeko/server'
import { createHash, timingSafeEqual } from 'node:crypto'

import { loginInput, loginResult } from '../../../shared/schemas/auth'
import { authConfig, safeNext } from '../../dashboard/auth'

// The limit per client IP is declared on the route, because Meeko counts it before reading the
// body (also for the native form) and after the Origin check. MEEKO_TRUST_PROXY=cloudflare makes
// the IP the visitor's behind Cloudflare, the tunnel and Traefik (docs/deploy-meekojs.md, «IP del
// cliente»). The same variables as `server/runtime.ts`.
const { ipLimit, windowMs } = authConfig(process.env)

const digest = (text: string) => createHash('sha256').update(text).digest()

/** Compares two user names in constant time. */
function sameUser(given: string, expected: string): boolean {
	return timingSafeEqual(digest(given), digest(expected))
}

// The administrator login. `LoginGuard` of `@meekojs/meeko/auth` (created in `server/runtime.ts`)
// checks the credentials first, for any name, and then counts: a failure is always
// `401 INVALID_CREDENTIALS`, whatever failed, after the same time, and its counters refuse with
// `429` (and `Retry-After`) only the client that failed too often, never the right password from
// another IP. With JavaScript the page sends JSON; without it, the native form gets `303` to
// `next` or back to the login page with the error, which `useForm({ action: '/api/auth/login' })`
// paints.
export default defineApiRoute({
	auth: 'public',
	body: loginInput,
	response: loginResult,
	// The default since 1.8, explicit: another site cannot log the browser into an account (login CSRF).
	origin: 'required',
	rateLimit: { limit: ipLimit, window: windowMs },
	form: { redirect: (result) => result.next, echo: ['username'] },
	handler: async ({ body, context }) => {
		const { config, login } = context.services.auth
		const admin = await login.attempt(context, body.username, async () => {
			const account = config.admin
			// Only in development: production does not start without an account.
			if (!account) throw new ApiError('LOGIN_NOT_CONFIGURED', 503, 'ADMIN_USERNAME or ADMIN_PASSWORD_HASH is not set')
			// The password is always checked, for any name, before the counters decide. The name is
			// compared as it was typed, not as the guard normalizes it for its counters.
			const valid = await verifyPassword(body.password, account.passwordHash)
			return sameUser(body.username, account.username) && valid ? account : undefined
		})
		// A new ID and CSRF token; a session the browser already had is replaced atomically. The
		// user name owns the session, so the core can list and revoke the sessions of the account.
		await context.session.create({ user: admin.username }, { subject: admin.username })
		return { next: safeNext(body.next) }
	},
})
