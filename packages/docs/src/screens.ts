import { docsLocales } from 'meeko-docs-content/locale'

/** Si una ruta es de una de las pantallas enteras de `app/pages/<folder>`, en cualquier idioma. */
export function screenMatcher(folder: string): (path: string) => boolean {
	const pattern = new RegExp(`^(?:/(?:${docsLocales.join('|')}))?/${folder}(?:/|$)`)
	return (path) => pattern.test(path)
}
