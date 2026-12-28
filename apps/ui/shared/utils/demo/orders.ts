import { addDays } from '@meekojs/ui/runtime'

export type OrderState = 'cancelled' | 'delivered' | 'pending' | 'sent'

export interface OrderLine {
	id: string
	amount: number
	name: string
	price: number
}

export interface Order {
	id: string
	/** Where it goes, which may not be where the client lives. */
	address: string
	client: Client
	/** `2026-12-27` */
	date: string
	lines: readonly OrderLine[]
	state: OrderState
}

/** How each one is called, with the color of its UIBadge, in the order they come. */
export const orderStates = (t: Translate) =>
	({
		cancelled: { label: t('demoDashboard.states.cancelled'), status: 'neutral' },
		delivered: { label: t('demoDashboard.states.delivered'), status: 'success' },
		pending: { label: t('demoDashboard.states.pending'), status: 'warning' },
		sent: { label: t('demoDashboard.states.sent'), status: 'info' },
	}) as const satisfies Record<OrderState, object>

/** To the cent: `3 * 1.35 + 1.95` is not exactly 6. */
export const roundMoney = (value: number) => Math.round(value * 100) / 100

export const orderTotal = ({ lines }: Pick<Order, 'lines'>) => roundMoney(lines.reduce((total, { amount, price }) => total + amount * price, 0))

/** What is said of some orders, such as those of a client. The cancelled ones are not money. */
export const summarizeOrders = (orders: readonly Pick<Order, 'date' | 'lines' | 'state'>[]) => ({
	count: orders.length,
	/** The day of the last one. */
	last:
		orders
			.map(({ date }) => date)
			.sort()
			.at(-1) ?? null,
	total: roundMoney(orders.filter(({ state }) => state !== 'cancelled').reduce((total, order) => total + orderTotal(order), 0)),
})

/** The first client orders the most, and the last one has not ordered anything yet. */
const clientOf = (clients: readonly Client[], index: number) => clients[index % 3 === 0 ? 0 : 1 + (index % (clients.length - 2))]!

/** The orders have the first products, this many of each one. */
const ordersOf = (products: readonly Product[], clients: readonly Client[]): Order[] => {
	const lines = [4, 1, 2, 1].map((amount, place): OrderLine => {
		const { id, name, price } = products[place]!
		return { id, amount, name, price }
	})
	return Array.from({ length: 48 }, (_, index) => ({
		id: String(1042 - index),
		address: clientOf(clients, index).address,
		client: clientOf(clients, index),
		date: addDays('2026-12-27', -Math.floor(index / 2)),
		lines: lines.filter((_line, place) => place === index % 4 || (place === 0 && index % 3 === 0)),
		state: index < 4 ? 'pending' : index < 10 ? 'sent' : index % 9 === 0 ? 'cancelled' : 'delivered',
	}))
}

/** Some to try the screens. In their place goes what asks for them to the database, in `server`. */
export const sampleOrders = (t: Translate) => ordersOf(sampleProducts(t), sampleClients(t))
