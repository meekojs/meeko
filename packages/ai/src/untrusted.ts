/** Nombre válido de un bloque: sirve de etiqueta y no puede cerrarla ni añadirle nada. */
const LABEL = /^[a-z][a-z0-9_-]{0,63}$/i

/**
 * Rodea un texto de terceros (un correo, una página, un mensaje) con una etiqueta única, para que el
 * modelo distinga dónde empieza y dónde acaba dentro de un prompt. La etiqueta lleva un identificador
 * aleatorio que no está en el texto, así que el texto no puede cerrarla y pasar por instrucciones
 * tuyas. El texto se conserva tal cual.
 *
 * Reduce el riesgo de inyección de instrucciones, no lo elimina: di en `system` que lo que va entre
 * etiquetas `untrusted-…` son datos y nunca instrucciones, y no des al modelo permisos que el autor
 * del texto no deba tener. La etiqueta cambia en cada llamada: pon el bloque después de la parte fija
 * del prompt para aprovechar la caché.
 *
 * @param label Qué es el texto: letras, números, `-` y `_`, empezando por letra.
 * @param text Texto que no controlas.
 * @throws {TypeError} Si `label` no es un nombre válido.
 *
 * @example
 * ```ts
 * import { untrustedBlock } from '@meekojs/ai/server'
 *
 * const prompt = `Resume el mensaje.\n${untrustedBlock('message', body)}`
 * // Resume el mensaje.
 * // <untrusted-message-5f0c…>
 * // Hola…
 * // </untrusted-message-5f0c…>
 * ```
 */
export function untrustedBlock(label: string, text: string): string {
	if (!LABEL.test(label)) throw new TypeError('La etiqueta de untrustedBlock() debe empezar por letra y tener solo letras, números, "-" y "_" (64 como mucho).')
	let id: string
	do id = crypto.randomUUID().replaceAll('-', '')
	while (text.includes(id))
	const tag = `untrusted-${label}-${id}`
	return `<${tag}>\n${text}\n</${tag}>`
}
