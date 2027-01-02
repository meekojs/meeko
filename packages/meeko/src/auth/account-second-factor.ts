// The second factor of the accounts service: TOTP with its setup, the recovery codes, and the step
// between the password and the session. The codes are checked by `totp.ts` and `recovery-codes.ts`,
// and the attempts are counted by a `LoginGuard`; this module keeps the state and its order.

import type { AccountExtra, AccountPatch, AccountRecord, AccountStore, PublicAccount } from './account-store'
import type { AccountCredentials, Accounts, AccountsContext } from './accounts'
import type { LoginGuard } from './login-guard'

import { ApiError } from '../server/errors'
import { createWaitingSession, hasWaitingSession, readWaitingSession, type WaitingSessionHandle } from '../server/runtime/waiting-session'
import { secretBox } from './primitives/secret-box'
import { sha256Base64Url } from './primitives/secure-bytes'
import { generateRecoveryCodes, verifyRecoveryCode } from './recovery-codes'
import { generateTotpSecret, totpUri, verifyTotp } from './totp'

/** How long a person has to write the code after the password. */
const waitingTtlMs = 10 * 60 * 1000
/** Tries of a write that another request of the same account got ahead of. */
const maxWriteTries = 3
/** `totpUri` takes up to 200 UTF-16 units: these many code points always fit. */
const maxLabelLength = 100

/**
 * La verificación en dos pasos de {@link createAccounts}. Antes de configurarla:
 *
 * - Actualice a Meeko 2.19 todas las instancias y aplicaciones que comparten el almacén y la cookie de
 *   sesión. Una versión anterior lee la sesión que espera el código como una completa: pasa en un
 *   despliegue gradual o al volver atrás.
 * - Póngala en todos los servicios de cuentas sobre la misma tabla. Uno sin `totp` deja entrar sólo con
 *   la contraseña, también a quien activó el segundo factor: quitar la opción lo desactiva para todos.
 * - No cree una sesión de invitado en cada petición sin `context.session.current`, por ejemplo en un
 *   middleware: sustituye a la sesión que espera el código, y nadie con segundo factor podría entrar.
 *   Créela sólo cuando haga falta, como al guardar algo, y nunca en las rutas del inicio de sesión.
 *
 * @since 2.19.0
 * @example
 * ```ts
 * import type { AccountTotpOptions } from "@meekojs/meeko/auth";
 *
 * const totp: AccountTotpOptions = { issuer: "Mi app", encryptionKey: process.env.MEEKO_AUTH_SECRET_KEY };
 * ```
 */
export interface AccountTotpOptions {
	/** Nombre del servicio que verá la persona en su aplicación de autenticación, sin `:`; de 1 a 100 caracteres. */
	readonly issuer: string
	/**
	 * Clave que cifra los secretos TOTP (AES-256-GCM) antes de guardarlos: 32 bytes aleatorios en base64
	 * o base64url, como los de `openssl rand -base64 32`, en una variable de entorno y nunca en la base
	 * de datos. Sin ella, o con otra forma, `createAccounts` falla al arrancar. Si se pierde o cambia,
	 * los secretos guardados no se pueden leer: sólo se entra con un código de recuperación.
	 */
	readonly encryptionKey: string | undefined
	/** Reloj en milisegundos desde la época; `Date.now` por defecto. Para pruebas. */
	readonly now?: (() => number) | undefined
}

/**
 * Las opciones que añaden la verificación en dos pasos a {@link createAccounts}.
 *
 * @since 2.19.0
 * @example
 * ```ts
 * import { LoginGuard } from "@meekojs/meeko/auth";
 * import type { SecondFactorOptions } from "@meekojs/meeko/auth";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * const options: SecondFactorOptions = {
 *   totp: { issuer: "Mi app", encryptionKey: process.env.MEEKO_AUTH_SECRET_KEY },
 *   mfaGuard: new LoginGuard({ counter: sessions, namespace: "mfa", limit: 5, maxAttempts: 10, window: "1h" }),
 * };
 * ```
 */
export interface SecondFactorOptions {
	/** El emisor y la clave de los secretos TOTP. Lea antes los avisos de {@link AccountTotpOptions}. */
	readonly totp: AccountTotpOptions
	/**
	 * Guarda de los códigos, TOTP y de recuperación, por cuenta. Exige `maxAttempts`, el máximo desde
	 * cualquier IP: sin él, una red de muchas IP adivinaría un código de 6 dígitos. Póngale un
	 * `namespace` propio, como `"mfa"`. Cuenta también los códigos correctos.
	 */
	readonly mfaGuard: LoginGuard
}

/** @internal The options `O` of a service, with the ones of the second factor. */
export type WithSecondFactor<O> = Omit<O, keyof SecondFactorOptions> & SecondFactorOptions

/**
 * Un código del segundo factor: el de la aplicación de autenticación o uno de recuperación.
 *
 * @since 2.19.0
 * @example
 * ```ts
 * import type { SecondFactorCode } from "@meekojs/meeko/auth";
 *
 * const input: SecondFactorCode = { code: "123 456" };
 * ```
 */
export interface SecondFactorCode {
	/** El código tal como se escribió. */
	readonly code: string
}

/**
 * La reautenticación que piden los cambios del segundo factor: la contraseña y un código.
 *
 * @since 2.19.0
 * @example
 * ```ts
 * import type { SecondFactorProof } from "@meekojs/meeko/auth";
 *
 * const input: SecondFactorProof = { password: "correct horse battery staple", code: "123 456" };
 * ```
 */
export interface SecondFactorProof extends SecondFactorCode {
	/** La contraseña de la cuenta. */
	readonly password: string
}

/**
 * Los flujos que añade {@link SecondFactorOptions} al servicio de {@link createAccounts}. Un código o
 * una contraseña incorrectos responden `401 INVALID_CREDENTIALS`, y demasiados intentos, `429`.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @typeParam D Los datos de la sesión.
 * @since 2.19.0
 * @example
 * ```ts
 * import type { AccountsContext, SecondFactorFlows } from "@meekojs/meeko/auth";
 *
 * declare const accounts: SecondFactorFlows;
 * declare const context: AccountsContext<{ user: string }>;
 * const result = await accounts.login(context, { email: "ada@example.com", password: "correct horse battery staple" });
 * const destination = "next" in result ? "/login/code" : "/";
 * ```
 */
export interface SecondFactorFlows<X extends AccountExtra = AccountExtra, D = { user: string }> {
	/**
	 * Como {@link Accounts.login}, pero una cuenta con el segundo factor activo no queda dentro:
	 * devuelve `{ next: "mfa" }` y deja una sesión en espera de 10 minutos, que sólo sirve para
	 * `verifySecondFactor`. Esa sesión no existe para el resto de la aplicación: `context.session.current`
	 * es `undefined`, así que no pasa `auth: "required"`, `requireUser` ni ninguna comprobación propia.
	 * Que la cuenta tiene segundo factor sólo lo sabe quien acertó la contraseña.
	 * @throws {ApiError} `INVALID_CREDENTIALS` (`401`) o `RATE_LIMITED` (`429`, con `Retry-After`).
	 */
	login(context: AccountsContext<D>, input: AccountCredentials): Promise<{ readonly account: PublicAccount<X> } | { readonly next: 'mfa' }>
	/**
	 * Termina el inicio de sesión con un código TOTP o de recuperación y sustituye la sesión en espera
	 * por una completa, con otro ID y otro token CSRF. Cada código vale una vez, también entre peticiones
	 * simultáneas. `recoveryCodesLeft` dice cuántos códigos de recuperación quedan, para avisar cuando se
	 * acaban. La sesión en espera deja de valer si la cuenta se desactiva, cambia de contraseña o quita el
	 * segundo factor, o si otra petición del mismo navegador la sustituye.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`) sin una sesión en espera: hay que empezar por la contraseña; `INVALID_CREDENTIALS` (`401`), `RATE_LIMITED` (`429`) o `CONFLICT` (`409`) si la cuenta no deja de cambiar a la vez.
	 */
	verifySecondFactor(context: AccountsContext<D>, input: SecondFactorCode): Promise<{ readonly account: PublicAccount<X>; readonly recoveryCodesLeft: number }>
	/**
	 * Crea un secreto TOTP pendiente para la cuenta de la sesión y lo devuelve con su `uri` para el código
	 * QR. No activa nada hasta `confirmTotpSetup`, y repetirlo sustituye al pendiente. Pide la contraseña:
	 * sin ella, quien encuentre una sesión abierta pondría su propio segundo factor y dejaría fuera al
	 * dueño. Una cuenta sin contraseña nunca coincide. Muestre el secreto sólo a la persona.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`), `SESSION_SUBJECT_REQUIRED` (`409`), `INVALID_CREDENTIALS` (`401`), `RATE_LIMITED` (`429`) o `CONFLICT` (`409`) si la cuenta cambió a la vez.
	 */
	beginTotpSetup(context: AccountsContext<D>, input: { readonly password: string }): Promise<{ readonly secret: string; readonly uri: string } | { readonly error: 'already-enabled' }>
	/**
	 * Activa el secreto pendiente con un código suyo y devuelve los códigos de recuperación, que no se
	 * pueden volver a leer. Ese código ya no sirve para entrar. Después cierra las demás sesiones de la
	 * cuenta, abiertas sólo con la contraseña, y rota la de la petición: si eso falla, el error llega con
	 * el segundo factor ya activo, y los códigos se piden con `regenerateRecoveryCodes`.
	 * @throws {ApiError} Como `beginTotpSetup`.
	 */
	confirmTotpSetup(context: AccountsContext<D>, input: SecondFactorCode): Promise<{ readonly recoveryCodes: readonly string[] } | { readonly error: 'already-enabled' | 'not-started' }>
	/**
	 * Cambia los códigos de recuperación por otros, que se muestran una vez; los anteriores dejan de
	 * valer. Pide la contraseña y un código.
	 * @throws {ApiError} Como `beginTotpSetup`.
	 */
	regenerateRecoveryCodes(context: AccountsContext<D>, input: SecondFactorProof): Promise<{ readonly recoveryCodes: readonly string[] } | { readonly error: 'not-enabled' }>
	/**
	 * Quita el segundo factor y borra el secreto y los códigos de recuperación. Pide la contraseña y un
	 * código; quien perdió el teléfono usa uno de recuperación.
	 * @throws {ApiError} Como `beginTotpSetup`.
	 */
	disableTotp(context: AccountsContext<D>, input: SecondFactorProof): Promise<{ readonly account: PublicAccount<X> } | { readonly error: 'not-enabled' }>
}

/**
 * El servicio que devuelve {@link createAccounts} con `totp`: el de siempre, con los flujos del
 * segundo factor y un `login` que puede pedirlo.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @typeParam D Los datos de la sesión.
 * @typeParam S El servicio sin segundo factor: {@link Accounts}, o `VerifiedAccounts` con `requireVerifiedEmail`.
 * @since 2.19.0
 * @example
 * ```ts
 * import type { SecondFactorAccounts } from "@meekojs/meeko/auth";
 *
 * declare const accounts: SecondFactorAccounts;
 * declare const context: import("@meekojs/meeko/auth").AccountsContext<{ user: string }>;
 * const { recoveryCodesLeft } = await accounts.verifySecondFactor(context, { code: "123456" });
 * ```
 */
export type SecondFactorAccounts<X extends AccountExtra = AccountExtra, D = { user: string }, S = Accounts<X, D>> = Omit<S, 'login'> & SecondFactorFlows<X, D>

/** What the flows need from the accounts service. */
export interface SecondFactorHost<X extends AccountExtra, D> {
	readonly store: AccountStore<X>
	/** The account whose email and password match, throttled, with the hash that it has now. */
	readonly checkCredentials: (context: AccountsContext<D>, input: AccountCredentials) => Promise<{ readonly account: AccountRecord<X>; readonly passwordHash: string | null }>
	/** Opens the session, unless the account stopped being the one that was checked. */
	readonly openSession: (context: AccountsContext<D>, account: AccountRecord<X>, passwordHash: string | null, stillValid?: (latest: AccountRecord<X>) => boolean) => Promise<PublicAccount<X>>
	/** The active account of the session of the request. */
	readonly currentAccount: (context: AccountsContext<D>) => Promise<AccountRecord<X>>
	/** Checks the password of an account, throttled. */
	readonly provePassword: (context: AccountsContext<D>, account: AccountRecord<X>, password: unknown) => Promise<void>
	readonly publicAccount: (account: AccountRecord<X>) => PublicAccount<X>
}

/** What a waiting session knows: whose it is and which password was checked. */
interface Waiting {
	readonly account: string
	readonly password: string
}

/** Names the password that was checked without putting its hash in the session store. */
function passwordMark(account: string, passwordHash: string | null): Promise<string> {
	return sha256Base64Url(`meeko:waiting-password:v1:${account}:${passwordHash ?? ''}`)
}

function waitingHandle(context: Pick<AccountsContext, 'session'>): WaitingSessionHandle {
	const session = context.session as unknown as Partial<WaitingSessionHandle>
	if (typeof session?.[readWaitingSession] !== 'function') throw new TypeError('The second factor of createAccounts needs the session of the request: pass the RequestContext')
	return session as WaitingSessionHandle
}

function waitingOf(context: Pick<AccountsContext, 'session'>): Waiting | undefined {
	const waiting = waitingHandle(context)[readWaitingSession]() as Partial<Waiting> | undefined
	return typeof waiting?.account === 'string' && typeof waiting.password === 'string' ? (waiting as Waiting) : undefined
}

/** The email as `totpUri` takes it: a label for the person, not an identifier. */
function accountLabel(email: string): string {
	return Array.from(email.replace(/[:\u0000-\u001f\u007f-\u009f]/g, '_'))
		.slice(0, maxLabelLength)
		.join('')
}

/** The flows of the second factor over the pieces of the accounts service. */
export function secondFactorFlows<X extends AccountExtra, D>(options: { readonly [K in keyof SecondFactorOptions]: SecondFactorOptions[K] | undefined }, host: SecondFactorHost<X, D>): SecondFactorFlows<X, D> {
	const { store, checkCredentials, openSession, currentAccount, provePassword, publicAccount } = host
	if (!options.totp) throw new TypeError('createAccounts mfaGuard needs totp')
	if (typeof options.mfaGuard?.attempt !== 'function' || options.mfaGuard.maxAttempts === undefined) throw new TypeError("createAccounts totp needs mfaGuard, a LoginGuard with maxAttempts: new LoginGuard({ counter: sessions, namespace: 'mfa', limit: 5, maxAttempts: 10, window: '1h' })")
	const { totp, mfaGuard: guard } = options as SecondFactorOptions
	const box = secretBox(totp.encryptionKey)
	// Never echoes the key.
	if (!box) throw new TypeError('createAccounts totp.encryptionKey must be 32 random bytes in base64, such as the output of `openssl rand -base64 32`')
	// Checks the issuer now, not when the first person turns the second factor on.
	totpUri({ secret: generateTotpSecret(), issuer: totp.issuer, account: 'account' })
	const now = totp.now ?? Date.now

	// The secret is sealed for its account: a row cannot borrow the one of another.
	const sealedFor = (account: AccountRecord<X>) => `meeko:totp-secret:${account.id}`

	async function secretOf(account: AccountRecord<X>): Promise<string> {
		const secret = account.totpSecret === null ? undefined : await box!.open(account.totpSecret, sealedFor(account))
		// An altered row or another key is a fault of the server, not a wrong code.
		if (secret === undefined) throw new Error('The TOTP secret of an account cannot be decrypted: check totp.encryptionKey')
		return secret
	}

	/** What using `code` changes in the account, or `undefined` if it is not valid. */
	async function matchCode(account: AccountRecord<X>, code: string): Promise<AccountPatch<X> | undefined> {
		// First, and without the secret: a recovery code must work even if the key was lost.
		const used = await verifyRecoveryCode(code, account.recoveryCodeDigests)
		if (used !== undefined) return { recoveryCodeDigests: account.recoveryCodeDigests.filter((_, index) => index !== used) }
		const match = await verifyTotp(code, await secretOf(account), { now: now(), lastUsedStep: account.totpLastUsedStep ?? undefined })
		return match && { totpLastUsedStep: match.step }
	}

	/**
	 * Spends a code of `checked`, throttled, together with `change`, and returns the account as it
	 * stayed. The code is marked as used in the same conditional write, before anyone gets access: of
	 * two simultaneous uses, the second one reads the account again and finds it spent.
	 */
	function spendCode(context: AccountsContext<D>, checked: AccountRecord<X>, code: string, change: AccountPatch<X> = {}): Promise<AccountRecord<X>> {
		return guard.attempt(context, checked.id, async () => {
			for (let attempt = 0; attempt < maxWriteTries; attempt++) {
				const account = await store.findById(checked.id)
				if (!account || account.disabledAt !== null || account.totpEnabledAt === null || account.passwordHash !== checked.passwordHash) return undefined
				const spent = await matchCode(account, code)
				if (!spent) return undefined
				const updated = await store.update(account.id, { ...spent, ...change }, { expectedUpdatedAt: account.updatedAt })
				if (updated) return updated
			}
			throw new ApiError('CONFLICT', 409)
		})
	}

	return {
		async login(context, input) {
			const waiting = waitingHandle(context)
			const { account, passwordHash } = await checkCredentials(context, input)
			if (account.totpEnabledAt !== null) {
				const data: Waiting = { account: account.id, password: await passwordMark(account.id, passwordHash) }
				await waiting[createWaitingSession](data, waitingTtlMs)
				return { next: 'mfa' }
			}
			// The second factor may have been turned on while the password was being checked.
			return { account: await openSession(context, account, passwordHash, (latest) => latest.totpEnabledAt === null) }
		},

		async verifySecondFactor(context, input) {
			const waiting = waitingOf(context)
			if (!waiting) throw new ApiError('UNAUTHENTICATED', 401)
			const account = await store.findById(waiting.account)
			if (!account || account.disabledAt !== null || account.totpEnabledAt === null || (await passwordMark(account.id, account.passwordHash)) !== waiting.password) {
				await context.session.revoke()
				throw new ApiError('UNAUTHENTICATED', 401)
			}
			// Another login of this browser may have replaced it since the request began: its code is not spent.
			const session = waitingHandle(context)
			if (!(await session[hasWaitingSession]())) throw new ApiError('UNAUTHENTICATED', 401)
			const verified = await spendCode(context, account, input?.code)
			try {
				return { account: await openSession(context, verified, verified.passwordHash), recoveryCodesLeft: verified.recoveryCodeDigests.length }
			} catch (error) {
				// Replaced while the code was being spent: nobody got in, and the newer session is left alone.
				if (waitingOf(context) && !(await session[hasWaitingSession]())) throw new ApiError('UNAUTHENTICATED', 401)
				throw error
			}
		},

		async beginTotpSetup(context, input) {
			const account = await currentAccount(context)
			if (account.totpEnabledAt !== null) return { error: 'already-enabled' }
			await provePassword(context, account, input?.password)
			const secret = generateTotpSecret()
			const updated = await store.update(account.id, { totpSecret: await box.seal(secret, sealedFor(account)), totpLastUsedStep: null }, { expectedUpdatedAt: account.updatedAt })
			if (!updated) throw new ApiError('CONFLICT', 409)
			return { secret, uri: totpUri({ secret, issuer: totp.issuer, account: accountLabel(account.email) }) }
		},

		async confirmTotpSetup(context, input) {
			const account = await currentAccount(context)
			if (account.totpEnabledAt !== null) return { error: 'already-enabled' }
			if (account.totpSecret === null) return { error: 'not-started' }
			const match = await guard.attempt(context, account.id, async () => verifyTotp(input?.code, await secretOf(account), { now: now() }))
			const { codes, digests } = await generateRecoveryCodes()
			const updated = await store.update(account.id, { totpEnabledAt: now(), totpLastUsedStep: match.step, recoveryCodeDigests: digests }, { expectedUpdatedAt: account.updatedAt })
			if (!updated) throw new ApiError('CONFLICT', 409)
			await context.session.revokeOthers()
			return { recoveryCodes: codes }
		},

		async regenerateRecoveryCodes(context, input) {
			const account = await currentAccount(context)
			if (account.totpEnabledAt === null) return { error: 'not-enabled' }
			await provePassword(context, account, input?.password)
			const { codes, digests } = await generateRecoveryCodes()
			await spendCode(context, account, input.code, { recoveryCodeDigests: digests })
			return { recoveryCodes: codes }
		},

		async disableTotp(context, input) {
			const account = await currentAccount(context)
			if (account.totpEnabledAt === null) return { error: 'not-enabled' }
			await provePassword(context, account, input?.password)
			return { account: publicAccount(await spendCode(context, account, input.code, { totpSecret: null, totpEnabledAt: null, totpLastUsedStep: null, recoveryCodeDigests: null })) }
		},
	}
}
