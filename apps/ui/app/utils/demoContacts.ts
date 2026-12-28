export interface DemoContact {
	id: string
	email: string
	name: string
}

/** Those of the page of `useModal`. */
export const demoContacts: readonly DemoContact[] = [
	{ id: '1', email: 'ana@example.com', name: 'Ana Rojas' },
	{ id: '2', email: 'luis@example.com', name: 'Luis Medina' },
	{ id: '3', email: 'marta@example.com', name: 'Marta Vidal' },
]
