import type { examples as spanish } from './examples'

/** The code of the guides in English: what does not come from a <DocsExample>, such as a configuration file. */
export const englishExamples = {
	install: 'bun add @meekojs/ui',
	config: `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	theme: true,
})`,
	app: `<template>
	<UIApp><MeekoOutlet /></UIApp>
</template>`,
	icons: `export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/icon'],
	icon: { include: ['lucide:house', 'lucide:users'], size: '16px' },
})`,
	brand: `export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: { tokens: { primary: '#14806a' } },
})`,
	variables: `:root {
	--color-border: light-dark(rgb(0 0 0 / 0.12), rgb(255 255 255 / 0.12));
	--radius-md: 4px;
	--radius-lg: 6px;
}`,
	selected: `/* All three: so a part with its own brand or background takes them in its tone. */
:root,
[data-brand],
[data-surface] {
	--color-selected: color-mix(in srgb, var(--color-primary-text) 14%, transparent);
	--color-nav-icon: var(--color-primary-text);
	--color-focus: var(--color-primary-text);
}`,
	fonts: `ui: { fonts: { sans: '@fontsource-variable/open-sans', mono: '@fontsource-variable/jetbrains-mono' } }`,
	fontPreload: `useHead({
	link: [{ key: 'meeko-ui-font', rel: 'preload', href: '/fonts/brand.woff2', as: 'font', type: 'font/woff2', crossorigin: 'anonymous' }],
})`,
	messages: `ui: {
	locale: 'en',
	messages: {
		en: { common: { noData: 'Nothing here yet.' } },
		fr: { common: { cancel: 'Annuler', close: 'Fermer' } },
	},
}`,
	transitions: `// meeko.config.ts
export default defineMeekoConfig({ viewTransitions: true })

/* app/styles/main.css: the name, only during the navigation, and one single element per view */
html:active-view-transition-type(meeko-route) .project-card {
	view-transition-name: project;
}

<!-- A link with a normal navigation, if you prefer to skip the transition -->
<MeekoLink to="/transitions/project" data-meeko-view-transition="false">Open without a transition</MeekoLink>`,
} as const satisfies Record<keyof typeof spanish, string>
