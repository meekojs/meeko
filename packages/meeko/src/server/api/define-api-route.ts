import type { AuthorizeResult } from '../contract-runtime'
import type { Schema } from '../schema'
import type { ApiRouteDefinition, ApiSuccessStatus } from './contracts'

import { isBodyLimit, maxBodyLimitBytes } from '../contract-runtime'

/**
 * Declara un endpoint de API, el export por defecto de `server/api/<ruta>.<método>.ts`. El
 * servidor valida entrada, salida, sesión, autorización y CSRF; desde `1.8`, toda petición `POST`,
 * `PUT`, `PATCH` o `DELETE` necesita además un `Origin` permitido salvo con `origin: "none"`. Los
 * clientes `api.*` se generan a partir de sus schemas públicos.
 *
 * @param definition Schemas, guardas y handler.
 * @returns La misma definición, con sus tipos inferidos.
 * @example
 * ```ts
 * // server/api/users/[id].get.ts
 * export default defineApiRoute({
 *   auth: "public",
 *   params: userParams,
 *   response: userSchema,
 *   handler: ({ params }) => ({ id: params.id, name: "Ada" }),
 * });
 * ```
 * Con `locals`, el handler recibe el usuario ya cargado:
 * ```ts
 * // server/api/orders/index.post.ts
 * export default defineApiRoute({
 *   auth: "required",
 *   body: newOrder,
 *   response: orderSchema,
 *   locals: async ({ session }) => {
 *     const user = await findUser((session.current?.data as { userId: string }).userId);
 *     if (!user) throw new ApiError("UNAUTHENTICATED", 401);
 *     return { user };
 *   },
 *   handler: ({ body, locals }) => createOrder(locals.user, body),
 * });
 * ```
 * Con `status`, una creación responde `201 Created` sin perder la validación ni el tipo del cliente:
 * ```ts
 * // server/api/orders/index.post.ts
 * export default defineApiRoute({
 *   auth: "required",
 *   body: newOrder,
 *   response: orderSchema,
 *   status: 201,
 *   handler: ({ body }) => createOrder(body),
 * });
 * ```
 * Un webhook llega de otro servidor sin `Origin`: desactiva la comprobación y verifica su firma:
 * ```ts
 * // server/api/webhooks/payments.post.ts
 * export default defineApiRoute({
 *   auth: "public",
 *   origin: "none",
 *   contentType: "response",
 *   handler: async ({ context }) => {
 *     const payload = await context.request.text();
 *     if (!(await verifySignature(payload, context.request.headers.get("x-signature")))) throw new ApiError("INVALID_SIGNATURE", 401);
 *     return new Response(null, { status: 204 });
 *   },
 * });
 * ```
 * Con `bodyLimit` (desde `2.4.0`), una ruta que recibe archivos acepta un cuerpo mayor que el de 1 MiB
 * por defecto, sólo ella:
 * ```ts
 * // server/api/imports/index.post.ts
 * export default defineApiRoute({
 *   auth: "required",
 *   bodyLimit: 24 * 1024 * 1024,
 *   body: importFile,
 *   response: importResult,
 *   handler: ({ body }) => importFromFile(body),
 * });
 * ```
 * @throws {RangeError} Si `bodyLimit` no es un entero positivo de hasta 128 MiB.
 * @see https://meekojs.com/docs/framework#api-y-rpc
 */
export function defineApiRoute<P extends Schema | undefined = undefined, Q extends Schema | undefined = undefined, B extends Schema | undefined = undefined, R extends Schema | undefined = undefined, S = unknown, L = undefined, T extends ApiSuccessStatus = ApiSuccessStatus, A extends AuthorizeResult = boolean>(definition: ApiRouteDefinition<P, Q, B, R, S, L, T, A>): ApiRouteDefinition<P, Q, B, R, S, L, T, A> {
	if (definition.bodyLimit !== undefined && !isBodyLimit(definition.bodyLimit)) throw new RangeError(`defineApiRoute: bodyLimit must be a positive integer of at most ${maxBodyLimitBytes} bytes, got ${String(definition.bodyLimit)}`)
	return definition
}
