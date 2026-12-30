import type { DataKey } from '../../framework'
import type { AuthorizedContext, AuthorizedSubject, AuthorizeResult } from '../contract-runtime'
import type { FormFileRules } from '../forms/files'
import type { AuthRequirement } from '../runtime/access'
import type { RateLimitOptions } from '../runtime/rate-limit'
import type { RequestContext } from '../runtime/request-context'
import type { Schema } from '../schema'
import type { OptionalOutput, Output } from '../schema'

/**
 * Estados de éxito que un endpoint JSON puede elegir con `status` (desde `1.2`). `204` responde sin
 * cuerpo y el cliente generado resuelve `undefined`.
 *
 * @since 1.2.0
 * @example
 * ```ts
 * import type { ApiSuccessStatus } from "@meekojs/meeko/server";
 *
 * const created: ApiSuccessStatus = 201;
 * ```
 */
export type ApiSuccessStatus = 200 | 201 | 202 | 204

export const successStatuses: ReadonlySet<unknown> = new Set<ApiSuccessStatus>([200, 201, 202, 204])

/**
 * A route that speaks its own protocol over HTTP, such as MCP (JSON-RPC): how it answers an error of
 * its guards or its handler. It has no contract to describe, so OpenAPI leaves it out.
 */
export const protocolRoute: unique symbol = Symbol.for('meeko.api.protocol-route') as never
export interface ProtocolRoute {
	readonly [protocolRoute]: (error: unknown, context: RequestContext) => Response
}

/** What a JSON handler returns: nothing with `204`, the response schema's value otherwise. */
type ApiHandlerResult<R, T> = [T] extends [204] ? void | undefined : R extends Schema ? Output<R> : Response
/** What `form.redirect` receives: the validated response, `undefined` with `204`, or the handler's `Response`. */
type ApiFormResult<R, T> = [T] extends [204] ? undefined : R extends Schema ? Output<R> : Response

/**
 * Opciones de un endpoint que acepta formularios HTML nativos con `form` (desde `1.7`): un
 * `<form method="post">` que funciona sin JavaScript, enviado como
 * `application/x-www-form-urlencoded` o `multipart/form-data`.
 *
 * @typeParam Result Lo que recibe `redirect`: la respuesta validada con `response`, `undefined` con
 * `status: 204` o el `Response` del handler con `contentType: "response"`.
 * @typeParam S Tipo de los servicios.
 * @since 1.7.0
 * @example
 * ```ts
 * // server/api/feedback.post.ts
 * export default defineApiRoute({
 *   body: feedbackInput,
 *   response: feedbackSaved,
 *   // Tras un error, el comentario vuelve a la página; ningún otro valor.
 *   form: { redirect: (saved) => `/gracias?id=${saved.id}`, echo: ["comment"] },
 *   handler: ({ body }) => saveFeedback(body),
 * });
 * ```
 * @see https://meekojs.com/docs/framework#formularios-sin-javascript-form
 */
export interface ApiFormOptions<Result = unknown, S = unknown> {
	/**
	 * Ruta de esta aplicación a la que vuelve un envío correcto con `303 See Other`, como
	 * `/gracias`. Sin ella, la del campo `return` del formulario, la de `Referer` o `/`. Una ruta de
	 * otro origen, con `//`, `\` o un esquema se sustituye por `/`.
	 */
	readonly redirect?: (result: Result, context: RequestContext<S>) => string | Promise<string>
	/** Tamaño máximo del cuerpo en bytes; por defecto 1 MiB, como el JSON. Por encima, `BODY_TOO_LARGE`. */
	readonly maxBytes?: number
	/**
	 * Índice máximo de un nombre anidado como `items.1.name` (desde `1.15`); por defecto `1000`. Un
	 * índice mayor, o un array con huecos, responde `400 INVALID_FORM`. Debe ser un entero positivo
	 * seguro; si no, `500 INVALID_FORM_OPTIONS`.
	 * @since 1.15.0
	 */
	readonly maxIndex?: number
	/**
	 * Máximo de campos de un envío; por defecto ninguno, y sólo lo limita `maxBytes`. Cuenta cada par
	 * de nombre y valor, también cada valor de un nombre repetido y cada archivo, aunque el campo vaya
	 * vacío; `_csrf` y `return` no cuentan. Con más, responde `400 INVALID_FORM`. Debe ser un entero
	 * positivo seguro; si no, `500 INVALID_FORM_OPTIONS`.
	 *
	 * @example
	 * ```ts
	 * form: { maxFields: 100 }
	 * ```
	 */
	readonly maxFields?: number
	/**
	 * Con `true`, un `multipart/form-data` puede traer archivos, que llegan al schema de `body` como
	 * `File`. Sin él, un archivo responde `FILES_NOT_ALLOWED` (`400`).
	 *
	 * Desde `2.4`, un objeto declara los campos que aceptan archivos y sus reglas, comprobadas en el
	 * servidor antes del schema: `accept` por los primeros bytes (no por el `Content-Type` ni la
	 * extensión), `maxBytes` por archivo y `maxFiles` por campo (`1` por defecto). Un archivo en otro
	 * campo responde `FILES_NOT_ALLOWED`; uno que incumple sus reglas, `400 INVALID_BODY` con un
	 * `issue` en la ruta del campo, que `useForm` muestra como los del schema. Los que pasan llegan
	 * como {@link UploadedFile}: `name` saneado, `type` detectado y los del cliente aparte. Unas
	 * reglas imposibles responden `500 INVALID_FORM_OPTIONS`.
	 *
	 * @since 2.4.0 Reglas por campo.
	 * @example
	 * ```ts
	 * form: { files: { avatar: { accept: ["image/png", "image/jpeg"], maxBytes: 2_000_000 } } }
	 * ```
	 */
	readonly files?: boolean | FormFileRules
	/**
	 * Campos cuyo valor enviado vuelve a la página tras un envío con errores, para que el SSR los
	 * pinte de nuevo, como `["name", "email"]`. Por defecto ninguno: sólo vuelven el código y los
	 * `issues`, y los campos muestran `initial`. Los valores viajan en una cookie de un solo uso y en
	 * el HTML de la página, así que no incluyas contraseñas, números de tarjeta ni otros datos
	 * sensibles; aun así, los nombres que parecen credenciales (`password`, `token`, `secret`, `cvc`…)
	 * nunca se devuelven. Sólo vuelven texto, números y booleanos, nunca archivos.
	 *
	 * Una entrada puede ser una ruta con puntos (`"address.city"`, `"items"`): vuelve el valor de esa
	 * ruta, en el mismo lugar de un objeto anidado, si sólo contiene texto, números y booleanos (en
	 * objetos y arrays, hasta 8 niveles) y ningún segmento de la ruta ni clave interior parece una
	 * credencial; si no, la entrada se omite. Un array vuelve entero (`"items"`); una ruta que pasa
	 * por un índice (`"items.0.name"`) sólo rellena esa fila si `initial` ya la tiene. Si la cookie no
	 * cabe (unos 4 KiB), se descartan las entradas desde la última y después los `issues`.
	 *
	 * Cada valor vuelve como lo leyó el servidor al validar (un número es un número y una casilla
	 * marcada, `true`) y un texto que no se pudo convertir, tal cual. Un campo opcional que llegó
	 * vacío y el schema lee como no enviado vuelve vacío según `initial`: `''` si es texto, `[]` si es
	 * lista, `false` si es booleano, `null` si es `null` y `undefined` en lo demás. Lo que una entrada no envió se completa
	 * así: una casilla sin marcar es `false` y una lista sin nada elegido, `[]`, también dentro de
	 * objetos y filas. Una fila que `initial` no tiene toma como ejemplo la primera; con
	 * `initial: { rows: [] }` no hay ejemplo, y a una fila le faltan la casilla sin marcar y la lista
	 * sin elegir, y sus campos vacíos quedan como `undefined`. Un envío nativo no distingue una casilla
	 * sin marcar de una que el formulario no pinta o que está `disabled`: las tres vuelven `false` (y
	 * una lista, `[]`).
	 *
	 * @since 1.15.0 Rutas con puntos y valores anidados.
	 */
	readonly echo?: readonly string[]
}

/**
 * Contrato de un endpoint de `server/api/<ruta>.<método>.ts`: schemas de entrada y respuesta,
 * autenticación, autorización y handler. Se declara con {@link defineApiRoute}.
 *
 * @typeParam P Schema de `params`.
 * @typeParam Q Schema de `query`.
 * @typeParam B Schema de `body`.
 * @typeParam R Schema de la respuesta.
 * @typeParam S Tipo de los servicios.
 * @typeParam L Valor de `locals` que recibe el handler; `undefined` sin `locals`.
 * @typeParam T Estado de éxito declarado con `status` (desde `1.2`).
 * @typeParam A Lo que devuelve `authorize` (desde `1.18`); su `subject` llega en `context.auth.subject`.
 * @example
 * ```ts
 * import type { ApiRouteDefinition, Schema } from "@meekojs/meeko/server";
 *
 * type Health = ApiRouteDefinition<undefined, undefined, undefined, Schema<{ ok: boolean }>>;
 * ```
 */
export interface ApiRouteDefinition<P extends Schema | undefined, Q extends Schema | undefined, B extends Schema | undefined, R extends Schema | undefined, S = unknown, L = undefined, T extends ApiSuccessStatus = ApiSuccessStatus, A extends AuthorizeResult = boolean> {
	/** Segmentos dinámicos de la ruta, como cadenas obligatorias. */
	params?: P
	/** Query string; sus campos aceptan cadenas o listas de cadenas. */
	query?: Q
	/** Cuerpo JSON (`application/json`, hasta 1 MiB o `bodyLimit`) y, con `form` (desde `1.7`), el de un formulario nativo. */
	body?: B
	/**
	 * Tamaño máximo del cuerpo en bytes de esta ruta (desde `2.4.0`); sustituye a 1 MiB sólo aquí.
	 * Debe ser un entero positivo de hasta 128 MiB (`128 * 1024 * 1024`): no hay forma de quitar el
	 * límite, porque el cuerpo se lee entero en memoria antes de validarlo. `defineApiRoute` lanza un
	 * `RangeError` al definir una ruta con otro valor. Se aplica antes de analizar el cuerpo: un
	 * `Content-Length` mayor responde `413 BODY_TOO_LARGE` sin leer nada y, sin él (`chunked`), la
	 * lectura se corta al superarlo. En un formulario nativo es el máximo por defecto de
	 * `form.maxBytes`, que manda si se declara.
	 *
	 * El servidor puede imponer su propio máximo, que no cambia: Bun rechaza por encima de 128 MiB
	 * (`server.maxRequestBodySize`) y Cloudflare Workers por encima del límite de su plan (100 MB en Free y
	 * Pro, 200 MB en Business y hasta 5 GB, configurable, en Enterprise), ambos antes de llegar a Meeko. Node y Deno no
	 * fijan uno, así que decide `bodyLimit`.
	 *
	 * @example
	 * ```ts
	 * export default defineApiRoute({
	 *   auth: "required",
	 *   bodyLimit: 24 * 1024 * 1024,
	 *   body: importFile,
	 *   response: importResult,
	 *   handler: ({ body }) => importFromFile(body),
	 * });
	 * ```
	 * @since 2.4.0
	 */
	bodyLimit?: number
	/** Schema de la respuesta; obligatorio salvo con `contentType: "response"` o `status: 204`. */
	response?: R
	/**
	 * Estado HTTP de la respuesta correcta (desde `1.2`): `200` por defecto, `201` al crear, `202`
	 * al aceptar trabajo diferido o `204` sin cuerpo. Con `200`, `201` y `202` la respuesta sigue
	 * siendo JSON validado con `response`; con `204` el handler no devuelve nada y no se declara
	 * `response`. No se combina con `contentType: "response"`. Debe ser un literal para que el
	 * generador lo lea.
	 */
	status?: T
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
	 * Comprobación de `Origin` en las peticiones `POST`, `PUT`, `PATCH` y `DELETE`. Desde `1.8`, por
	 * defecto (sin `origin`) responden `403 INVALID_ORIGIN` si su `Origin` falta, es `null` o no es
	 * el de la aplicación ni uno de `SessionManager.allowedOrigins`, haya o no sesión. Desde `1.10`, antes se
	 * rechaza (`403 INVALID_ORIGIN`) la que el navegador marca `Sec-Fetch-Site: cross-site` o
	 * `same-site`, salvo con un `Origin` de `allowedOrigins`. `"required"`
	 * (desde `1.2`) equivale al valor por defecto y lo deja explícito.
	 *
	 * `"none"` (desde `1.2`, **inseguro**) desactiva la comprobación en las peticiones sin sesión,
	 * también en un formulario nativo (`form`), para webhooks (incluidos los que envían
	 * `application/x-www-form-urlencoded`), APIs públicas y clientes que no envían `Origin`, y
	 * permite que `session.create()` cree una sesión sin un `Origin` permitido. Expone la ruta al
	 * CSRF y al *login CSRF*: úsela sólo con otra prueba de que la petición no viene de otra web,
	 * como una firma o un token. Una petición con sesión sigue exigiendo `Origin` y el token CSRF: si
	 * el cliente no es la propia web (una extensión del navegador, otra app en el mismo navegador) y
	 * el usuario tiene abierta una sesión, `fetch` envía la cookie y la ruta responde
	 * `403 INVALID_ORIGIN`; ese cliente debe llamar con `credentials: "omit"`. El rechazo deja un
	 * aviso en el registro, una vez por `Origin`, también en producción.
	 */
	origin?: 'required' | 'none'
	/**
	 * Límite de peticiones (desde `1.2`), como `{ limit: 5, window: "5m" }`: por encima responde
	 * `429 RATE_LIMITED` con `Retry-After`, tras Origin y CSRF y antes de `auth`, `authorize`, la
	 * entrada y el handler. Cuenta en el store de sesiones (Redis entre instancias) y, si el store
	 * falla, la petición se rechaza.
	 *
	 * Sin `rateLimit`, una mutación sin `auth: "required"` ni `{ can }` cuenta con el
	 * `publicRateLimit` de `server/runtime.ts`, si lo hay. `false` (desde `2.4`) la deja sin límite.
	 */
	rateLimit?: RateLimitOptions<S> | false
	/** `"response"` deja que el handler devuelva su propio `Response`. */
	contentType?: 'json' | 'response'
	/**
	 * Acepta también formularios HTML nativos (desde `1.7`): `application/x-www-form-urlencoded` y
	 * `multipart/form-data`, validados con el mismo schema de `body`. Un envío correcto responde
	 * `303 See Other` a `redirect`, al campo `return` o a la página de `Referer`; un error vuelve a
	 * esa página con `303` y su estado, que `useForm({ action })` pinta en el SSR. Exige siempre un
	 * `Origin` permitido. Sin `form`, esos tipos responden `415 UNSUPPORTED_MEDIA_TYPE`.
	 */
	form?: true | ApiFormOptions<ApiFormResult<R, T>, S>
	/**
	 * Decide si la petición pasa, tras Origin, CSRF, `rateLimit` y `auth`, y antes de leer la
	 * entrada. Devolver `false` responde `403 FORBIDDEN`. Desde `1.18`, devolver `{ subject }` deja
	 * pasar la petición y entrega `subject` a `locals` y al handler en `context.auth.subject`, con su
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
	 * Claves de datos que cambia el endpoint (desde `1.10`), como `["orders"]`, en `POST`, `PUT`,
	 * `PATCH` y `DELETE`; un `GET` no invalida. Una respuesta correcta las
	 * envía en la cabecera `x-meeko-invalidate` y el navegador vuelve a pedir los datos montados que
	 * dependen de ellas: cada `useApi` y `useRpcQuery` cuya clave coincide y el loader de la ruta
	 * actual si las declaró con `depends`. Una clave cubre las que empiezan por ella y un punto
	 * (`"orders"` cubre `"orders.list"` y `"orders.42"`). Un error no invalida nada. El handler añade
	 * claves que dependen de la entrada con `context.invalidate`.
	 * @since 1.10.0
	 */
	invalidates?: readonly DataKey[]
	/**
	 * Recibe la entrada validada, el contexto y `locals`; su resultado se valida con `response`. Con
	 * `status: 204` no devuelve nada. Desde `1.10`, `context.invalidate(...claves)` añade claves de datos a
	 * las de `invalidates`, como `` context.invalidate(`orders.${id}`) ``; sólo viajan si la respuesta es
	 * correcta. Desde `1.18`, `context.auth.subject` es el sujeto que devolvió `authorize`.
	 */
	handler: (args: { params: OptionalOutput<P>; query: OptionalOutput<Q>; body: OptionalOutput<B>; context: AuthorizedContext<S, AuthorizedSubject<A>>; locals: L }) => Promise<ApiHandlerResult<R, T>> | ApiHandlerResult<R, T>
}
