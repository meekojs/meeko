import type { AuthRequirement } from '../runtime/access'
import type { RequestContext } from '../runtime/request-context'
import type { Schema } from '../schema'

type Output<S> = S extends Schema<unknown, infer O> ? O : never
type SchemaMap = Readonly<Record<string, Schema>>

/**
 * Definición de un canal Socket de `server/socket/<nombre>.ts`: schemas por dirección, guardas y
 * handlers de los eventos del cliente. Se declara con {@link defineSocketChannel}.
 *
 * @typeParam C Schemas de los eventos que envía el cliente.
 * @typeParam S Schemas de los eventos que envía el servidor.
 * @typeParam TServices Tipo de los servicios.
 * @example
 * ```ts
 * import type { Schema, SocketChannelDefinition } from "@meekojs/meeko/server";
 *
 * type Chat = SocketChannelDefinition<{ message: Schema<{ text: string }> }, { message: Schema<{ text: string }> }>;
 * ```
 * @see https://meekojs.com/docs/framework#websocket
 */
export interface SocketChannelDefinition<C extends SchemaMap, S extends SchemaMap, TServices = unknown> {
	/** Schemas de los eventos que envía el cliente; deben venir de `shared/`. */
	clientToServer: C
	/** Schemas de los eventos que envía el servidor; deben venir de `shared/`. */
	serverToClient: S
	/**
	 * `"required"` rechaza el handshake sin sesión con `401`. Desde `1.10`, con `isAuthenticated` en
	 * `server/runtime.ts`, decide éste en el handshake y en cada evento entrante. `{ can: "orders.read" }` (desde `2.1`)
	 * exige además ese permiso de `defineAccess`, o todos los de una lista, en el handshake, en cada
	 * evento entrante y en cada entrega: sin él responde `403`. `"public"` (desde `2.4`) la deja abierta a
	 * cualquiera de forma explícita; sin `auth` ni `authorize` también lo está, pero `meeko check`
	 * avisa con `MEEK157`.
	 */
	auth?: AuthRequirement
	/** Autoriza el handshake y cada entrega; `false` responde `403`. */
	authorize?: (args: { context: RequestContext<TServices>; roomId?: string }) => boolean | Promise<boolean>
	/** Autoriza cada evento entrante. */
	authorizeEvent?: (args: { event: keyof C & string; payload: unknown; context: RequestContext<TServices>; roomId?: string }) => boolean | Promise<boolean>
	/** Filtra cada envío a un peer: con `false` no lo recibe y sigue conectado. */
	authorizeSend?: (args: { event: keyof S & string; payload: unknown; context: RequestContext<TServices>; roomId?: string }) => boolean | Promise<boolean>
	/**
	 * Se ejecuta una vez por conexión, cuando ya está suscrita a su sala (desde `2.8`); una sala de
	 * Cloudflare que despierta de la hibernación conserva sus conexiones y no lo repite. `connectionId`
	 * distingue dos pestañas de la misma persona; `emit` escribe a esa conexión y `socket.<canal>.broadcast()`
	 * funciona dentro. Si lanza, la conexión se cierra con `1011` y el error se rechaza en `accept`.
	 */
	onOpen?: (args: { context: RequestContext<TServices>; roomId?: string; connectionId: string; emit: <E extends keyof S & string>(event: E, payload: Output<S[E]>) => Promise<void> }) => void | Promise<void>
	/**
	 * Se ejecuta exactamente una vez por cada `onOpen` (desde `2.8`), cuando la conexión se cierra por
	 * cualquier causa: cierre del cliente, sesión revocada, entrega fallida o red cortada. `code` es el
	 * código con el que la cierra el servidor; falta si la cerró el cliente o la red. Un error se informa con `onDeliveryError` y no interrumpe el cierre.
	 */
	onClose?: (args: { context: RequestContext<TServices>; roomId?: string; connectionId: string; code?: number }) => void | Promise<void>
	/** Handlers de los eventos del cliente, con el payload validado y `emit` hacia ese cliente. */
	handlers?: { [K in keyof C]?: (args: { payload: Output<C[K]>; context: RequestContext<TServices>; roomId?: string; emit: <E extends keyof S & string>(event: E, payload: Output<S[E]>) => Promise<void> }) => void | Promise<void> }
}

/**
 * Declara un canal Socket, el export por defecto de `server/socket/<nombre>.ts`. El generador
 * emite un contrato público con sus schemas, sin importar los handlers, para `socket` y `useSocket`.
 *
 * @param definition Schemas, guardas y handlers.
 * @returns La misma definición, con sus tipos inferidos.
 * @example
 * ```ts
 * // server/socket/chat.ts
 * export default defineSocketChannel({
 *   clientToServer: { message: chatInput },
 *   serverToClient: { message: chatMessage },
 *   auth: "required",
 *   authorize: ({ context, roomId }) => !!context.session.current && roomId === "general",
 *   handlers: { message: async ({ payload, emit }) => emit("message", payload) },
 * });
 * ```
 * @see https://meekojs.com/docs/framework#websocket
 */
export function defineSocketChannel<C extends SchemaMap, S extends SchemaMap, TServices = unknown>(definition: SocketChannelDefinition<C, S, TServices>): SocketChannelDefinition<C, S, TServices> {
	return definition
}
