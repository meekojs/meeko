/** Lado del disparador en el que se abre el contenido. */
export type PopoverSide = 'top' | 'bottom' | 'left' | 'right'

/**
 * Posición del contenido respecto al disparador: un lado y, opcionalmente, la alineación con su
 * borde inicial (`-start`) o final (`-end`). `"bottom-start"` abre debajo, alineado a la izquierda.
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover placement="right-start"><snippet name="trigger">Más</snippet>…</UIPopover>
 * ```
 */
export type PopoverPlacement = PopoverSide | `${PopoverSide}-start` | `${PopoverSide}-end`

/**
 * Comportamiento del contenido, el valor de su atributo `popover`: `"auto"` se cierra al pulsar
 * fuera y con `Esc`; `"manual"` sólo se cierra desde el disparador, `Esc` o el modelo; `"hint"` es
 * un tooltip que se abre al pasar el puntero o al enfocar el disparador, sin robar el foco.
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover mode="hint"><snippet name="trigger">?</snippet>Ayuda contextual</UIPopover>
 * ```
 */
export type PopoverMode = 'auto' | 'manual' | 'hint'

/**
 * Patrón ARIA del contenido: `"menu"` (con `menuitem`, flechas y búsqueda por letras),
 * `"dialog"` (el foco entra en el contenido) o `"tooltip"` (por defecto con `mode="hint"`).
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover role="dialog" label="Filtros"><snippet name="trigger">Filtrar</snippet>…</UIPopover>
 * ```
 */
export type PopoverRole = 'menu' | 'dialog' | 'tooltip'

/**
 * Atributos del disparador propio de `<UIPopover>`, el parámetro `trigger` del snippet `anchor`.
 * Cada clave es el nombre del atributo, así que el objeto sirve tal cual para `bind="trigger"`, en un
 * elemento o en un componente propio como `<AppButton bind="trigger">` que declare esas props y las
 * ponga en su botón; `<UIButton bind="trigger">` y `<UIIconButton bind="trigger">` ya lo hacen, y conservan el
 * anclaje, `aria-expanded`, el foco de vuelta y el funcionamiento sin JavaScript. `<UIPopover>` encuentra el elemento por su `id` al montarse y le añade el
 * teclado y el anclaje.
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover role="menu">
 *   <snippet name="anchor" params="trigger">
 *     <button type="button" class="avatar" bind="trigger"><img src="/me.png" alt="Mi cuenta"></button>
 *   </snippet>
 *   <button role="menuitem">Perfil</button>
 * </UIPopover>
 * ```
 */
export interface PopoverTrigger {
	/** `id` del disparador: `<UIPopover>` lo busca con él para anclar el contenido. */
	readonly id: string
	/** `popovertarget` para un `<button>`: abre y cierra el contenido sin JavaScript. Sin valor con `mode="hint"`. */
	readonly popovertarget: string | undefined
	/** `aria-controls`: el `id` del contenido. Sin valor con `mode="hint"`. */
	readonly 'aria-controls': string | undefined
	/** `aria-expanded`: `"true"` mientras el contenido está abierto. Sin valor con `mode="hint"`. */
	readonly 'aria-expanded': 'true' | 'false' | undefined
	/** `aria-haspopup` según `role`: `"menu"` o `"dialog"`. */
	readonly 'aria-haspopup': 'menu' | 'dialog' | undefined
	/** `aria-describedby` de un tooltip (`mode="hint"`, o la prop `tooltip`): el `id` del tooltip. */
	readonly 'aria-describedby': string | undefined
	/**
	 * `interestfor` de un tooltip (`mode="hint"`): el `id` del contenido. En un `<button>` o un enlace, el
	 * navegador que lo admite abre y cierra el tooltip por su cuenta; sin este atributo, o en otro elemento,
	 * lo hace `<UIPopover>`, con el mismo resultado.
	 * @since 1.8.0
	 */
	readonly interestfor: string | undefined
}

/**
 * Detalle del evento `toggle` de `<UIPopover>`, que se emite cada vez que el contenido se abre
 * o se cierra, por el usuario o por el modelo.
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover on:toggle="(event) => opened.value = event.open">…</UIPopover>
 * ```
 */
export interface PopoverToggleEvent {
	/** `true` si el contenido acaba de abrirse. */
	readonly open: boolean
}

/**
 * Snippets de `<UIPopover>`: el contenido suelto (`default`) va dentro del elemento con
 * `popover`; `trigger` es el contenido del `<button>` disparador que pinta Meeko, y `anchor`
 * sustituye ese botón por un disparador propio, con sus atributos en el parámetro.
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover><snippet name="trigger">Opciones ▾</snippet><p>Contenido</p></UIPopover>
 * ```
 */
export interface PopoverSnippets {
	/** El contenido del popover. */
	default?: []
	/** El contenido del `<button>` disparador que pinta Meeko. */
	trigger?: []
	/** Un disparador propio, en lugar del botón: recibe sus atributos en {@link PopoverTrigger}. */
	anchor?: [trigger: PopoverTrigger]
	/**
	 * Lo que se pinta en lugar del contenido mientras carga (un componente de dentro con `await useApi(…)`); sin él, un
	 * esqueleto. El estado de carga se activa con `lazy` o con este snippet o `error`.
	 *
	 * @since 2.2.0
	 */
	loading?: []
	/**
	 * Lo que se pinta cuando el contenido no se pudo cargar, con el error y `retry`, que vuelve a cargarlo; sin él, un aviso
	 * con «Reintentar».
	 *
	 * @since 2.2.0
	 */
	error?: [error: Error, retry: () => void]
}

/**
 * Las clases adicionales por slot de `<UIPopover>` y de `<UITooltip>`, la prop `ui`.
 *
 * @since 2.2.0
 * @example
 * ```ts
 * const ui: PopoverSlots = { base: 'max-w-sm', trigger: 'w-full justify-between' }
 * ```
 */
export type PopoverSlots = {
	/** El contenido, el elemento con `popover`. */
	readonly base?: string | undefined
	/** El `<button>` disparador que pinta Meeko. */
	readonly trigger?: string | undefined
}

/**
 * Props de la etiqueta propia `<UIPopover>`: un contenido en la capa superior (`popover`),
 * anclado a su disparador con *CSS anchor positioning*; un navegador que no lo tenga lo abre sin
 * anclar. El contenido es una superficie elevada (`ui-surface-raised`): lo que lleva dentro toma sus colores y no
 * los de la página ni los de la superficie donde se abrió. El modelo por defecto (`model="open"`) es la señal de apertura. Se
 * autoimporta en `app/` como el resto de tipos de las etiquetas.
 * @since 1.8.0
 * @example
 * ```html
 * <UIPopover placement="bottom-start" bind:offset="8" model="open" role="menu">
 *   <snippet name="trigger">Opciones ▾</snippet>
 *   <button role="menuitem" on:click="rename">Renombrar</button>
 *   <button role="menuitem" on:click="remove">Eliminar</button>
 * </UIPopover>
 * ```
 */
export interface UIPopoverProps {
	/** `"auto"` (por defecto), `"manual"` o `"hint"`; véase {@link PopoverMode}. */
	readonly mode?: PopoverMode
	/** Dónde se abre respecto al disparador; `"bottom-start"` por defecto. */
	readonly placement?: PopoverPlacement
	/** Separación en píxeles entre el disparador y el contenido; `0` por defecto. */
	readonly offset?: number
	/** Patrón ARIA del contenido; con `mode="hint"`, `"tooltip"` por defecto. */
	readonly role?: PopoverRole
	/** `aria-label` del contenido. Sin ella, un menú o un diálogo se nombran con el disparador. */
	readonly label?: string
	/**
	 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la
	 * superficie elevada: el contenido es un sólido de ese color, con el texto que más contraste le da, y lo que
	 * lleva dentro toma colores derivados de él. Va en `--ui-surface-source`, con la clase `ui-surface`.
	 * @since 1.15.0
	 * @example `<UIPopover surface="#7c3aed"><snippet name="trigger">Plan</snippet>Contenido</UIPopover>`
	 */
	readonly surface?: string
	/** Clases del contenido, el elemento con `popover`; equivale a `ui.base`. */
	readonly class?: string
	/**
	 * Clases adicionales por slot: `base`, el contenido (el elemento con `popover`), y `trigger`, el `<button>` disparador
	 * que pinta Meeko. Un disparador propio (el snippet `anchor`) lleva sus propias clases.
	 *
	 * @since 2.2.0
	 * @example `<UIPopover bind:ui="{ trigger: 'w-full justify-between' }"><snippet name="trigger">Filtros</snippet>…</UIPopover>`
	 */
	readonly ui?: PopoverSlots
	/**
	 * Nombre anterior de `ui.trigger`: clases del `<button>` disparador que pinta Meeko, que se suman a las de `ui.trigger`.
	 *
	 * @deprecated Usa `ui.trigger`; `triggerClass` desaparece en la 3.0.
	 */
	readonly triggerClass?: string
	/** `id` del disparador; por defecto, uno de `useId`. Con un disparador propio, el `id` que lleva. */
	readonly triggerId?: string
	/** Con `true`, el contenido mide al menos lo que el disparador (`anchor-size(width)`). */
	readonly matchWidth?: boolean
	/**
	 * Monta el contenido la primera vez que se abre, en lugar de con la página, y lo conserva al cerrar. Lo que carga
	 * (`await useApi(…)` en un componente del contenido) se pide entonces, con el snippet `loading` mientras llega. Sin
	 * ella, el contenido va en el HTML del servidor. Un popover que se abre sin JavaScript (`popovertarget`) no monta su
	 * contenido hasta hidratar.
	 *
	 * @since 2.2.0
	 * @example `<UIPopover lazy role="dialog" label="Avisos"><snippet name="trigger">Avisos</snippet><Notices /></UIPopover>`
	 */
	readonly lazy?: boolean
	/**
	 * Milisegundos que espera antes de pintar `loading`, para que una carga rápida no parpadee; 0 por defecto.
	 *
	 * @since 2.2.0
	 */
	readonly loadingDelay?: number
	/**
	 * Con `mode="hint"`, milisegundos que el puntero espera sobre el disparador antes de abrir; `300` por defecto.
	 *
	 * @since 1.18.0 sustituye a `delay`, retirada en la 2.0.
	 * @example `<UIPopover mode="hint" bind:openDelay="150">…</UIPopover>`
	 */
	readonly openDelay?: number
	/** Con `mode="hint"`, milisegundos antes de cerrar al salir el puntero; `150` por defecto. */
	readonly closeDelay?: number
	/**
	 * Texto de un tooltip en el disparador (el botón que pinta Meeko o el del snippet `anchor`): lo envuelve con
	 * `<UITooltip>` y añade a {@link PopoverTrigger} su `aria-describedby` e `interestfor`, que el disparador propio
	 * debe llevar. No es el nombre accesible: un disparador de sólo icono necesita su `aria-label`.
	 *
	 * @since 2.0.0
	 * @example `<UIPopover tooltip="Filtros"><snippet name="trigger">…</snippet>…</UIPopover>`
	 */
	readonly tooltip?: string
	/** Dónde se abre el tooltip del disparador; `"top"` por defecto. */
	readonly tooltipPlacement?: PopoverPlacement
}

/**
 * Lo que `<UIPopover>` expone a una `ref:` del padre: abrir, cerrar y alternar desde código.
 * @since 1.8.0
 * @example
 * ```ts
 * const menu = useElementRef("menu");
 * function openMenu(): void { menu.value?.show(); }
 * ```
 */
export interface PopoverExposed {
	/** Abre el contenido. */
	show(): void
	/** Cierra el contenido. */
	hide(): void
	/** Abre el contenido si está cerrado y lo cierra si está abierto. */
	toggle(): void
}
