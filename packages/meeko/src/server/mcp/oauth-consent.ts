// The pages that a person sees while connecting an MCP client: the consent, which the application can
// draw its own way, and the errors that cannot go back to the client.

import type { RequestContext } from '../runtime/request-context'

import { escapeHtml } from '../../core/server'

/**
 * Lo que hay que enseñar a quien conecta un cliente MCP, para `renderConsent` de {@link mcpOAuthServer}.
 *
 * @typeParam User Usuario de la aplicación, el de `findUser`.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpConsent } from "@meekojs/meeko/server";
 *
 * const title = (consent: McpConsent): string => `${consent.clientName ?? "Una aplicación"} (${consent.redirectHost}) quiere acceder a tu cuenta`;
 * ```
 */
export interface McpConsent<User = unknown> {
	/** Nombre que declara el cliente, sin comprobar y sin escapar: quien registra un cliente elige el que quiere. */
	readonly clientName: string | undefined
	/** Host que recibirá el acceso. Es el único dato fiable del cliente: enséñalo siempre. */
	readonly redirectHost: string
	/** Scopes que se conceden, con su descripción. */
	readonly scopes: readonly { readonly name: string; readonly description: string }[]
	/** Usuario que ha iniciado sesión. */
	readonly user: User
	/** `action` del formulario, que se envía con `POST`. */
	readonly action: string
	/**
	 * Campos ocultos del formulario, incluido el token CSRF. El formulario añade `decision`, con `allow`
	 * para conceder el acceso; cualquier otro valor lo deniega.
	 */
	readonly fields: Readonly<Record<string, string>>
}

/**
 * Dibuja la página de consentimiento: el HTML completo del documento o una `Response`. Meeko añade las
 * cabeceras que impiden mostrarla dentro de otra página, guardarla en caché o enviar el formulario a
 * otro sitio. Escapa todo lo que insertes.
 *
 * @typeParam User Usuario de la aplicación, el de `findUser`.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpConsentRenderer } from "@meekojs/meeko/server";
 * import { escapeHtml } from "@meekojs/meeko/server";
 *
 * export const renderConsent: McpConsentRenderer = ({ action, fields, redirectHost }) => `<!doctype html>
 * <html lang="es"><title>Conectar</title><h1>Conectar con ${escapeHtml(redirectHost)}</h1>
 * <form method="post" action="${escapeHtml(action)}">
 * ${Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`).join("")}
 * <button name="decision" value="allow">Permitir</button> <button name="decision" value="deny">Cancelar</button>
 * </form></html>`;
 * ```
 */
export type McpConsentRenderer<User = unknown> = (consent: McpConsent<User>, context: RequestContext) => string | Response | Promise<string | Response>

const styles = `:root{color-scheme:light dark;font:1rem/1.5 system-ui,sans-serif}body{margin:0;min-height:100vh;display:grid;place-items:center;background:Canvas;color:CanvasText}main{box-sizing:border-box;width:min(100%,28rem);padding:1.5rem}h1{font-size:1.375rem;line-height:1.3;margin:0 0 1rem}p,li,h1{overflow-wrap:anywhere}ul{padding-left:1.25rem}form{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1.5rem}button{flex:1 1 8rem;min-height:2.75rem;padding:.5rem 1rem;font:inherit;font-weight:600;border:1px solid currentColor;border-radius:.5rem;background:Canvas;color:CanvasText;cursor:pointer}button[value=allow]{background:CanvasText;color:Canvas}button:focus-visible{outline:3px solid Highlight;outline-offset:2px}`

function documentHtml(title: string, body: string): string {
	return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>${styles}</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`
}

/** The consent page of an application that draws none. The client chooses its name: the host goes next to it. */
export function defaultConsent({ action, clientName, fields, redirectHost, scopes }: McpConsent): string {
	const name = clientName ?? redirectHost
	const permissions = scopes.length ? `<p>Podrá:</p><ul>${scopes.map(({ description }) => `<li>${escapeHtml(description)}</li>`).join('')}</ul>` : ''
	const hidden = Object.entries(fields)
		.map(([field, value]) => `<input type="hidden" name="${escapeHtml(field)}" value="${escapeHtml(value)}">`)
		.join('')
	return documentHtml(`¿Permitir que ${name} acceda a tu cuenta?`, `${permissions}<p>El acceso se enviará a <strong>${escapeHtml(redirectHost)}</strong>. Continúa sólo si has empezado tú esta conexión.</p><form method="post" action="${escapeHtml(action)}">${hidden}<button name="decision" value="deny">Cancelar</button><button name="decision" value="allow">Permitir</button></form>`)
}

/** A problem that the person has to know and the client must not receive. */
export function problemPage(title: string, text: string): string {
	return documentHtml(title, `<p>${escapeHtml(text)}</p>`)
}
