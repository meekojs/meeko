import type { UIThemeProps } from '../../types/theme'
import type { CalendarMode, CalendarModel, FirstWeekday } from '../../utils/calendar'
import type { UIDateRangeValue } from '../DateRange/types'
import type { calendarTheme } from './theme'

export type { CalendarMode, CalendarModel, FirstWeekday, UIDateRangeValue }

/**
 * Props de `<UICalendar>`, un calendario mensual en línea: la rejilla del patrón «Date Picker Dialog» de la WAI-ARIA
 * (`role="grid"` con los días de la semana en la cabecera y un botón por fecha). Las flechas mueven el foco por días,
 * `Re Pág` y `Av Pág` por meses (con `Mayús`, por años), `Inicio` y `Fin` al principio y al final de la semana, y sólo
 * una fecha es parada de `Tab`. Tiene tres modos, que deciden el tipo del modelo `value` (`model:value`):
 * `single` (por defecto), una fecha `YYYY-MM-DD` o `''`, el mismo formato que `<UIDateRange>`; `range`, un
 * `{ from, to }` (`UIDateRangeValue`), cuyo primer clic fija el inicio y el segundo el final; y `multiple`, la lista de
 * fechas elegidas. El mes visible es el modelo `month` (`model:month`, `YYYY-MM`): sin él, el de la fecha elegida o el de
 * hoy. Nombres de meses y de días, número de cada día y primer día de la semana salen de `Intl` con el idioma del
 * documento, como los mensajes de UI. Al pintar nunca lee el reloj: sin `today`, ni mes ni fecha elegida, el servidor
 * pinta la rejilla vacía y el mes de hoy aparece al montar. `ui` añade clases a sus slots: `base`, `months`, `month`,
 * `header`, `title`, `nav`, `navSpacer`, `navIcon`, `grid`, `weekday`, `cell`, `day` y `empty`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UICalendar label="Entrega" model:value="date" min="2026-01-01" bind:today="today" />
 * <UICalendar label="Periodo" mode="range" bind:numberOfMonths="2" model:value="period" bind:maxDays="31" />
 * <UICalendar label="Días libres" mode="multiple" model:value="days" bind:isDisabled="isWeekend" />
 * ```
 */
export type UICalendarProps<Mode extends CalendarMode = 'single'> = UIThemeProps<
	typeof calendarTheme,
	{
		/** `single` (una fecha, por defecto), `range` (inicio y final) o `multiple` (cualquier número). Decide el tipo del modelo `value`. */
		mode?: Mode
		/** Con `single` o `multiple`, elegir de nuevo una fecha elegida no la suelta: siempre queda una. */
		required?: boolean
		/** Primera fecha que se puede elegir (`YYYY-MM-DD`); las anteriores quedan con `aria-disabled` y el botón del mes anterior se detiene. */
		min?: string
		/** Última fecha que se puede elegir (`YYYY-MM-DD`). */
		max?: string
		/** Con `range`, los días que puede tener el rango, contando el primero y el último; un segundo clic que lo supere empieza un rango nuevo. */
		maxDays?: number
		/** Fechas que no se pueden elegir además de las de `min` y `max`: recibe `YYYY-MM-DD`. Siguen siendo parada del teclado, con `aria-disabled`. */
		isDisabled?: (date: string) => boolean
		/**
		 * «Hoy» (`YYYY-MM-DD`): la fecha que lleva `aria-current="date"` y el mes inicial cuando no hay otro. Pásalo desde el
		 * servidor para que el HTML ya traiga el mes. Sin él, el componente nunca lee el reloj al pintar: sin mes ni fecha
		 * elegida pinta la rejilla sin fechas (`aria-busy`) y, al montar, usa la fecha local del navegador.
		 */
		today?: string
		/** Meses que se ven a la vez, uno o dos; `1` por defecto. */
		numberOfMonths?: 1 | 2
		/** Primer día de la semana, de `1` (lunes) a `7` (domingo). Por defecto, el del idioma del documento (`Intl.Locale#getWeekInfo`). */
		firstDay?: FirstWeekday
		/** Muestra las fechas de los meses vecinos en las semanas de los bordes. Por defecto sí con un mes y no con dos. */
		outsideDays?: boolean
		/** Siempre seis semanas por mes, para que el alto no cambie al pasar de mes; `true` por defecto. */
		fixedWeeks?: boolean
		/** Desactiva el calendario: no se elige nada ni se cambia de mes. */
		disabled?: boolean
		/** Nombre accesible del calendario (`aria-label` del grupo); por defecto, el mensaje `calendar.label`. */
		label?: string
		/** `id` de un título visible que nombra al calendario (`aria-labelledby`), en lugar de `label`. */
		labelledBy?: string
		/** `id` del elemento raíz. */
		id?: string
		/**
		 * Marca la fecha que es parada de `Tab` con `autofocus`: el foco entra en ella cuando el calendario se muestra en un
		 * popover o un diálogo, como hace `<UIDatePicker>`.
		 */
		autofocus?: boolean
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>

/**
 * Lo que `<UICalendar>` pasa a su evento `change`: la fecha elegida (`single`; `''` si se soltó), el rango completo
 * (`range`; sólo cuando tiene inicio y final) o la lista de fechas (`multiple`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * function save(value: CalendarModel<'range'>) {
 *   console.log(value.from, value.to)
 * }
 * ```
 */
export type UICalendarChange<Mode extends CalendarMode = CalendarMode> = CalendarModel<Mode>
