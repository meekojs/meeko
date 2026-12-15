// What the OAuth server of an MCP server remembers: the registered clients and one row per consent.
// A row holds the digest of the only credential that can be exchanged now (the code, then each
// refresh token) and that of the current access token, so a rotation, a reuse and a revocation are
// one write on one row and need no transaction.

/**
 * Cliente registrado en un {@link McpOAuthStore}, como un conector de Claude o de ChatGPT.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuthClient } from "@meekojs/meeko/server";
 *
 * const describe = (client: McpOAuthClient): string => `${client.name ?? client.id}: ${client.redirectUris.join(", ")}`;
 * ```
 */
export interface McpOAuthClient {
	/** `client_id`: público, no da acceso. */
	readonly id: string
	/** Nombre que declara el cliente. Nadie lo comprueba: enséñalo siempre junto al host de destino. */
	readonly name?: string | undefined
	/** Direcciones a las que puede volver la autorización, que se comparan carácter a carácter, salvo el puerto de una de loopback (`http://127.0.0.1:…`), que puede variar. */
	readonly redirectUris: readonly string[]
	/** Registro, en milisegundos desde la época. */
	readonly createdAt: number
}

/**
 * Acceso que un usuario ha dado a un cliente: la familia de su código y de todos los tokens que salen
 * de él. Sólo guarda resúmenes SHA-256, nunca un código ni un token.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuthGrant } from "@meekojs/meeko/server";
 *
 * const pending = (grant: McpOAuthGrant): boolean => grant.accessDigest === undefined;
 * ```
 */
export interface McpOAuthGrant {
	/** ID del acceso. Va dentro de sus tokens, así que no lo escribas en un registro. */
	readonly id: string
	/** Cliente que lo recibió. */
	readonly clientId: string
	/** Usuario que lo dio. */
	readonly userId: string
	/** Scopes concedidos. */
	readonly scopes: readonly string[]
	/** URL del servidor MCP para el que valen sus tokens. */
	readonly resource: string
	/** SHA-256 en base64url de lo único que se puede canjear ahora: el código o, después, el último token de renovación. */
	readonly digest: string
	/** Caducidad de esa credencial y, con ella, del acceso entero, en milisegundos desde la época. */
	readonly expiresAt: number
	/** Dirección de la autorización, mientras el código está pendiente. */
	readonly redirectUri?: string | undefined
	/** Reto PKCE S256, mientras el código está pendiente. */
	readonly codeChallenge?: string | undefined
	/** SHA-256 en base64url del token de acceso vigente. */
	readonly accessDigest?: string | undefined
	/** Caducidad del token de acceso, en milisegundos desde la época. */
	readonly accessExpiresAt?: number | undefined
	/** Consentimiento, en milisegundos desde la época. */
	readonly createdAt: number
}

/**
 * Almacén de {@link mcpOAuthServer}. {@link MemoryMcpOAuthStore} y `createSqlDrivers(...).mcpOAuth` lo
 * implementan. Uno propio debe hacer `replaceGrant` de forma atómica: de varias llamadas a la vez con
 * el mismo `previousDigest`, sólo una devuelve `true`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuthStore } from "@meekojs/meeko/server";
 *
 * const disconnect = (store: McpOAuthStore, grantId: string): Promise<void> => store.deleteGrant(grantId);
 * ```
 */
export interface McpOAuthStore {
	/**
	 * Guarda un cliente y, si quedan más de `maxIdle` sin ningún acceso, borra los más antiguos de ellos:
	 * el registro es público y no debe llenar el almacén.
	 */
	insertClient(client: McpOAuthClient, maxIdle: number): Promise<void>
	/** Devuelve el cliente `id`, o `undefined`. */
	findClient(id: string): Promise<McpOAuthClient | undefined>
	/** Guarda un acceso nuevo y borra los caducados. */
	insertGrant(grant: McpOAuthGrant): Promise<void>
	/** Devuelve el acceso `id`, o `undefined`. */
	findGrant(id: string): Promise<McpOAuthGrant | undefined>
	/** Sustituye el acceso con el ID de `grant` sólo si su `digest` sigue siendo `previousDigest`; devuelve si lo hizo. */
	replaceGrant(grant: McpOAuthGrant, previousDigest: string): Promise<boolean>
	/** Borra el acceso `id`: todos sus tokens dejan de valer. */
	deleteGrant(id: string): Promise<void>
	/**
	 * Devuelve los accesos del usuario `userId`, los más recientes primero. Opcional para no romper los
	 * almacenes propios anteriores a `2.1.0`; sin él, `listGrants` y `revokeGrant` de {@link McpOAuthServer} fallan.
	 *
	 * @since 2.1.0
	 */
	findGrantsByUser?(userId: string): Promise<readonly McpOAuthGrant[]>
}

/**
 * {@link McpOAuthStore} en la memoria del proceso, para desarrollo y pruebas: los accesos se pierden al
 * reiniciar y no se comparten entre instancias. En producción, usa `createSqlDrivers(...).mcpOAuth`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { MemoryMcpOAuthStore } from "@meekojs/meeko/server";
 *
 * export const store = new MemoryMcpOAuthStore();
 * ```
 */
export class MemoryMcpOAuthStore implements McpOAuthStore {
	private readonly clients = new Map<string, McpOAuthClient>()
	private readonly grants = new Map<string, McpOAuthGrant>()
	insertClient(client: McpOAuthClient, maxIdle: number): Promise<void> {
		this.clients.set(client.id, Object.freeze({ ...client, redirectUris: Object.freeze([...client.redirectUris]) }))
		const busy = new Set([...this.grants.values()].map((grant) => grant.clientId))
		// A Map keeps the order of insertion: the first ones are the oldest.
		const idle = [...this.clients.keys()].filter((id) => !busy.has(id))
		for (const id of idle.slice(0, Math.max(0, idle.length - maxIdle))) this.clients.delete(id)
		return Promise.resolve()
	}
	findClient(id: string): Promise<McpOAuthClient | undefined> {
		return Promise.resolve(this.clients.get(id))
	}
	insertGrant(grant: McpOAuthGrant): Promise<void> {
		for (const [id, { expiresAt }] of this.grants) if (expiresAt <= grant.createdAt) this.grants.delete(id)
		this.grants.set(grant.id, Object.freeze({ ...grant }))
		return Promise.resolve()
	}
	findGrant(id: string): Promise<McpOAuthGrant | undefined> {
		return Promise.resolve(this.grants.get(id))
	}
	replaceGrant(grant: McpOAuthGrant, previousDigest: string): Promise<boolean> {
		if (this.grants.get(grant.id)?.digest !== previousDigest) return Promise.resolve(false)
		this.grants.set(grant.id, Object.freeze({ ...grant }))
		return Promise.resolve(true)
	}
	deleteGrant(id: string): Promise<void> {
		this.grants.delete(id)
		return Promise.resolve()
	}
	findGrantsByUser(userId: string): Promise<readonly McpOAuthGrant[]> {
		return Promise.resolve([...this.grants.values()].filter((grant) => grant.userId === userId).sort((a, b) => b.createdAt - a.createdAt))
	}
}
