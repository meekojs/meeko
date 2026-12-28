import { formatDate } from '@meekojs/ui/runtime'

/** The amounts and the dates of the panel, as the language of the page writes them. */
export const useShopFormats = () => {
	const { locale } = useI18n()
	const money = new Intl.NumberFormat(locale, { useGrouping: true })

	return {
		formatDay: (day: string) => formatDate(day, 'date', locale),
		formatMoney: (value: number) => `Bs ${money.format(value)}`,
	}
}
