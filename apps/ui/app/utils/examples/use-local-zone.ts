/** Ejemplos copiables de la página de useLocalZone. */
export const useLocalZoneExamples = {
	usage: `const zone = useLocalZone()

const time = computed(() =>
	new Intl.DateTimeFormat('es', { timeStyle: 'short', timeZone: zone.value }).format(new Date(order.time)),
)`,
}
