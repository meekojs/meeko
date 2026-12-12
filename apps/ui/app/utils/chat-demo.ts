import type { UIConversation } from '@meekojs/ui/runtime'

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour

const texts = {
	es: {
		ana: { label: 'Ana Pérez', preview: '¿Nos vemos a las cinco?' },
		team: { label: 'Equipo de diseño', preview: 'Luis: ya subí los márgenes' },
		marta: { label: 'Marta Ruiz', preview: 'Gracias, todo claro' },
		support: { label: 'Soporte', preview: 'Hemos cerrado tu solicitud' },
		lab: { label: 'Laboratorio', preview: 'Los resultados están listos' },
	},
	en: {
		ana: { label: 'Ana Pérez', preview: 'Shall we meet at five?' },
		team: { label: 'Design team', preview: 'Luis: the margins are up' },
		marta: { label: 'Marta Ruiz', preview: 'Thanks, all clear' },
		support: { label: 'Support', preview: 'We closed your request' },
		lab: { label: 'Lab', preview: 'The results are ready' },
	},
} as const

/** What each conversation of the demos shows besides its texts, and how long ago its last message came. */
const facts = [
	{ value: 'ana', ago: 4 * minute, unread: 2, online: true },
	{ value: 'team', ago: 2 * hour, pinned: true },
	{ value: 'marta', ago: day, typing: true, online: true },
	{ value: 'support', ago: 3 * day },
	{ value: 'lab', ago: 12 * day, unread: 14, muted: true },
] as const

/**
 * The conversations of the demos of a chat. Their times are counted from `now`; without it, as in the server, they have none,
 * so that the page that hydrates is the one that was sent.
 */
export function chatDemoConversations(locale: 'en' | 'es', now: number | undefined): UIConversation[] {
	return facts.map(({ ago, ...fact }) => ({ ...fact, ...texts[locale][fact.value], ...(now === undefined ? {} : { time: new Date(now - ago) }) }))
}
