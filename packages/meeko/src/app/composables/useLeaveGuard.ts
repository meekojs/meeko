import { findContext } from '../../core/reactivity'
import { leaveGuardsKey } from '../runtime/leave-guards'
import { whenMounted } from '../runtime/lifecycle'

/**
 * Pregunta antes de salir de la página mientras `active` devuelva `true`, como con un formulario
 * con cambios sin guardar. Se autoimporta en los componentes y composables de `app/`.
 *
 * - **Navegación de la aplicación.** Pregunta en los enlaces, en `navigate()` y con atrás y
 *   adelante. Si se rechaza, la página y su URL siguen como estaban. Un cambio de fragmento o una
 *   navegación `shallow` no preguntan, porque la página sigue montada.
 * - **Recargar, cerrar la pestaña o ir a otro sitio.** El navegador muestra su propio aviso, con un
 *   texto que la página no puede cambiar, y no llama a `confirm`.
 * - **Duración.** Se quita al desmontar el componente. En SSR no hace nada.
 *
 * Con varios en la misma página, pregunta cada uno que esté activo hasta que uno se rechace.
 *
 * @param active Si salir ahora perdería algo. Se consulta en el momento de salir.
 * @param confirm Hace la pregunta y devuelve `true` para salir. Sin ella, `window.confirm` con un
 * texto en español o en inglés, según el `lang` del documento.
 * @throws {Error} Fuera del código de un componente o de un composable.
 * @since 2.2.0
 * @example
 * ```html
 * <script lang="ts">
 * const modal = useModal();
 * useLeaveGuard(
 *   () => form.dirty.value,
 *   () => modal.confirm({ title: "¿Salir sin guardar?", color: "danger" }),
 * );
 * </script>
 * ```
 * @see https://meekojs.com/docs/routing-navigation-reference#navegación-programática
 */
export function useLeaveGuard(active: () => boolean, confirm?: () => boolean | Promise<boolean>): void {
	const guards = findContext(leaveGuardsKey)
	whenMounted(() => guards?.add({ active, confirm }))
}
