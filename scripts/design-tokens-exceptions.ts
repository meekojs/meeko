// Images and effects are the only thing an application may do differently from @meekojs/ui. Each entry
// covers one rule and one exact value of one file, with its reason; there are no wildcards, and an entry
// that nothing uses makes scripts/design-tokens-check.ts fail.
export interface DesignException {
	file: string
	rule: string
	value: string
	reason: string
}

const inlineCode = 'Inline code is a little smaller than the text around it, whatever its size: no variable of UI is relative.'

export const designExceptions: DesignException[] = [
	{
		file: 'apps/dashboard/app/styles/main.css',
		rule: 'font-size',
		value: 'font-size: 0.875em',
		reason: inlineCode,
	},
	{
		file: 'apps/meeko/app/components/ReferenceArticle.meeko',
		rule: 'font-size',
		value: 'font-size: 0.9em',
		reason: inlineCode,
	},
	{
		file: 'apps/meeko/app/pages/index.meeko',
		rule: 'font-size',
		value: 'font-size: 0.875em',
		reason: inlineCode,
	},
	{
		file: 'apps/meeko/app/pages/index.meeko',
		rule: 'font-size',
		value: 'font-size: clamp(var(--text-page), 1rem + 4vw, 3.5rem)',
		reason: 'Image: the title of the landing grows with the screen; the variables of UI are for the screens of an application.',
	},
	{
		file: 'apps/meeko/app/pages/docs/reference/[symbol].meeko',
		rule: 'font-size',
		value: 'font-size: 0.9em',
		reason: inlineCode,
	},
	{
		file: 'apps/meeko/app/styles/main.css',
		rule: 'font',
		value: 'font: 500 var(--fig-text, 9px) var(--font-mono)',
		reason: 'Image: the labels of the isometric drawings (.iso text) are sized in the units of each SVG viewBox, which no rem variable can express.',
	},
	{
		file: 'packages/docs/src/app/styles/article.css',
		rule: 'font-size',
		value: 'font-size: 0.875em',
		reason: inlineCode,
	},
]
