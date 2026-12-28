import { formatDate } from '@meekojs/ui/runtime'

/** The amounts and the dates of the panel, as the language of the page writes them. */
export const useShopFormats = () => {
	const { locale } = useI18n()
	const whole = new Intl.NumberFormat(locale, { useGrouping: true })
	const cents = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, minimumFractionDigits: 2, useGrouping: true })

	return {
		formatDay: (day: string) => formatDate(day, 'date', locale),
		/** With its cents only when there are some. */
		formatMoney: (value: number) => `Bs ${(Number.isInteger(value) ? whole : cents).format(value)}`,
	}
}
