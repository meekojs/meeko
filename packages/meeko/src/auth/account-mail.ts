// The mails of the accounts service: what the application receives to send, its default texts, and
// the links. Links are built on the configured public origin, never on the `Host` of the request.

import type { AccountExtra, AccountRecord, PublicAccount } from './account-store'

import { escapeHtml } from '../core/server'
import { publicOriginOf } from '../server/runtime/env'
import { publicAccount } from './account-store'

const minuteMs = 60 * 1000
const hourMs = 60 * minuteMs
/** An error name or code too short and too plain to hold a token or an address, encoded or not. */
const errorNamePattern = /^[A-Za-z]{1,32}$/
const errorCodePattern = /^[A-Z][A-Z_]{0,31}$/
// Control characters, line separators included: a subject is one header line.
const controlCharacters = /[\p{Cc}\u2028\u2029]+/gu

/**
 * Por qué se envía un correo de cuenta: `verify-email` (enlace para verificar el correo),
 * `password-reset` (enlace para elegir otra contraseña), `password-changed` (aviso de que cambió) y
 * `account-exists` (alguien intentó registrar un correo que ya tiene cuenta; sólo con
 * `requireVerifiedEmail`, donde el alta no puede decirlo en su respuesta).
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountMailKind } from "@meekojs/meeko/auth";
 *
 * const tags: Record<AccountMailKind, string> = {
 *   "verify-email": "alta", "password-reset": "acceso", "password-changed": "seguridad", "account-exists": "seguridad",
 * };
 * ```
 */
export type AccountMailKind = 'verify-email' | 'password-reset' | 'password-changed' | 'account-exists'

/**
 * Un correo de cuenta listo para enviar: lo recibe la función `mail` de {@link createAccounts}.
 * `text`, `html` y `url` llevan el token del enlace: no los escriba en ningún registro.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountMailMessage } from "@meekojs/meeko/auth";
 *
 * declare const smtp: { sendMail(mail: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown> };
 * const mail = async ({ to, subject, text, html }: AccountMailMessage): Promise<void> => {
 *   await smtp.sendMail({ from: "Tienda <no-reply@example.com>", to, subject, text, html });
 * };
 * ```
 */
export interface AccountMailMessage {
	/** Por qué se envía. */
	readonly kind: AccountMailKind
	/** Destinatario: el correo guardado en la cuenta, nunca el que llegó en la petición. */
	readonly to: string
	/** Asunto, en una sola línea. */
	readonly subject: string
	/** Cuerpo en texto. */
	readonly text: string
	/** Cuerpo en HTML. */
	readonly html: string
	/** Enlace con el token, en los correos que lo llevan. */
	readonly url?: string | undefined
	/** Caducidad del enlace, en milisegundos desde la época. */
	readonly expiresAt?: number | undefined
	/** Idioma que devolvió la opción `locale`. */
	readonly locale?: string | undefined
}

/**
 * Lo que devuelve una plantilla de {@link AccountMailTemplates}.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountMailContent } from "@meekojs/meeko/auth";
 *
 * const content: AccountMailContent = { subject: "Tu contraseña ha cambiado", text: "Si no fuiste tú, escríbenos." };
 * ```
 */
export interface AccountMailContent {
	/** Asunto. Los saltos de línea se sustituyen por espacios. */
	readonly subject: string
	/** Cuerpo en texto. */
	readonly text: string
	/**
	 * Cuerpo en HTML, que se envía tal cual: escape con `escapeHtml` (`@meekojs/meeko/server`) todo
	 * dato de la cuenta. Sin él, se genera a partir de `text`, ya escapado y con el enlace.
	 */
	readonly html?: string | undefined
}

/**
 * Los datos de una plantilla de correo de cuenta.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountMailContent, AccountMailData } from "@meekojs/meeko/auth";
 *
 * const passwordChanged = ({ appName, account }: AccountMailData): AccountMailContent => ({
 *   subject: `Tu contraseña de ${appName} ha cambiado`,
 *   text: `Se cambió la contraseña de ${account.email}.`,
 * });
 * ```
 */
export interface AccountMailData<X extends AccountExtra = AccountExtra> {
	/** La cuenta, sin sus secretos. Sus campos propios los eligió quien se registró: puede no ser el dueño del correo. */
	readonly account: PublicAccount<X>
	/** Nombre de la aplicación: la opción `appName` o el host de `publicOrigin`. */
	readonly appName: string
	/** Idioma que devolvió la opción `locale`. */
	readonly locale: string | undefined
}

/**
 * Los datos de una plantilla de correo con enlace.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountLinkMailData, AccountMailContent } from "@meekojs/meeko/auth";
 *
 * const passwordReset = ({ appName, url }: AccountLinkMailData): AccountMailContent => ({
 *   subject: `Elige otra contraseña en ${appName}`,
 *   text: `Abre este enlace:\n\n${url}`,
 * });
 * ```
 */
export interface AccountLinkMailData<X extends AccountExtra = AccountExtra> extends AccountMailData<X> {
	/** El enlace, con el token. */
	readonly url: string
	/** Caducidad del enlace, en milisegundos desde la época. */
	readonly expiresAt: number
}

/**
 * Las plantillas propias de los correos de cuenta; la que falte usa el texto de Meeko, en español o,
 * si `locale` es de otro idioma, en inglés.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountMailTemplates } from "@meekojs/meeko/auth";
 *
 * const templates: AccountMailTemplates = {
 *   passwordReset: ({ url }) => ({ subject: "Elige otra contraseña", text: `Abre este enlace en los próximos 30 minutos:\n\n${url}` }),
 * };
 * ```
 */
export interface AccountMailTemplates<X extends AccountExtra = AccountExtra> {
	/** Correo `verify-email`. */
	readonly verifyEmail?: ((data: AccountLinkMailData<X>) => AccountMailContent | Promise<AccountMailContent>) | undefined
	/** Correo `password-reset`. */
	readonly passwordReset?: ((data: AccountLinkMailData<X>) => AccountMailContent | Promise<AccountMailContent>) | undefined
	/** Correo `password-changed`. */
	readonly passwordChanged?: ((data: AccountMailData<X>) => AccountMailContent | Promise<AccountMailContent>) | undefined
	/** Correo `account-exists`. */
	readonly accountExists?: ((data: AccountMailData<X>) => AccountMailContent | Promise<AccountMailContent>) | undefined
}

/**
 * Las páginas de los enlaces de los correos de cuenta: rutas de la aplicación que empiezan por `/`.
 * El token llega en `?token=`, así que el registro de accesos del proxy no debe guardar los parámetros
 * de esas páginas.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountLinkPaths } from "@meekojs/meeko/auth";
 *
 * const paths: AccountLinkPaths = { verifyEmail: "/cuenta/verificar", passwordReset: "/cuenta/contrasena" };
 * ```
 */
export interface AccountLinkPaths {
	/** Página que verifica el correo; `/verify-email` por defecto. */
	readonly verifyEmail?: string | undefined
	/** Página que restablece la contraseña; `/reset-password` por defecto. */
	readonly passwordReset?: string | undefined
}

/** What a mail with a link needs besides the account. @internal */
export interface AccountLink {
	readonly token: string
	readonly expiresAt: number
	readonly ttlMs: number
}

/** The options of the mailer, already on the options of the accounts service. @internal */
export interface AccountMailerOptions<X extends AccountExtra> {
	readonly publicOrigin: string | undefined
	readonly mail: (message: AccountMailMessage) => unknown
	readonly templates?: AccountMailTemplates<X> | undefined
	readonly paths?: AccountLinkPaths | undefined
	readonly appName?: string | undefined
}

/** Sends the mails of an account. A failure rejects with an error that carries no address or token. @internal */
export interface AccountMailer<X extends AccountExtra> {
	sendLink(kind: 'verify-email' | 'password-reset', account: AccountRecord<X>, link: AccountLink, locale: string | undefined): Promise<void>
	sendNotice(kind: 'password-changed' | 'account-exists', account: AccountRecord<X>, locale: string | undefined): Promise<void>
}

/** `30 minutos`, `24 horas`, `7 días`: the largest unit that says the duration exactly. */
function durationText(ms: number, language: string): string {
	const [value, unit] = ms % (24 * hourMs) === 0 && ms > 24 * hourMs ? [ms / (24 * hourMs), 'day'] : ms % hourMs === 0 ? [ms / hourMs, 'hour'] : [Math.max(1, Math.floor(ms / minuteMs)), 'minute']
	return new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).format(value)
}

interface DefaultTextData {
	readonly appName: string
	readonly email: string
	readonly url: string
	readonly duration: string
}

// The texts never include what the person who signed up wrote (such as a name): anyone can sign up
// with the address of another person, and that text would be theirs to send.
const defaultTexts: Readonly<Record<'es' | 'en', Readonly<Record<AccountMailKind, (data: DefaultTextData) => AccountMailContent>>>> = {
	es: {
		'verify-email': ({ appName, email, url, duration }) => ({
			subject: `Verifica tu correo en ${appName}`,
			text: `Confirma que ${email} es tu correo para usarlo en ${appName}:\n\n${url}\n\nEl enlace vale una sola vez y caduca en ${duration}. Te pediremos la contraseña de la cuenta: si no la conoces, restablécela.\n\nSi no creaste esta cuenta, ignora este correo.`,
		}),
		'password-reset': ({ appName, email, url, duration }) => ({
			subject: `Restablece tu contraseña de ${appName}`,
			text: `Recibimos una petición para cambiar la contraseña de ${email} en ${appName}. Elige una nueva aquí:\n\n${url}\n\nEl enlace vale una sola vez y caduca en ${duration}.\n\nSi no lo pediste, ignora este correo: tu contraseña no cambia.`,
		}),
		'password-changed': ({ appName, email }) => ({
			subject: `Tu contraseña de ${appName} ha cambiado`,
			text: `Se ha cambiado la contraseña de ${email} en ${appName} y se han cerrado las demás sesiones.\n\nSi no fuiste tú, restablece la contraseña cuanto antes desde la página de inicio de sesión.`,
		}),
		'account-exists': ({ appName, email }) => ({
			subject: `Ya tienes una cuenta en ${appName}`,
			text: `Alguien intentó crear una cuenta en ${appName} con ${email}, que ya tiene una.\n\nSi fuiste tú, inicia sesión o restablece la contraseña si no la recuerdas. Si no, ignora este correo: tu cuenta no ha cambiado.`,
		}),
	},
	en: {
		'verify-email': ({ appName, email, url, duration }) => ({
			subject: `Verify your email for ${appName}`,
			text: `Confirm that ${email} is your address to use it in ${appName}:\n\n${url}\n\nThe link works once and expires in ${duration}. We will ask for the password of the account: if you do not know it, reset it.\n\nIf you did not create this account, ignore this email.`,
		}),
		'password-reset': ({ appName, email, url, duration }) => ({
			subject: `Reset your ${appName} password`,
			text: `We received a request to change the password of ${email} in ${appName}. Choose a new one here:\n\n${url}\n\nThe link works once and expires in ${duration}.\n\nIf you did not ask for it, ignore this email: your password does not change.`,
		}),
		'password-changed': ({ appName, email }) => ({
			subject: `Your ${appName} password has changed`,
			text: `The password of ${email} in ${appName} was changed and the other sessions were closed.\n\nIf it was not you, reset the password as soon as possible from the sign-in page.`,
		}),
		'account-exists': ({ appName, email }) => ({
			subject: `You already have a ${appName} account`,
			text: `Someone tried to create an account in ${appName} with ${email}, which already has one.\n\nIf it was you, sign in, or reset the password if you do not remember it. If not, ignore this email: your account has not changed.`,
		}),
	},
}

/** The HTML of a text: everything escaped, a paragraph per block and the link as a link. */
function htmlOfText(text: string, url: string | undefined, language: string): string {
	const link = url === undefined ? undefined : escapeHtml(url)
	const paragraphs = text.split(/\n{2,}/).map((block) => {
		const escaped = escapeHtml(block).replaceAll('\n', '<br>')
		return `<p>${link === undefined ? escaped : escaped.replaceAll(link, () => `<a href="${link}">${link}</a>`)}</p>`
	})
	return `<!doctype html><html lang="${escapeHtml(language)}"><body style="font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere">${paragraphs.join('')}</body></html>`
}

/** The page of a link: a path of the application on its public origin, without a token yet. */
function linkPage(path: unknown, origin: string, label: string): string {
	const url = typeof path === 'string' && path.startsWith('/') ? new URL(path, origin) : undefined
	// `//evil.example` and `/\evil.example` start with a slash too.
	if (url?.origin !== origin) throw new TypeError(`createAccounts paths.${label} must be a path of the application, such as "/reset-password"`)
	return url.href
}

/** The code that a mail client puts in its error, such as `ECONNREFUSED` or `550`, when it is one. */
function failureCode(error: object): string | undefined {
	const { code, status } = error as { readonly code?: unknown; readonly status?: unknown }
	for (const value of [code, status]) {
		if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 99_999) return String(value)
		if (typeof value === 'string' && errorCodePattern.test(value)) return value
	}
	return undefined
}

/**
 * What went wrong, with nothing that the provider wrote: its message may hold the address or the link
 * in any encoding, and mail clients hang the whole request from their errors.
 */
function mailFailure(error: unknown, kind: AccountMailKind): Error {
	const name = error instanceof Error && errorNamePattern.test(error.name) ? error.name : 'Error'
	const code = error instanceof Error ? failureCode(error) : undefined
	return new Error(`Account mail "${kind}" failed: ${name}${code === undefined ? '' : ` (${code})`}`)
}

/**
 * The mailer of an accounts service.
 *
 * @throws {TypeError} Without a valid `publicOrigin`, or with a path outside the application.
 * @internal
 */
export function createAccountMailer<X extends AccountExtra>(options: AccountMailerOptions<X>): AccountMailer<X> {
	if (!options.publicOrigin) throw new TypeError('createAccounts needs publicOrigin to send mail, such as env.MEEKO_PUBLIC_ORIGIN: links are never built on the Host header')
	const origin = publicOriginOf(options.publicOrigin)
	const pages = {
		'verify-email': linkPage(options.paths?.verifyEmail ?? '/verify-email', origin, 'verifyEmail'),
		'password-reset': linkPage(options.paths?.passwordReset ?? '/reset-password', origin, 'passwordReset'),
	}
	const appName = options.appName ?? new URL(origin).host
	const templates = options.templates ?? {}

	async function send(kind: AccountMailKind, account: AccountRecord<X>, locale: string | undefined, custom: () => AccountMailContent | Promise<AccountMailContent> | undefined, link?: AccountLink & { readonly url: string }): Promise<void> {
		// Spanish is the language of Meeko's own texts; English serves everyone else.
		const language = locale === undefined || /^es\b/i.test(locale) ? 'es' : 'en'
		try {
			const own = await custom()
			const content = own ?? defaultTexts[language][kind]({ appName, email: account.email, url: link?.url ?? '', duration: link ? durationText(link.ttlMs, language) : '' })
			await options.mail({
				kind,
				to: account.email,
				subject: content.subject.replace(controlCharacters, ' ').trim(),
				text: content.text,
				html: content.html ?? htmlOfText(content.text, link?.url, own ? (locale ?? language) : language),
				...(link ? { url: link.url, expiresAt: link.expiresAt } : {}),
				...(locale === undefined ? {} : { locale }),
			})
		} catch (error) {
			throw mailFailure(error, kind)
		}
	}

	return {
		sendLink(kind, account, link, locale) {
			const url = new URL(pages[kind])
			url.searchParams.set('token', link.token)
			const template = kind === 'verify-email' ? templates.verifyEmail : templates.passwordReset
			return send(kind, account, locale, () => template?.({ account: publicAccount(account), appName, locale, url: url.href, expiresAt: link.expiresAt }), { ...link, url: url.href })
		},
		sendNotice(kind, account, locale) {
			const template = kind === 'password-changed' ? templates.passwordChanged : templates.accountExists
			return send(kind, account, locale, () => template?.({ account: publicAccount(account), appName, locale }))
		},
	}
}
