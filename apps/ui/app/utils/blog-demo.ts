import type { UIBlogPost } from '@meekojs/ui/runtime'

/** A cover drawn here, so the demos load nothing: two colors in a diagonal. */
const cover = (from: string, to: string): NonNullable<UIBlogPost['image']> => ({
	src: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><path fill="url(#g)" d="M0 0h16v9H0z"/><circle cx="12" cy="3" r="5" fill="#fff" fill-opacity=".14"/></svg>`)}`,
	width: 1280,
	height: 720,
})

const texts = {
	es: [
		{ title: 'La longitud de la línea', description: 'Por qué un texto se lee mejor con 70 caracteres por línea, y cómo fijarlos.', tags: ['Diseño', 'Lectura'] },
		{ title: 'El índice, siempre a mano', description: 'Cómo una columna lateral acompaña a quien lee sin distraer.', tags: ['Navegación'] },
		{ title: 'Poco texto, mucho efecto', description: 'Ancho, ritmo y contraste de un texto largo.', tags: ['Diseño'] },
	],
	en: [
		{ title: 'The line length', description: 'Why a text reads better with 70 characters per line, and how to set them.', tags: ['Design', 'Reading'] },
		{ title: 'The index, always at hand', description: 'How a side column follows the reader without getting in the way.', tags: ['Navigation'] },
		{ title: 'Small text, big effect', description: 'Width, rhythm and contrast of a long text.', tags: ['Design'] },
	],
} as const

const facts = [
	{ date: '2026-12-12', readingMinutes: 6, image: cover('#4f46e5', '#0ea5e9') },
	{ date: '2026-11-28', readingMinutes: 4, image: cover('#0f766e', '#84cc16') },
	{ date: '2026-11-09', readingMinutes: 5, image: cover('#be185d', '#f59e0b') },
]

/** The entries of the blog of the demos. Each one leads to `href`, the page that shows them. */
export function blogDemoPosts(locale: 'en' | 'es', href: string): UIBlogPost[] {
	return facts.map((fact, index) => {
		const { title, description, tags } = texts[locale][index]!
		return { ...fact, href, title, description, author: { name: 'Ana Pérez' }, tags: tags.map((label) => ({ label, href })) }
	})
}
