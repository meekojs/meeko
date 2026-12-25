import type { ReadonlySignal } from '../../core/reactivity'
import type { RelativeTimeOptions } from '../../shared/relative-time'

import { computed, effect, findContext, signal, untrack } from '../../core/reactivity'
import { i18nContext } from '../../shared/i18n'
import { formatRelativeTime } from '../../shared/relative-time'
import { reader } from '../runtime/head'
import { onMounted } from '../runtime/lifecycle'
import { documentLangKey, now, syncClock, unwatchTime, watchTime } from '../runtime/relative-time-clock'
import { findState, StateSealedError } from '../runtime/state'
import { currentBrowser } from './useStorage'

/** What the first paint uses, on the server and in the browser that hydrates it. */
interface Reference {
	readonly now: number
	readonly locale: string
}

const REFERENCE_KEY = 'meeko:relative-time'

function createReference(): Reference {
	return { now: Date.now(), locale: findContext(documentLangKey) ?? (currentBrowser()?.document.documentElement.lang || 'en') }
}

/** The server's reference travels in the application state; without one, it is this render's own. */
function firstReference(): Reference {
	try {
		return untrack(() => findState(REFERENCE_KEY, createReference)?.value) ?? createReference()
	} catch (error) {
		// A region rendered after the page was sent cannot add it to the payload.
		if (error instanceof StateSealedError) return createReference()
		throw error
	}
}

/**
 * Devuelve una señal de sólo lectura con la distancia de `date` a «ahora» («hace 5 minutos»,
 * «ayer»), escrita como {@link formatRelativeTime} y actualizada sola mientras el componente está
 * montado. Se autoimporta en los `.meeko` y se llama mientras se ejecuta el script de un componente.
 *
 * - Todas las instancias comparten un temporizador: cada segundo mientras alguna fecha está a menos
 *   de un minuto y cada minuto después. Se detiene con la pestaña oculta y al desmontar la última.
 * - En SSR no hay temporizadores. La hidratación pinta el mismo texto que el servidor, porque usa su
 *   «ahora» y su idioma, que viajan en el estado; después se pone al día.
 * - Sin `locale` usa el idioma de `useI18n()`, o el `lang` del documento, o `'en'`.
 *
 * @param date Fecha (`Date`, milisegundos o texto), o una señal o un getter que la devuelven.
 * @param options Las de {@link formatRelativeTime}, sin `now`.
 * @returns La señal con el texto; vacío si la fecha no es válida.
 * @throws {Error} Fuera del script de un componente.
 * @since 2.11.0
 * @example
 * ```html
 * <script lang="ts">
 * const props = defineProps<{ createdAt: string }>();
 * const when = useRelativeTime(() => props.createdAt, { locale: "es" });
 * </script>
 * <template><time bind:datetime="props.createdAt">{when.value}</time></template>
 * ```
 */
export function useRelativeTime(date: Date | number | string | ReadonlySignal<Date | number | string> | (() => Date | number | string), options: Omit<RelativeTimeOptions, 'now'> = {}): ReadonlySignal<string> {
	const read = reader<Date | number | string>(date)
	const reference = firstReference()
	const locale = options.locale ?? findContext(i18nContext)?.locale ?? reference.locale
	const mounted = signal(false)
	const time = computed(() => new Date(read()).getTime())
	const text = computed(() => formatRelativeTime(time.value, { ...options, locale, now: mounted.value ? now.value : reference.now }))
	onMounted(() => {
		const entry = { time: Number.NaN }
		syncClock()
		mounted.value = true
		effect(() => {
			entry.time = time.value
			watchTime(entry, currentBrowser()?.document)
		})
		return () => unwatchTime(entry)
	})
	return text
}
