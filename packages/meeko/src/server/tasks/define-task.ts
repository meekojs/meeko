import type { ContextServices } from '../runtime/definition'
import type { ServerPlatform } from '../runtime/platform'

/**
 * Lo que recibe `run` de {@link defineTask}.
 *
 * @typeParam S Tipo de los servicios; sin él, `AppServices`, el que Meeko infiere de `server/runtime.ts`.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TaskContext } from "@meekojs/meeko/server";
 *
 * export async function purge({ services, signal }: TaskContext<{ purgeBatch(): Promise<number> }>): Promise<void> {
 *   while (!signal.aborted && (await services.purgeBatch()) > 0);
 * }
 * ```
 */
export interface TaskContext<S = unknown> {
	/** Nombre de la tarea: el de su archivo. */
	readonly name: string
	/**
	 * Servicios de `server/runtime.ts`. Si los crea una función, recibe una petición interna sin
	 * cabeceras ni cookies, distinta en cada ejecución.
	 */
	readonly services: ContextServices<S>
	/** Runtime que ejecuta la tarea, con su entorno. */
	readonly platform: ServerPlatform
	/**
	 * Se aborta al cerrar el servidor, que espera a que la tarea termine: deja de empezar trabajo nuevo.
	 * En Cloudflare Workers no se aborta.
	 */
	readonly signal: AbortSignal
}

/**
 * Tarea periódica declarada con {@link defineTask}.
 *
 * @typeParam S Tipo de los servicios.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TaskDefinition } from "@meekojs/meeko/server";
 *
 * const heartbeat: TaskDefinition = { every: "30s", run: ({ name }) => console.log(name) };
 * ```
 */
export interface TaskDefinition<S = unknown> {
	/**
	 * Cada cuánto se ejecuta: una duración como `"30s"`, `"15m"`, `"12h"` o `"7d"`, o milisegundos;
	 * entre un segundo y 24 días. Cuenta desde que arranca el servidor: una tarea más larga que el
	 * tiempo entre despliegues necesita `runAtStart` para no quedarse sin ejecutar.
	 */
	readonly every: string | number
	/** Con `true`, se ejecuta también al arrancar el servidor. Por defecto, la primera vez espera `every`. */
	readonly runAtStart?: boolean
	/** El trabajo. Un error se informa a `onError` de `server/runtime.ts` y no impide la siguiente ejecución. */
	readonly run: (context: TaskContext<S>) => unknown
}

/**
 * Declara una tarea periódica como export por defecto de `server/tasks/<nombre>.ts`: limpiar
 * sesiones, aplicar la retención de datos o sincronizar con otro servicio. Arranca y se detiene con el
 * servidor, también en `meeko dev`, y no se ejecuta durante el build.
 *
 * - Una tarea no se solapa consigo misma: si tarda más que `every`, se saltan los turnos perdidos.
 * - Con `server.workers`, sólo uno de los procesos ejecuta las tareas; si termina, las hereda el que lo
 *   sustituye.
 * - **Cada instancia del servidor ejecuta las suyas**: Meeko no coordina varias máquinas, contenedores
 *   ni procesos de PM2. Con varias, define `MEEKO_TASKS=0` en todas menos una, o haz que la tarea sea
 *   segura si se repite (un bloqueo en la base de datos).
 * - En Cloudflare Workers, desde `2.4`, el Worker que genera `meeko build --adapter cloudflare`
 *   exporta `scheduled` y su `wrangler.jsonc` declara un Cron Trigger con el intervalo más corto que
 *   cabe en el `every` menor (como mucho, uno por minuto). En cada evento se ejecutan, con
 *   `ctx.waitUntil`, las tareas a las que les toca un turno, contado desde 1970 en UTC y no desde el
 *   arranque; `runAtStart` no se aplica. El build carga los módulos de `server/tasks` para leer su
 *   `every`.
 *
 * `meeko task <nombre>` ejecuta una a mano, aunque el servidor esté en marcha.
 *
 * @param definition Intervalo y trabajo.
 * @returns La misma definición.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/tasks/purge-sessions.ts
 * import { defineTask } from "@meekojs/meeko/server";
 *
 * export default defineTask({
 *   every: "1h",
 *   run: async ({ services, signal }) => {
 *     await services.db.query("delete from sessions where expires_at < now()", { signal });
 *   },
 * });
 * ```
 */
export function defineTask<S = unknown>(definition: TaskDefinition<S>): TaskDefinition<S> {
	return definition
}
