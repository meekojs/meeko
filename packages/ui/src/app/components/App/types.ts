/**
 * Props de `<UIApp>`, el host de `useModal()` y `useToast()`: se monta una vez, alrededor de la aplicación.
 *
 * @since 1.16.0 `toastMax`.
 * @example `<UIApp bind:toastMax="3"><MeekoOutlet /></UIApp>`
 */
export interface UIAppProps {
	/**
	 * Cuántos avisos de `useToast()` muestra el host a la vez; `5` por defecto. Al pasar de ahí cierra el más antiguo que
	 * no sea persistente (`duration: 0`), nunca el último añadido. `0` y `Infinity` quitan el límite; un valor negativo o
	 * `NaN` vuelve al de por defecto, y uno con decimales se redondea hacia abajo (mínimo 1). Si lo bajas con avisos a la
	 * vista, el host retira los que sobran al momento.
	 *
	 * @since 1.16.0
	 * @example `<UIApp bind:toastMax="3"><MeekoOutlet /></UIApp>`
	 */
	toastMax?: number
}
