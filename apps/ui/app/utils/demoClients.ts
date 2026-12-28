import { matchesText } from '@meekojs/ui/runtime'

/** Sample customers, searched in a server that is only a wait. */
export const demoClients = [
	'Ana Rojas',
	'Andrés Molina',
	'Beatriz Salas',
	'Bruno Ortiz',
	'Carla Méndez',
	'Carlos Vargas',
	'Cecilia Paz',
	'Daniel Soto',
	'Elena Ibáñez',
	'Fernando Ruiz',
	'Gabriela Luna',
	'Héctor Campos',
	'Inés Aguilar',
	'Javier Núñez',
	'Julia Herrera',
	'Laura Benítez',
	'Marcos Peña',
	'María de los Ángeles Fernández de Córdoba y Gutiérrez',
	'Mario Castro',
	'Natalia Ríos',
	'Óscar Delgado',
	'Patricia Vega',
	'Raúl Cabrera',
	'Sofía Marín',
].map((label, place) => ({ label, value: `client-${place + 1}` }))

const SHOWN = 6

/** The first ones that have what was written, after a while, as a server would. */
export const findDemoClients = async (query: string, signal: AbortSignal, delay = 700) => {
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(resolve, delay)
		signal.addEventListener(
			'abort',
			() => {
				clearTimeout(timer)
				reject(signal.reason as Error)
			},
			{ once: true },
		)
	})
	const found = demoClients.filter(({ label }) => matchesText(label, query))
	return { more: found.length > SHOWN, options: found.slice(0, SHOWN) }
}
