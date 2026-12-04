/** The fixed texts of the demo conversation. The dates are written in UTC (`timeZone="UTC"`) so that the server and the browser write the same hour. */
interface ConversationData {
	readonly label: string
	readonly day: string
	readonly joined: string
	readonly typing: string
	readonly self: string
	readonly copy: string
	readonly author: string
	readonly first: string
	readonly second: string
	readonly reply: string
	readonly reaction: string
}

/** The conversation that the pages of Bubble, Message and Marker show, in Spanish and in English. */
export const conversationData: { readonly es: ConversationData; readonly en: ConversationData } = {
	es: {
		label: 'Conversación de ejemplo',
		day: 'Hoy',
		joined: 'Luis Gómez se unió a la conversación',
		typing: 'Ana está escribiendo',
		self: 'Tu mensaje',
		copy: 'Copiar mensaje',
		author: 'Ana Pérez',
		first: 'Buenos días, ¿has visto el informe?',
		second: 'Lo subí a la carpeta compartida esta mañana.',
		reply: 'Sí, ahora mismo lo leo. Gracias.',
		reaction: '👍 1',
	},
	en: {
		label: 'Example conversation',
		day: 'Today',
		joined: 'Luis Gómez joined the conversation',
		typing: 'Ana is typing',
		self: 'Your message',
		copy: 'Copy message',
		author: 'Ana Pérez',
		first: 'Good morning, have you seen the report?',
		second: 'I put it in the shared folder this morning.',
		reply: 'Yes, reading it right now. Thanks.',
		reaction: '👍 1',
	},
}
