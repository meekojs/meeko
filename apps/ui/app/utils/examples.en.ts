import { examples as spanish } from './examples'

/** Copiable examples of the English pages: the same keys, with their texts and comments in English. What has none is shared. */
export const englishExamples = {
	...spanish,
	stylesWithoutPreflight: `/* Tailwind without its preflight: its theme and its utilities, in their layers */
@layer theme, base, components, utilities;
@import 'tailwindcss/theme.css' layer(theme);
@import 'tailwindcss/utilities.css' layer(utilities);
@import '@meekojs/ui/tailwind.css';`,
	button: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UIButton on:click="() => count.value++">Save changes</UIButton>
<UIButton variant="outline" color="neutral">Cancel</UIButton>
<UIButton size="sm" disabled>Unavailable</UIButton>
<p role="status">Changes: {count.value}</p>
</template>`,
	card: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UICard title="Your workspace">
  <p role="status">Saved changes: {count.value}</p>
  <snippet name="footer">
    <UIButton on:click="() => count.value++">Save change</UIButton>
  </snippet>
</UICard>
</template>`,
	theme: `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  theme: { default: 'dark' },
  ui: {
    // Each key assigns --ui-* tokens; a var() reference follows the themes of your site.
    tokens: {
      primary: 'var(--brand-action)',
      primaryHover: 'var(--brand-action-hover)',
      onPrimary: 'var(--brand-on-action)',
      ring: 'var(--brand-ring)',
      surface: 'var(--brand-surface)',
      text: 'var(--brand-text)',
      border: 'var(--brand-border)',
    },
    defaults: {
      button: { radius: 'full', size: 'md' },
      link: { variant: 'outline', color: 'neutral' },
      card: { variant: 'soft' },
    },
  },
})`,
	themeDefaults: `export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: {
    defaults: {
      card: { padding: 'sm', ui: { header: 'panel-card-header' } },
      table: { density: 'compact', class: 'panel-table' },
      stat: { ui: { value: 'panel-stat-value' } },
    },
  },
})`,
	messages: `// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: {
    // Without @meekojs/i18n, the language of the texts; with it, the fallback of a language without texts.
    locale: 'en',
    messages: {
      en: { table: { empty: 'Nothing here yet.' } },
      fr: {
        modal: { close: 'Fermer' },
        table: { empty: 'Aucune donnée.' },
        select: { empty: 'Aucun résultat', clear: 'Effacer la sélection' },
        themeToggle: {
          labels: { light: 'Clair', dark: 'Sombre', system: 'Système' },
          unknown: 'Changer de thème',
          group: 'Thème',
          cycle: 'Thème : {current}. Passer à {next}',
        },
      },
    },
  },
})`,
	themeCss: `/* app/styles/main.css: your brand, step 9 of each theme */
:root {
  --ui-color-primary-9: #0a7cff;
  --ui-radius-md: 0.5rem;
}
:root[data-theme='dark'] {
  --ui-color-primary-9: #3b96ff;
}`,
	themeColor: `/* app/styles/main.css: primary takes step 9 of crimson; its scale derives from it */
@import '@meekojs/ui/hues';

/* With [data-theme] it also wins over step 9 of UI's dark theme */
:root,
:root[data-theme] {
  --ui-color-primary-9: var(--color-crimson-9);
}`,
	themeFonts: `export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: {
    fonts: {
      sans: '@fontsource-variable/open-sans',
      mono: '@fontsource-variable/jetbrains-mono',
    },
  },
})`,
	themeSlots: `<!-- class reaches the root; ui, each part by its name -->
<UICard title="Pro plan" class="pricing-card"
  bind:ui="{ header: 'pricing-header', title: 'pricing-title' }">
  <p>Everything in the basic plan, with no limits.</p>
</UICard>
<UIBadge color="success" dot bind:ui="{ dot: 'pulse' }">Published</UIBadge>`,
	themeSlotsCss: `/* app/styles/main.css: without @layer, it wins over the component's classes */
.pricing-card {
  border-color: var(--ui-color-primary-border);
}
.pricing-title {
  color: var(--ui-color-primary-text);
}`,
	transitions: `// meeko.config.ts
export default defineMeekoConfig({ viewTransitions: true })

/* app/styles/main.css: the name, only during the navigation, and a single element per view */
html:active-view-transition-type(meeko-route) .project-card { view-transition-name: project; }

<!-- A link with a normal navigation if you prefer to skip the transition -->
<MeekoLink to="/transitions/project"
  data-meeko-view-transition="false">Open without a transition</MeekoLink>`,
	colorsSurface: `<!-- The card's variant and color choose its surface; what is inside inherits it -->
<UICard title="Pro plan" variant="solid" color="primary">
  <p>Contrast text, without writing any color class.</p>
  <UIButton color="auto">Choose</UIButton>
</UICard>`,
	colorsAuto: `<!-- On the page it is primary; on a solid card, the color of its text; on a soft one, its scale -->
<UIButton color="auto">Save</UIButton>
<UIBadge color="auto" variant="soft">New</UIBadge>
<UIInput color="auto" placeholder="Email" />`,
	colorsNested: `<UICard variant="solid" color="primary" title="Primary">
  <UIButton color="auto">Inverts: white on violet</UIButton>
  <UICard variant="solid" color="warning" title="Warning, inside">
    <UIButton color="auto">Inverts again: the color of the warning</UIButton>
    <UICard variant="surface" color="neutral" title="Neutral, inside both">
      <UIButton color="auto">Back to primary</UIButton>
    </UICard>
  </UICard>
</UICard>`,
	colorsTheme: `<!-- A dark island inside a light application: the attribute and a surface that paints are enough -->
<section data-theme="dark" class="bg-ui-surface text-ui-foreground p-6">
  <UIButton color="auto">Save</UIButton>
  <UICard variant="soft" color="info" title="It follows the island too" />
</section>`,
	colorsCustom: `<!-- Any CSS color: the text and color="auto" are computed from it -->
<UICard surface="#7c3aed" title="Own violet">
  <UIButton color="auto">Choose</UIButton>
</UICard>
<UICard bind:surface="brand.value" title="From a variable" />`,
	colorsMeasure: `// Only for a demo or a test: a component never measures.
const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
function resolve(color: string): [number, number, number] {
  canvas.fillStyle = '#000'
  canvas.fillStyle = color // color-mix(), oklab() and light-dark() become sRGB
  canvas.fillRect(0, 0, 1, 1)
  const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}
const style = getComputedStyle(document.querySelector('button')!)
const ratio = contrast(resolve(style.color), resolve(style.backgroundColor))`,
} as const satisfies Record<keyof typeof spanish, string>
