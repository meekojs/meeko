import type { AuthorizeResult } from '../contract-runtime'
import type { Schema } from '../schema'
import type { RpcDefinition } from './contracts'

/**
 * Declara un procedimiento RPC, el export por defecto de `server/rpc/<ruta>.ts`, que se llama con
 * `POST /_meeko/rpc/<ruta>` y desde `rpc.*`. Comprueba Origin y CSRF en las llamadas con sesión y,
 * desde `1.8`, Origin en todas salvo con `origin: "none"`.
 *
 * @param definition Schemas, guardas y handler.
 * @returns La misma definición, con sus tipos inferidos.
 * @example
 * ```ts
 * // server/rpc/users/get.ts
 * export default defineRpc({
 *   auth: "public",
 *   input: userParams,
 *   output: userSchema,
 *   handler: ({ input }) => ({ id: input.id, name: "Ada" }),
 * });
 * ```
 * Un inicio de sesión exige un Origin permitido aunque aún no haya sesión, y limita los intentos:
 * ```ts
 * // server/rpc/auth/login.ts
 * export default defineRpc({
 *   auth: "public",
 *   input: loginInput,
 *   output: loginOutput,
 *   origin: "required",
 *   rateLimit: { limit: 5, window: "5m" },
 *   handler: async ({ input, context }) => {
 *     const user = await verifyPassword(input.email, input.password);
 *     if (!user) throw new ApiError("INVALID_CREDENTIALS", 401);
 *     await context.session.create({ userId: user.id }, { ttlMs: user.staff ? 12 * 3_600_000 : 30 * 86_400_000 });
 *     return { ok: true };
 *   },
 * });
 * ```
 * Desde `1.18`, un procedimiento sin datos omite `input` y uno que no devuelve datos, `output`:
 * ```ts
 * // server/rpc/auth/me.ts: se llama con rpc.auth.me()
 * export default defineRpc({
 *   output: userSchema,
 *   auth: "required",
 *   handler: ({ context }) => findUser(context),
 * });
 * ```
 * @see https://meekojs.com/docs/framework#api-y-rpc
 */
export function defineRpc<I extends Schema | undefined = undefined, O extends Schema | undefined = undefined, S = unknown, L = undefined, A extends AuthorizeResult = boolean>(definition: RpcDefinition<I, O, S, L, A>): RpcDefinition<I, O, S, L, A> {
	return definition
}
