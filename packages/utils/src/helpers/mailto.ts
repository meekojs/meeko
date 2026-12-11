/** Opciones de {@link mailtoLink}. */
export interface MailtoOptions {
	/** Cuerpo del mensaje; los saltos de línea se codifican como `%0D%0A`. */
	body?: string
	/** Destinatarios en copia, separados por comas. */
	cc?: string
	/** Asunto del mensaje. */
	subject?: string
}

/**
 * Construye un enlace `mailto:` codificando cada parte con `encodeURIComponent`. Los saltos de línea
 * del cuerpo van como `%0D%0A`, como pide el RFC 6068. Los destinatarios separados por comas
 * conservan la coma.
 *
 * @param to Destinatario, o varios separados por comas.
 *
 * @example
 * ```ts
 * mailtoLink('ana@empresa.com', { subject: 'Tu consulta' })
 * // 'mailto:ana%40empresa.com?subject=Tu%20consulta'
 * ```
 */
export function mailtoLink(to: string, options: MailtoOptions = {}): string {
	const recipients = (value: string) =>
		value
			.split(',')
			.map((address) => encodeURIComponent(address.trim()))
			.join(',')
	const fields: [string, string][] = []
	if (options.cc) fields.push(['cc', recipients(options.cc)])
	if (options.subject) fields.push(['subject', encodeURIComponent(options.subject)])
	if (options.body) fields.push(['body', encodeURIComponent(options.body.replace(/\r\n|\r|\n/g, '\r\n'))])
	const query = fields.map(([name, value]) => `${name}=${value}`).join('&')
	return `mailto:${recipients(to)}${query ? `?${query}` : ''}`
}
