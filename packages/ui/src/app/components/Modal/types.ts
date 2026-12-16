import type { ComponentArgs, ComponentName, ReadonlySignal, ResolvedComponent } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { UIButtonColor } from '../Button/theme'
import type { modalTheme } from './theme'

/** Nombres de componentes de aplicación que pueden abrirse como modales. */
export type ModalName = Extract<ComponentName, `Modal${string}`>
/** Pares correlacionados de nombre y props; conserva los requisitos de cada componente. */
export type ModalArgs = Extract<ComponentArgs, [name: ModalName, props: unknown]>
/** Componente listo para montar, con sus props ya resueltas. */
export interface ModalInstance {
	id: number
	component: ResolvedComponent<ModalName>
}
/** Gestor compartido por los descendientes de UIApp. */
export interface ModalContext {
	readonly instances: ReadonlySignal<ReadonlyMap<number, ModalInstance>>
	/**
	 * Devuelve undefined al cancelar. R es el contrato declarado por el consumidor. Mientras llega el código del componente,
	 * o lo que espera con `await`, se ve el fondo con un indicador de carga; se rechaza si alguno de los dos falla.
	 */
	open<R = unknown>(...request: ModalArgs): Promise<R | undefined>
	/**
	 * Pide una confirmación con un `<UIModal>` propio del paquete, sin registrar ningún componente:
	 * resuelve `true` sólo con el botón que acepta y `false` con cualquier otro cierre (cancelar, Esc,
	 * el fondo o el botón de cierre). Cada llamada decide una sola vez.
	 *
	 * @since 1.10.0
	 * @example
	 * ```ts
	 * const modal = useModal()
	 * if (await modal.confirm({ title: '¿Eliminar el proyecto?', color: 'danger', confirmLabel: 'Eliminar' })) remove()
	 * ```
	 */
	confirm(options: UIConfirmOptions): Promise<boolean>
	/**
	 * Abre un modal al cargar la página si un parámetro de la URL lo pide (`?ajustes=facturacion`), por ejemplo en el
	 * retorno de un pago o en un enlace externo. Llámalo en el setup de un componente dentro de `UIApp`: al montarse, si
	 * la URL trae `param`, `resolve` recibe su valor y devuelve lo que hay que abrir (como los argumentos de `open`) o
	 * `undefined` para ignorarlo, y el parámetro se quita de la URL, para que recargar no lo abra otra vez. Los demás
	 * parámetros y el fragmento se conservan. Quitarlo es una navegación del router, que sustituye la entrada del historial.
	 * En el servidor no hace nada.
	 *
	 * @since 2.0.0
	 * @example
	 * ```ts
	 * const modal = useModal()
	 * modal.openFromUrl('ajustes', (value) => (value === 'facturacion' ? ['ModalBilling', {}] : undefined), { history: true })
	 * ```
	 */
	openFromUrl(param: string, resolve: (value: string) => ModalArgs | undefined, options?: ModalUrlOptions): void
	dismiss(id: number): void
	dismissAll(): void
}
/** Opciones de `useModal().openFromUrl()`. */
export interface ModalUrlOptions {
	/**
	 * Con `true`, el modal abierto desde la URL añade una entrada al historial: «Atrás» lo cierra y cerrarlo de otro
	 * modo retira esa entrada. Por defecto, `false`.
	 */
	readonly history?: boolean
}
/** Operaciones de la instancia actual, disponibles dentro de un componente Modal…. */
export interface ModalInstanceContext<R = unknown> {
	readonly id: number
	close(result: R): void
	dismiss(): void
}
/**
 * Opciones de `useModal().confirm()`. Los textos de los botones salen de los mensajes de UI
 * (`modal.confirm` y `modal.cancel`) si no se pasan.
 *
 * @since 1.10.0
 * @example
 * ```ts
 * const options: UIConfirmOptions = { title: '¿Descartar los cambios?', description: 'No se pueden recuperar.', color: 'danger' }
 * ```
 */
export interface UIConfirmOptions {
	/** Obligatoria. Título y nombre accesible del diálogo. */
	readonly title: string
	/** Texto que explica la decisión, asociado con `aria-describedby`. */
	readonly description?: string
	/** Texto del botón que acepta; por defecto, el mensaje `modal.confirm`. */
	readonly confirmLabel?: string
	/** Texto del botón que rechaza; por defecto, el mensaje `modal.cancel`. */
	readonly cancelLabel?: string
	/**
	 * Color del botón que acepta, el de `<UIButton>`; `"primary"` por defecto. Con `danger`, para una acción
	 * destructiva, el foco empieza en el botón que rechaza; con cualquier otro, en el que acepta.
	 *
	 * @since 1.12.0 sustituye a `tone` (`tone: 'danger'` es `color: 'danger'`).
	 */
	readonly color?: UIButtonColor
	/** Ancho máximo del diálogo; `sm` por defecto. */
	readonly size?: 'sm' | 'md' | 'lg'
	/**
	 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`), la de `<UIModal surface>`:
	 * el diálogo es un sólido de ese color, con el texto que más contraste le da. Con `color: 'auto'`, el botón
	 * que acepta toma el acento de esa superficie. El diálogo lo pinta `UIApp`, no el sitio de la llamada, y hereda el contexto de la aplicación y no el de
	 * la superficie desde la que se llama; `surface` es la forma de llevar otro contexto.
	 *
	 * @since 1.15.0
	 * @example `await useModal().confirm({ title: '¿Activar el plan?', surface: '#7c3aed' })`
	 */
	readonly surface?: string
}

/** Una confirmación pendiente, tal como la pinta el host; uso interno. */
export interface ModalConfirmInstance {
	readonly id: number
	readonly options: UIConfirmOptions
}

export type ModalResolver = (...request: ModalArgs) => Promise<ResolvedComponent<ModalName>>

/** Motivo de cierre sin resultado del contenedor visual. */
export type ModalDismissReason = 'escape' | 'backdrop' | 'button' | 'native'

/**
 * Props de `<UIModal>`, un `<dialog>` modal nativo con título, cuerpo y pie opcional. El diálogo es una superficie
 * elevada: lo que lleva dentro (campos, botones con `color="auto"`) toma los colores del diálogo y no los de la página
 * ni los de la superficie que lo abrió. Si lo abre `useModal()`, lo pinta `UIApp`, no el sitio de la llamada.
 *
 * Si algo de dentro espera datos (`await useApi(…)`) al abrirlo, sólo se ven el fondo y un indicador de carga, y el modal
 * entra cuando está listo; Escape y el fondo cancelan. El snippet `loading` lo muestra al instante con ese estado dentro.
 * Al cerrarlo, lo que se ve no cambia hasta que termina la salida, aunque la aplicación reinicie el contenido.
 * @since 1.10.0
 * @example
 * ```html
 * <UIModal model="open" title="Renombrar" size="sm"><p>Contenido</p></UIModal>
 * ```
 */
export type UIModalProps = UIThemeProps<
	typeof modalTheme,
	{
		/** Nombre accesible del diálogo. */
		title: string
		/** Descripción asociada mediante `aria-describedby`. */
		description?: string
		/** Ancho máximo del diálogo; `md` por defecto. */
		size?: 'sm' | 'md' | 'lg'
		/** Permite descartar con Escape; `true` por defecto. */
		closeOnEscape?: boolean
		/** Permite descartar con un clic en el fondo; `true` por defecto. */
		closeOnBackdrop?: boolean
		/**
		 * Se consulta antes de descartar el modal con Escape, un clic en el fondo o el botón de cierre; si devuelve
		 * `false` (o una promesa que resuelve `false`) el modal sigue abierto y no se emite `close`. Recibe el motivo
		 * (`escape`, `backdrop` o `button`; nunca `native`). Mientras una promesa está pendiente, otras peticiones de
		 * cierre se ignoran. Cambiar `model` desde fuera, `useModal().dismiss()` o un cierre nativo (`<form method="dialog">`)
		 * no pasan por aquí.
		 *
		 * @since 1.16.0
		 * @example `<UIModal model="open" title="Editar" bind:beforeDismiss="() => !dirty.value || confirmDiscard()">…</UIModal>`
		 */
		beforeDismiss?: (reason: ModalDismissReason) => boolean | Promise<boolean>
		/** Muestra el botón de cierre; `true` por defecto. */
		closeButton?: boolean
		/** Nombre accesible del botón de cierre; usa los mensajes de UI por defecto. */
		closeLabel?: string
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el diálogo es un
		 * sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de
		 * él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`.
		 *
		 * @since 1.15.0
		 * @example `<UIModal title="Aviso" surface="#7c3aed" model="open">…</UIModal>`
		 */
		surface?: string
		/**
		 * Monta el contenido la primera vez que se abre, en lugar de con la página, y lo conserva al cerrar. Lo que
		 * carga (`await useApi(…)` en un componente del contenido) se pide entonces, con el indicador de carga sobre el
		 * fondo, o el snippet `loading` dentro del modal, mientras llega. Sin ella, el contenido va en el HTML del servidor.
		 *
		 * @since 2.1.0
		 * @example `<UIModal model="open" title="Editar" lazy><EditForm bind:id="id" /></UIModal>`
		 */
		lazy?: boolean
		/**
		 * Milisegundos que espera antes de pintar el estado de carga, para que una carga rápida no parpadee: por defecto,
		 * `--ui-duration-slow` para el indicador sobre el fondo y 0 para el snippet `loading`.
		 *
		 * @since 2.1.0
		 */
		loadingDelay?: number
		/** Clases adicionales del `<dialog>`; equivale a `ui.base`. */
		class?: string
	}
>
