export interface SaleRow {
	id: string
	/** `null` while it is written again. */
	amount: null | number
}

export const PAY_WAYS = ['cash', 'card', 'qr'] as const

export type PayWay = (typeof PAY_WAYS)[number]

/** How each way to pay is called, and what to do with it. */
export const payWays = (t: Translate) =>
	({
		card: { label: t('demoDashboard.pay.card'), note: t('demoDashboard.pay.cardNote') },
		cash: { label: t('demoDashboard.pay.cash'), note: '' },
		qr: { label: t('demoDashboard.pay.qr'), note: t('demoDashboard.pay.qrNote') },
	}) as const satisfies Record<PayWay, object>

export interface Payment {
	change: number
	total: number
	way: PayWay
}

/** The notes that somebody rounds up to. */
const NOTES = [50, 100, 200]

/** What somebody is likely to pay with: exactly that, or the next round amounts. */
export const cashOptions = (total: number) => [...new Set([total, ...NOTES.map((note) => Math.ceil(total / note) * note)])].sort((one, other) => one - other)

/** What is given back, or what is missing when it is negative. To the cent, which is what there is. */
export const changeOf = (total: number, received: number) => Math.round((received - total) * 100) / 100
