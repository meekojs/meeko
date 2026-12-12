/** The `id` of <UIPage> and the target of the skip link of every layout, unless both are given another one. */
export const defaultMainId = 'contenido'

/**
 * Warns, in development only (`import.meta.env.DEV` of the bundler), when the skip link of a layout has no target: the
 * page is missing its <UIPage>, so the document has no `<main>` either. Call it once the layout is mounted.
 */
export function warnMissingPage(mainId: string): void {
	if (!(import.meta as { env?: { DEV?: boolean } }).env?.DEV || document.getElementById(mainId)) return
	console.warn(`@meekojs/ui: the skip link of the layout points to #${mainId}, which is not in the page. Wrap the content of each page in <UIPage>, which paints the <main> (with another \`mainId\`, give the same \`id\` to <UIPage>).`)
}
