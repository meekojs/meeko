import { isHydrationMarker, isRegionStart, REGION_END } from '../../src/shared/hydration-markers'

const comment = /<!--((?:(?!-->)[\s\S])*)-->/g

/** `html` sin los comentarios de hidratación de Meeko; conserva los demás comentarios. */
export function stripMarkers(html: string): string {
	return html.replace(comment, (all, data: string) => (isHydrationMarker(data) ? '' : all))
}

/** `html` sin el cierre de la región que abre el comentario `<!--start-->`, el primero con ese contenido. */
export function withoutRegionEnd(html: string, start: string): string {
	let depth = -1
	for (const match of html.matchAll(comment)) {
		const data = match[1]!
		if (depth < 0) {
			if (data === start) depth = 0
			continue
		}
		if (data === REGION_END) {
			if (depth === 0) return html.slice(0, match.index) + html.slice(match.index + match[0].length)
			depth--
		} else if (isRegionStart(data)) depth++
	}
	throw new Error(`No end for <!--${start}--> in ${html}`)
}
