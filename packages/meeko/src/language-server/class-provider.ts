/** La decisión de delegar las clases en un proveedor externo, sin las dependencias del servidor. */
import type { ClassProvider } from '../modules/define-meeko-module'

/**
 * Ajustes `meeko.classes` del editor y el estado de las extensiones que atienden las clases de los
 * proveedores externos que declara el proyecto (véase `ClassProvider`).
 */
export interface ClassSettings {
	readonly completion?: 'auto' | 'on' | 'off'
	readonly hover?: 'auto' | 'on' | 'off'
	readonly definition?: boolean
	/**
	 * Ids de las extensiones del editor que están activas entre las que nombran los proveedores
	 * declarados (`vscode` de cada uno), como `["bradlc.vscode-tailwindcss"]`. Lo envían los
	 * clientes desde `1.12`, también vacío: su presencia indica un cliente que conoce los
	 * proveedores, y entonces se ignora `tailwindActive`.
	 * @since 1.12.0
	 */
	readonly activeExtensions?: readonly string[]
	/**
	 * Señal de los clientes anteriores a `1.12`: la extensión Tailwind CSS IntelliSense está activa.
	 * Sólo cuenta sin `activeExtensions`; véase {@link classProviderActive}.
	 * @deprecated Use `activeExtensions`.
	 */
	readonly tailwindActive?: boolean
}

/** The extension that the `tailwindActive` of a client before 1.12 stands for. */
const legacyExtension = 'bradlc.vscode-tailwindcss'

/**
 * Whether an external class provider of the project attends its generated classes in the editor:
 * one of `providers` names an extension that the client reports active. A client before 1.12 only
 * sends `tailwindActive`, which stands for the Tailwind CSS IntelliSense extension: it counts for a
 * provider that names that extension and, so that such a client keeps the delegation it had, also
 * when the project declares no provider at all (the server no longer looks for Tailwind in the
 * project). A project that declares other providers only gets what they name.
 */
export function classProviderActive(settings: ClassSettings, providers: readonly ClassProvider[]): boolean {
	const active = Array.isArray(settings.activeExtensions) ? settings.activeExtensions.filter((id): id is string => typeof id === 'string').map((id) => id.toLowerCase()) : undefined
	if (active) return providers.some((provider) => provider.vscode?.some((id) => active.includes(id.toLowerCase())))
	if (settings.tailwindActive !== true) return false
	return !providers.length || providers.some((provider) => provider.vscode?.some((id) => id.toLowerCase() === legacyExtension))
}
