import type { DataKey } from '../../framework'
import type { AuthorizedContext, AuthorizedSubject, AuthorizeResult } from '../contract-runtime'
import type { AuthRequirement } from '../runtime/access'
import type { RateLimitOptions } from '../runtime/rate-limit'
import type { RequestContext } from '../runtime/request-context'
import type { Input, Output, Schema } from '../schema'

/**
 * La entrada que recibe el handler de un RPC: la salida de su schema `input`, o `undefined` si
 * el procedimiento no declara `input`.
 *
 * @typeParam I Schema de la entrada, o `undefined` sin `input`.
 * @since 1.18.0
 * @example
 * ```ts
 * import type { RpcInput, Schema } from "@meekojs/meeko/server";
 *
 * type None = RpcInput<undefined>; // undefined
 * type User = RpcInput<Schema<{ id: string }>>; // { id: string }
 * ```
 */
export type RpcInput<I extends Schema | undefined> = I extends Schema ? Output<I> : undefined

/**
 * La salida de un RPC: la de su schema `output`, o `null` si el procedimiento no declara `output`.
 *
 * @typeParam O Schema de la salida, o `undefined` sin `output`.
 * @since 1.18.0
 * @example
 * ```ts
 * import type { RpcOutput, Schema } from "@meekojs/meeko/server";
 *
 * type None = RpcOutput<undefined>; // null
 * type Name = RpcOutput<Schema<string>>; // string
 * ```
 */
export type RpcOutput<O extends Schema | undefined> = O extends Schema ? Output<O> : null

/** What the handler returns: a value for `output`, or nothing without it. */
type RpcHandlerResult<O extends Schema | undefined> = [O] extends [Schema] ? Promise<Input<O> | Output<O>> | Input<O> | Output<O> : Promise<void | null> | void | null

/**
 * Contrato de un procedimiento de `server/rpc/`: schemas de entrada y salida, guardas y handler.
 * Se declara con {@link defineRpc}.
 *
 * @typeParam I Schema de la entrada; `undefined` (desde `1.18`) si el procedimiento no recibe datos.
 * @typeParam O Schema de la salida; `undefined` (desde `1.18`) si no devuelve datos.
 * @typeParam S Tipo de los servicios.
 * @typeParam L Valor de `locals` que recibe el handler; `undefined` sin `locals`.
 * @typeParam A Lo que devuelve `authorize` (desde `1.18`); su `subject` llega en `context.auth.subject`.
 * @example
 * ```ts
 * import type { RpcDefinition, Schema } from "@meekojs/meeko/server";
 *
 * type GetUser = RpcDefinition<Schema<{ id: string }>, Schema<{ id: string; name: string }>>;
 * ```
 */
export interface RpcDefinition<I extends Schema | undefined, O extends Schema | undefined, S = unknown, L = undefined, A extends AuthorizeResult = boolean> {
	/**
	 * Schema de la entrada JSON. Desde `1.18` se puede omitir en un procedimiento sin datos, como
	 * `auth.me`: se llama sin cuerpo (`rpc.auth.me()`), el handler recibe `input` `undefined` y
	 * cualquier entrada que se le envíe responde `400 INVALID_INPUT`.
	 */
	input?: I
	/**
	 * Schema de la salida. Desde `1.18` se puede omitir en un procedimiento que no devuelve datos:
	 * el handler no devuelve nada y la respuesta es `null`.
	 */
	output?: O
	/**
	 * `"required"` responde `401 UNAUTHENTICATED` sin sesión o, desde `1.10`, cuando
	 * `isAuthenticated` de `server/runtime.ts` devuelve `false`. `{ can: "orders.refund" }` (desde
	 * `2.1`) exige además ese permiso de `defineAccess`, o todos los de una lista: sin él responde
	 * `403 FORBIDDEN`, antes de `authorize` y de leer la entrada. `"public"` (desde `2.4`) la deja abierta a
	 * cualquiera de forma explícita; sin `auth` ni `authorize` también lo está, pero `meeko check`
	 * avisa con `MEEK157`.
	 */
	auth?: AuthRequirement
	/**
	 * Comprobación de `Origin` en las llamadas, que son siempre `POST`. Desde `1.8`, por defecto
	 * (sin `origin`) responden `403 INVALID_ORIGIN` si su `Origin` falta, es `null` o no es el de la
	 * aplicación ni uno de `SessionManager.allowedOrigins`, haya o no sesión. Desde `1.10`, antes se
	 * rechaza (`403 INVALID_ORIGIN`) la que el navegador marca `Sec-Fetch-Site: cross-site` o
	 * `same-site`, salvo con un `Origin` de `allowedOrigins`. `"required"` (desde
	 * `1.2`) equivale al valor por defecto y lo deja explícito.
	 *
	 * `"none"` (desde `1.2`, **inseguro**) desactiva la comprobación en las llamadas sin sesión, para
	 * clientes que no envían `Origin`, como una app nativa o un servicio, y permite que
	 * `session.create()` cree una sesión sin un `Origin` permitido. Expone el procedimiento al CSRF y
	 * al *login CSRF*: úselo sólo con otra prueba de que la llamada no viene de otra web. Una llamada
	 * con sesión sigue exigiendo `Origin` y el token CSRF.
	 */
	origin?: 'required' | 'none'
	/**
	 * Límite de llamadas (desde `1.2`), como `{ limit: 5, window: "5m" }`: por encima responde
	 * `429 RATE_LIMITED` con `Retry-After`, tras Origin y CSRF y antes de `auth`, `authorize`, la
	 * entrada y el handler. Cuenta en el store de sesiones (Redis entre instancias) y, si el store
	 * falla, la llamada se rechaza.
	 *
	 * Sin `rateLimit`, un procedimiento sin `auth: "required"` ni `{ can }` cuenta con el
	 * `publicRateLimit` de `server/runtime.ts`, si lo hay. `false` (desde `2.4`) lo deja sin límite.
	 */
	rateLimit?: RateLimitOptions<S> | false
	/**
	 * Decide si la llamada pasa, tras Origin, CSRF, `rateLimit` y `auth`, y antes de validar la
	 * entrada. Devolver `false` responde `403 FORBIDDEN`. Desde `1.18`, devolver `{ subject }` deja
	 * pasar la llamada y entrega `subject` a `locals` y al handler en `context.auth.subject`, con su
	 * tipo (`undefined` si devolvió `true`). Para otro error, como `401` sin
	 * credenciales, lance un `ApiError`: `throw new ApiError("UNAUTHORIZED", 401)`. Declárelo antes
	 * de `locals` y `handler` para que TypeScript infiera el tipo del sujeto.
	 * @since 1.18.0 `{ subject }`.
	 */
	authorize?: (context: RequestContext<S>) => A | Promise<A>
	/**
	 * Calcula un valor por petición que el handler recibe como `locals` (desde `1.2`), como el
	 * usuario actual. Se ejecuta tras Origin, CSRF, `auth`, `authorize` y la validación de la
	 * entrada, y justo antes del handler; un `ApiError` que lance (por ejemplo `401` o `403`) es la
	 * respuesta. Declárelo antes de `handler` para que TypeScript infiera su tipo. Desde `1.18`, su
	 * contexto lleva `auth.subject`.
	 */
	locals?: (context: AuthorizedContext<S, AuthorizedSubject<A>>) => L | Promise<L>
	/**
	 * Claves de datos que cambia el procedimiento (desde `1.10`), como `["orders"]`. Una respuesta
	 * correcta las envía en la cabecera `x-meeko-invalidate` y el navegador vuelve a pedir los datos
	 * montados que dependen de ellas: cada `useApi` y `useRpcQuery` cuya clave coincide y el loader de la ruta
	 * actual si las declaró con `depends`. Una clave cubre las que empiezan por ella y un punto
	 * (`"orders"` cubre `"orders.list"` y `"orders.42"`). Un error no invalida nada. El handler añade
	 * claves que dependen de la entrada con `context.invalidate`.
	 * @since 1.10.0
	 */
	invalidates?: readonly DataKey[]
	/**
	 * Recibe la entrada validada, el contexto y `locals`; su resultado se valida con `output`.
	 * Desde `1.10`, `context.invalidate(...claves)` añade claves de datos a las de `invalidates`, como
	 * `` context.invalidate(`orders.${id}`) ``; sólo viajan si la respuesta es correcta. Desde `1.18`,
	 * `context.auth.subject` es el sujeto que devolvió `authorize`. Sin `output` (desde `1.18`), no
	 * devuelve nada.
	 */
	handler: (args: { input: RpcInput<I>; context: AuthorizedContext<S, AuthorizedSubject<A>>; locals: L }) => RpcHandlerResult<O>
}
