import type { UIActionAppearance, UIAnchorAttributes, UIForwardedAttributes, UILinkTargetProps, UIOptionalRouteTarget, UIRouteResolveProps, UIRouteTarget } from '../../types/action'
import type { UIButtonColor, UIButtonElevation, UIButtonRadius, UIButtonSize, UIButtonVariant, UIButtonWidth } from './theme'

/** Los atributos de {@link UIAnchorAttributes} prohibidos en un `<button>`. */
type NoAnchorAttributes = { readonly [Name in keyof UIAnchorAttributes]?: never }

export type { UIButtonColor, UIButtonElevation, UIButtonRadius, UIButtonSize, UIButtonVariant, UIButtonWidth }

/** `<UIButton to>`: navega a una ruta de la aplicación con `<MeekoLink>`. */
export type UIButtonRouteProps = UIRouteTarget &
	UILinkTargetProps &
	UIRouteResolveProps &
	UIAnchorAttributes & {
		readonly href?: never
		readonly type?: never
		readonly disabled?: never
	}

/** `<UIButton to>` con un destino que puede faltar: sin él, un `<button>` que sólo admite lo de un enlace. */
export type UIButtonOptionalRouteProps = UIOptionalRouteTarget &
	UILinkTargetProps &
	UIRouteResolveProps &
	UIAnchorAttributes & {
		readonly href?: never
		readonly type?: never
		readonly disabled?: never
	}

/** `<UIButton href>`: un `<a>` a cualquier URL. */
export interface UIButtonAnchorProps extends UILinkTargetProps, UIAnchorAttributes {
	/** URL de destino; pinta un `<a>`. */
	readonly href: string
	readonly to?: undefined
	readonly params?: never
	readonly search?: never
	readonly resolve?: never
	readonly type?: never
	readonly disabled?: never
}

/** `<UIButton>` sin `to` ni `href`: un `<button>` nativo. */
export interface UIButtonNativeProps extends NoAnchorAttributes {
	/** Nombre del submitter enviado por el formulario. */
	readonly name?: string
	/** Valor del submitter. */
	readonly value?: string
	/** ID del formulario asociado. */
	readonly form?: string
	/**
	 * `id` del contenido de un popover que este botón abre y cierra sin JavaScript. Lo pone `bind="trigger"` en el
	 * snippet `anchor` de `<UIPopover>`, `<UIHoverCard>` o `<UITooltip>` (`PopoverTrigger`), así que `<UIButton>` y
	 * `<UIIconButton>` sirven de disparador sin más.
	 *
	 * @since 2.2.0
	 */
	readonly popovertarget?: string | undefined
	/** Comportamiento en un formulario; `"button"` por defecto, así que nunca envía sin pedirlo. */
	readonly type?: 'button' | 'submit' | 'reset'
	/** Desactiva el botón nativo: no recibe foco ni clics. */
	readonly disabled?: boolean
	readonly to?: undefined
	readonly params?: never
	readonly search?: never
	readonly resolve?: never
	readonly href?: never
	readonly target?: never
	readonly rel?: never
	readonly download?: never
}

/** `pressed` sólo existe en un `<button>`: un enlace no es un conmutador. */
export interface UIToggleLinkState {
	readonly pressed?: never
}

/** `pressed` de un `<button>` conmutador. */
export interface UIToggleState {
	/**
	 * Estado de un conmutador: pinta `aria-pressed` (`"true"` o `"false"`) y el aspecto de activo. Sin ella,
	 * el botón no es un conmutador y no lleva `aria-pressed`.
	 *
	 * @since 1.11.0 en `<UIButton>`; en `<UIIconButton>`, desde 1.10.0.
	 */
	readonly pressed?: boolean
}

/**
 * Props de `<UIButton>`, una acción con tres formas y el mismo aspecto: con `to` navega a una ruta
 * de la aplicación con `<MeekoLink>` (navegación del cliente, `params` y `search` tipados), con
 * `href` es un `<a>` (`target`, `rel` y `download`) y sin ninguno es un `<button>` (`type`, por
 * defecto `"button"`, `disabled` y, en un conmutador, `pressed`). Las combinaciones que no tienen sentido son errores de tipos:
 * `to` con `href`, `type` o `disabled` en un enlace, `target` o `hreflang` en un botón. Un enlace
 * no se puede deshabilitar: no lo pinte, o use un `<button disabled>`. Los atributos de
 * {@link UIForwardedAttributes} (`id`, `title`, `aria-*`, `data-*`…) llegan al elemento, y los de
 * {@link UIAnchorAttributes} (`hreflang`…), a un enlace. Con `to`, el `href` pasa por los
 * resolvedores de enlaces de la aplicación, como en `<MeekoLink>` (`bind:resolve="false"` lo evita).
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIButton to="/users/[id]" bind:params="{ id: user.id }">Perfil</UIButton>
 * <UIButton href="https://github.com/meekojs/meeko" target="_blank" variant="outline" color="neutral">GitHub</UIButton>
 * <UIButton type="submit" bind:disabled="saving.value" on:click="save">Guardar</UIButton>
 * <UIButton variant="outline" bind:pressed="paid.value" on:click="() => (paid.value = !paid.value)">Pagadas</UIButton>
 * ```
 */
export type UIButtonProps = ((UIButtonAnchorProps & UIToggleLinkState) | (UIButtonNativeProps & UIToggleState) | (UIButtonRouteProps & UIToggleLinkState) | (UIButtonOptionalRouteProps & UIToggleLinkState)) &
	UIActionAppearance &
	UIForwardedAttributes & {
		/** Ocupado: anuncia el estado y bloquea la activación. Conserva el texto visible. */
		readonly loading?: boolean
		/** Contenido sólo de icono: requiere un nombre accesible. */
		readonly iconOnly?: boolean
		/**
		 * Nombre accesible, necesario para `iconOnly`; sin él, el texto del botón. Es el mismo nombre que en `<UIIconButton>`.
		 *
		 * @since 2.0.0
		 */
		readonly label?: string
		/**
		 * Nombre anterior de `label`; `label` gana.
		 *
		 * @deprecated Usa `label`; `ariaLabel` desaparece en la 3.0.
		 */
		readonly ariaLabel?: string
	} & (
		| { readonly iconOnly?: false }
		| { readonly iconOnly?: boolean; readonly label: string }
		| { readonly iconOnly?: boolean; readonly ariaLabel: string }
		| {
				/** Nombre accesible, alternativa a `label`. */
				readonly 'aria-label': string
				readonly iconOnly?: boolean
		  }
	)
