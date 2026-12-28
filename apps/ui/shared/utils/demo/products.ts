/** One that is already in the server. */
export interface ProductPhoto {
	name: string
	/** In bytes. */
	size: number
	/** Such as `image/png`. */
	type: string
	url: string
}

export const isProductPhoto = (item: unknown): item is ProductPhoto => {
	if (typeof item !== 'object' || item === null) return false
	const { name, size, type, url } = item as Record<string, unknown>
	return typeof size === 'number' && [name, type, url].every((text) => typeof text === 'string')
}

export interface Product {
	id: string
	about: string
	name: string
	/** The first one is the one of the catalog. */
	photos: readonly ProductPhoto[]
	price: number
	/** How many are left. `null` is what is made when it is ordered: it does not run out. */
	stock: null | number
}

export type StockState = 'in' | 'low' | 'order' | 'out'

/** With this many or fewer, it is time to make more. */
const LOW_STOCK = 3

/** How each one is called, with the color of its UIBadge. */
export const stockStates = (t: Translate) =>
	({
		in: { label: t('demoDashboard.stock.in'), status: 'success' },
		low: { label: t('demoDashboard.stock.low'), status: 'warning' },
		order: { label: t('demoDashboard.stock.order'), status: 'neutral' },
		out: { label: t('demoDashboard.stock.out'), status: 'danger' },
	}) as const satisfies Record<StockState, object>

export const stockState = (stock: null | number): StockState => {
	if (stock === null) return 'order'
	if (stock <= 0) return 'out'
	return stock <= LOW_STOCK ? 'low' : 'in'
}

/** The most that are sold at once. */
export const MAX_AMOUNT = 999

/** How many of it can be sold: no more than there are. */
export const mostOf = ({ stock }: Pick<Product, 'stock'>) => Math.min(Math.max(stock ?? MAX_AMOUNT, 0), MAX_AMOUNT)

/** With how many there are, when it matters. */
export const describeStock = (t: Translate) => (stock: null | number) => {
	const state = stockState(stock)
	if (state === 'in') return t('demoDashboard.stock.available', { count: stock ?? 0 })
	if (state === 'low') return stock === 1 ? t('demoDashboard.stock.oneLeft') : t('demoDashboard.stock.left', { count: stock ?? 0 })
	return state === 'order' ? t('demoDashboard.stock.order') : t('demoDashboard.stock.out')
}

const photosOf = (...names: string[]) => names.map((name) => ({ name: `${name}.svg`, size: 1200, type: 'image/svg+xml', url: `/products/${name}.svg` }))

/** Some to try the screens. In their place goes what asks for them to the database, in `server`. */
export const sampleProducts = (t: Translate) =>
	[
		{ id: 'chair', about: t('demoDashboard.products.chair.about'), name: t('demoDashboard.products.chair.name'), photos: photosOf('silla'), price: 900, stock: 24 },
		{ id: 'table', about: t('demoDashboard.products.table.about'), name: t('demoDashboard.products.table.name'), photos: photosOf('mesa', 'mesa-comedor', 'mesa-detalle'), price: 3200, stock: 2 },
		{ id: 'shelf', about: t('demoDashboard.products.shelf.about'), name: t('demoDashboard.products.shelf.name'), photos: photosOf('estanteria'), price: 1800, stock: 9 },
		{ id: 'fix', about: t('demoDashboard.products.fix.about'), name: t('demoDashboard.products.fix.name'), photos: [], price: 250, stock: null },
		{ id: 'stool', about: t('demoDashboard.products.stool.about'), name: t('demoDashboard.products.stool.name'), photos: photosOf('taburete'), price: 420, stock: 0 },
		{ id: 'bench', about: t('demoDashboard.products.bench.about'), name: t('demoDashboard.products.bench.name'), photos: photosOf('banco'), price: 1350, stock: 6 },
		{ id: 'dresser', about: t('demoDashboard.products.dresser.about'), name: t('demoDashboard.products.dresser.name'), photos: photosOf('comoda'), price: 2900, stock: 1 },
		{ id: 'nightstand', about: t('demoDashboard.products.nightstand.about'), name: t('demoDashboard.products.nightstand.name'), photos: photosOf('mesilla'), price: 980, stock: 14 },
		{ id: 'desk', about: t('demoDashboard.products.desk.about'), name: t('demoDashboard.products.desk.name'), photos: photosOf('escritorio'), price: 2650, stock: 5 },
		{ id: 'mirror', about: t('demoDashboard.products.mirror.about'), name: t('demoDashboard.products.mirror.name'), photos: photosOf('espejo'), price: 760, stock: 11 },
		{ id: 'rack', about: t('demoDashboard.products.rack.about'), name: t('demoDashboard.products.rack.name'), photos: photosOf('perchero'), price: 640, stock: 0 },
		{ id: 'custom', about: t('demoDashboard.products.custom.about'), name: t('demoDashboard.products.custom.name'), photos: [], price: 4100, stock: null },
		{ id: 'oil', about: t('demoDashboard.products.oil.about'), name: t('demoDashboard.products.oil.name'), photos: [], price: 95, stock: 40 },
	] satisfies Product[]
