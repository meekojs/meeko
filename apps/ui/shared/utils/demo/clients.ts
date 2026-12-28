export interface Client {
	id: string
	/** Where their orders go, if they do not say another place. */
	address: string
	email: string
	name: string
	/** `+59170000001`, or empty. */
	phone: string
}

/** Some to try the screens. In their place goes what asks for them to the database, in `server`. */
export const sampleClients = (t: Translate) =>
	[
		{ id: '1', address: t('demoDashboard.addresses.a1'), email: 'ana.rojas@example.com', name: 'Ana Rojas', phone: '+59170000001' },
		{ id: '2', address: t('demoDashboard.addresses.a2'), email: 'luis@example.com', name: 'Luis Medina', phone: '+59170000002' },
		{ id: '3', address: t('demoDashboard.addresses.a3'), email: 'marta.vidal@example.com', name: 'Marta Vidal', phone: '+59170000003' },
		{ id: '4', address: t('demoDashboard.addresses.a4'), email: 'pablo@example.com', name: 'Pablo Soto', phone: '+59170000004' },
		{ id: '5', address: t('demoDashboard.addresses.a5'), email: 'elena.cruz@example.com', name: 'Elena Cruz', phone: '+59170000005' },
		{ id: '6', address: t('demoDashboard.addresses.a6'), email: 'hugo.ibarra@example.com', name: 'Hugo Ibarra', phone: '+59170000006' },
		{ id: '7', address: t('demoDashboard.addresses.a7'), email: 'sofia@example.com', name: 'Sofía Luna', phone: '' },
		{ id: '8', address: t('demoDashboard.addresses.a8'), email: 'mateo.paz@example.com', name: 'Mateo Paz', phone: '+59170000008' },
		{ id: '9', address: t('demoDashboard.addresses.a9'), email: 'clara.nieto@example.com', name: 'Clara Nieto', phone: '+59170000009' },
		{ id: '10', address: t('demoDashboard.addresses.a10'), email: 'taller.sur@example.com', name: t('demoDashboard.addresses.company'), phone: '+59170000010' },
		{ id: '11', address: t('demoDashboard.addresses.a11'), email: 'ines.vega@example.com', name: 'Inés Vega', phone: '+59170000011' },
		{ id: '12', address: '', email: 'tomas@example.com', name: 'Tomás Gil', phone: '' },
	] satisfies Client[]
