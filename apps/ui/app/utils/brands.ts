export interface Brand {
	readonly color: string
	/** Its text in the catalog of /colors. */
	readonly name: 'blue' | 'green' | 'indigo' | 'navy' | 'petrol' | 'red' | 'turquoise' | 'yellow'
}

/** Real ones, and two that are difficult: on the yellow a white text is not read, and in dark the navy is almost the page. */
export const brands: readonly Brand[] = [
	{ color: '#3d63dd', name: 'blue' },
	{ color: '#4f46e5', name: 'indigo' },
	{ color: '#dc2a2e', name: 'red' },
	{ color: '#0f766e', name: 'turquoise' },
	{ color: '#14806a', name: 'green' },
	{ color: '#1f5a7a', name: 'petrol' },
	{ color: '#ffc53d', name: 'yellow' },
	{ color: '#0a1633', name: 'navy' },
]
