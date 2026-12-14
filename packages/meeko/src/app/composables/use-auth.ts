import type { AuthState } from '../../shared/auth'

import { browserAuth } from '../runtime/auth-browser'
import { anonymousServerAuth, currentServerAuth, serverAuthLoaded, useServerAuthState } from '../runtime/auth-context'
import { currentBrowser } from './useStorage'
export type { AuthLogoutOptions, AuthRevokeSessionOptions, AuthSession, AuthSnapshot, AuthState, AuthUser } from '../../shared/auth'

/**
 * Devuelve la sesión del usuario (desde `1.15`): `user`, la proyección pública que declara
 * `auth.user` en `server/runtime.ts` (o `null`), `loggedIn`, `can(permission)` (desde `2.1`), `pending`, `csrfToken` y las acciones
 * `logout(options?)`, `refresh()`, `logoutOthers()`, `sessions()` y `revokeSession(id)`. Se autoimporta en los `.meeko` y se llama mientras se ejecuta
 * el script de un componente; el estado es uno por aplicación.
 *
 * - **Qué llega al navegador.** Sin `auth.user`, sólo `loggedIn`: los datos de la sesión nunca
 *   salen del servidor. Con `auth.user`, sólo lo que esa función devuelve.
 * - **SSR e hidratación.** El servidor calcula el estado de la petición una vez y lo envía en el
 *   estado de la página, así que la hidratación pinta lo mismo. Una página con `cache` que lo lee con
 *   una sesión iniciada (o con autenticación propia) se envía con `no-store`.
 * - **Sincronización.** Se actualiza con el payload de cada navegación, cuando un inicio o un cierre
 *   de sesión con `api.*`, `rpc.*` o `useForm` cambia el token CSRF, y cuando otra pestaña cierra o
 *   inicia sesión (`BroadcastChannel`). Sólo reacciona a eventos: nunca consulta al servidor por
 *   temporizador, así que no mantiene viva una sesión inactiva.
 * - **Dispositivos.** `logout({ everywhere: true })` y `logoutOthers()` cierran las demás sesiones del
 *   usuario, y `sessions()` y `revokeSession(id)` las listan y revocan una a una. Exigen sesiones
 *   creadas con `context.session.create(data, { subject })`.
 *
 * @returns El estado de la sesión, compartido por toda la aplicación.
 * @throws {Error} Fuera de una aplicación de Meeko, o con `sessions: false` sin `isAuthenticated`
 * ni `auth.user` en `server/runtime.ts`.
 * @since 1.15.0
 * @example
 * ```html
 * <script lang="ts">
 * const auth = useAuth();
 * </script>
 * <template>
 *   <p if="auth.loggedIn.value">Hola, {auth.user.value?.name}</p>
 *   <button if="auth.loggedIn.value" type="button" bind:disabled="auth.pending.value" on:click="() => auth.logout({ redirect: '/' })">Salir</button>
 * </template>
 * ```
 * @see https://meekojs.com/docs/framework-auth-composable
 */
export function useAuth(): AuthState {
	const server = currentServerAuth()
	if (server) return useServerAuthState(server)
	const auth = browserAuth()
	if (auth) return auth.use()
	// A server render without a request context (a host's `createFrameworkHandler` without
	// `createContext`) has no session: nobody is logged in.
	if (serverAuthLoaded() && currentBrowser() === undefined) return useServerAuthState(anonymousServerAuth)
	throw new Error('useAuth() needs a running Meeko application: call it while a component script runs')
}
