import type { ReadonlySignal } from '../../core/reactivity'
import type { ThemeState, ThemeToggleContext, ThemeToggleState } from '../../shared/theme'

import { themeChoices } from '../../shared/theme'
import { browserTheme } from '../runtime/theme-browser'
import { currentServerTheme, useServerTheme } from '../runtime/theme-context'

function constant<T>(value: T): ReadonlySignal<T> {
	return Object.freeze({
		get value() {
			return value
		},
	})
}

/** The toggle of the request on the server, or of the mounted application in the browser. */
function themeToggleContext(): ThemeToggleContext {
	const server = currentServerTheme()
	if (server) {
		useServerTheme(server)
		return { state: server.state, config: server.config, known: constant(server.known), interactive: constant(false), pinned: constant(server.pinned) }
	}
	const theme = browserTheme()
	if (!theme) throw new Error('MEEK111: useThemeToggle() necesita theme en meeko.config.ts (theme: true) y una aplicación de Meeko en marcha')
	theme.use()
	return theme.toggle
}

/**
 * Devuelve lo que necesita un selector de tema propio, como `<UIThemeToggle>` de `@meekojs/ui`:
 * el estado de {@link useTheme}, las elecciones de la configuración en orden, los temas de
 * `"system"`, si el render conoce la elección del usuario y ya responde en el navegador, y el tema que
 * fija la página, si fija uno. Necesita `theme` en `meeko.config.ts` y se llama mientras se ejecuta el script de un componente.
 *
 * Para cambiar el tema sin JavaScript, el selector envía un `<form method="post"
 * action="/_meeko/theme">` con `theme` (la elección) y `return` (la URL actual). Para que el icono
 * correcto aparezca desde el primer frame, marque cada icono con `data-meeko-theme-icon` y la
 * elección que representa: la regla que añade `theme` a `<head>` oculta los demás.
 *
 * @returns El estado del selector, compartido por toda la aplicación.
 * @throws {Error} MEEK111 sin `theme` en la configuración o fuera de una aplicación de Meeko.
 * @since 1.8.0
 * @example
 * ```html
 * <script lang="ts">
 * import { useThemeToggle } from "@meekojs/meeko/framework";
 *
 * const toggle = useThemeToggle();
 * const next = computed(() => {
 *   const index = toggle.choices.indexOf(toggle.theme.theme.value);
 *   return toggle.choices[(index + 1) % toggle.choices.length];
 * });
 * </script>
 * <template>
 *   <form method="post" action="/_meeko/theme" on:submit="(event) => { event.preventDefault(); toggle.theme.set(next.value); }">
 *     <input type="hidden" name="theme" bind:value="next.value">
 *     <button type="submit">Cambiar tema</button>
 *   </form>
 * </template>
 * ```
 * @see https://meekojs.com/docs/framework#selector-de-tema-propio
 */
export function useThemeToggle(): ThemeToggleState {
	const { state, config, known, interactive, pinned } = themeToggleContext()
	return Object.freeze({
		theme: state as unknown as ThemeState,
		choices: Object.freeze(themeChoices(config)) as ThemeToggleState['choices'],
		system: config.system ? (Object.freeze({ light: config.system.light, dark: config.system.dark }) as ThemeToggleState['system']) : undefined,
		known,
		interactive,
		pinned: pinned as ThemeToggleState['pinned'],
	})
}
