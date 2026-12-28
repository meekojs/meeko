/** Copyable examples of the useLocalZone page. */
export const englishUseLocalZoneExamples = {
	usage: `const zone = useLocalZone()

const time = computed(() =>
	new Intl.DateTimeFormat('en', { timeStyle: 'short', timeZone: zone.value }).format(new Date(order.time)),
)`,
}
