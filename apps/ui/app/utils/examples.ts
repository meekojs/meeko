/** Ejemplos copiables. Los controles de cada página ejercitan la misma API pública. */
export const examples = {
	install: 'pnpm add @meekojs/ui',
	installTailwind: 'pnpm add tailwindcss @tailwindcss/vite',
	tailwind: `@import 'tailwindcss';
@import '@meekojs/ui/tailwind.css';`,
	stylesWithoutPreflight: `/* Tailwind sin su preflight: su tema y sus utilidades, en sus capas */
@layer theme, base, components, utilities;
@import 'tailwindcss/theme.css' layer(theme);
@import 'tailwindcss/utilities.css' layer(utilities);
@import '@meekojs/ui/tailwind.css';`,
	hues: `@import '@meekojs/ui/hues';`,
	config: `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  theme: { default: 'dark' },
})`,
	button: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UIButton on:click="() => count.value++">Guardar cambios</UIButton>
<UIButton variant="outline" color="neutral">Cancelar</UIButton>
<UIButton size="sm" disabled>No disponible</UIButton>
<p role="status">Cambios: {count.value}</p>
</template>`,
	card: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UICard title="Tu espacio de trabajo">
  <p role="status">Cambios guardados: {count.value}</p>
  <snippet name="footer">
    <UIButton on:click="() => count.value++">Guardar cambio</UIButton>
  </snippet>
</UICard>
</template>`,
	app: `<!-- app/app.meeko -->
<template>
  <UIApp>
    <MeekoOutlet />
  </UIApp>
</template>`,
	theme: `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  theme: { default: 'dark' },
  ui: {
    // Cada clave asigna tokens --ui-*; una referencia var() sigue los temas de tu web.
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
    // Sin @meekojs/i18n, el idioma de los textos; con él, el respaldo de un idioma sin textos.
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
	themeCss: `/* app/styles/main.css: tu marca, el paso 9 de cada tema */
:root {
  --ui-color-primary-9: #0a7cff;
  --ui-radius-md: 0.5rem;
}
:root[data-theme='dark'] {
  --ui-color-primary-9: #3b96ff;
}`,
	themeColor: `/* app/styles/main.css: primary toma el paso 9 de crimson; su escala se deriva de él */
@import '@meekojs/ui/hues';

/* Con [data-theme] gana también al paso 9 del tema oscuro de UI */
:root,
:root[data-theme] {
  --ui-color-primary-9: var(--color-crimson-9);
}`,
	themeUse: `.release-note {
  border: var(--ui-border-width) solid var(--ui-color-border);
  border-radius: var(--ui-radius-lg);
  background: var(--ui-color-surface);
  padding: var(--ui-space-4);
  color: var(--ui-color-text-soft);
  font-size: var(--ui-font-size-md);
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
	themeSlots: `<!-- class llega a la raíz; ui, a cada parte por su nombre -->
<UICard title="Plan Pro" class="pricing-card"
  bind:ui="{ header: 'pricing-header', title: 'pricing-title' }">
  <p>Todo lo del plan básico, sin límites.</p>
</UICard>
<UIBadge color="success" dot bind:ui="{ dot: 'pulse' }">Publicado</UIBadge>`,
	themeSlotsCss: `/* app/styles/main.css: sin @layer, gana a las clases del componente */
.pricing-card {
  border-color: var(--ui-color-primary-border);
}
.pricing-title {
  color: var(--ui-color-primary-text);
}`,
	transitions: `// meeko.config.ts
export default defineMeekoConfig({ viewTransitions: true })

/* app/styles/main.css: el nombre, sólo durante la navegación, y un único elemento por vista */
html:active-view-transition-type(meeko-route) .project-card { view-transition-name: project; }

<!-- Enlace con navegación normal si prefieres omitir la transición -->
<MeekoLink to="/transitions/project"
  data-meeko-view-transition="false">Abrir sin transición</MeekoLink>`,
	colorsSurface: `<!-- La variante y el color de la card eligen su superficie; lo de dentro la hereda -->
<UICard title="Plan Pro" variant="solid" color="primary">
  <p>Texto de contraste, sin escribir ninguna clase de color.</p>
  <UIButton color="auto">Elegir</UIButton>
</UICard>`,
	colorsAuto: `<!-- En la página es primary; en una card sólida, el color de su texto; en una suave, su escala -->
<UIButton color="auto">Guardar</UIButton>
<UIBadge color="auto" variant="soft">Nuevo</UIBadge>
<UIInput color="auto" placeholder="Correo" />`,
	colorsNested: `<UICard variant="solid" color="primary" title="Primario">
  <UIButton color="auto">Se invierte: blanco sobre violeta</UIButton>
  <UICard variant="solid" color="warning" title="Aviso, dentro">
    <UIButton color="auto">Se invierte otra vez: del color del aviso</UIButton>
    <UICard variant="surface" color="neutral" title="Neutra, dentro de las dos">
      <UIButton color="auto">Vuelve a ser primary</UIButton>
    </UICard>
  </UICard>
</UICard>`,
	colorsTheme: `<!-- Una isla oscura dentro de una aplicación clara: basta el atributo y una superficie que pinte -->
<section data-theme="dark" class="bg-ui-surface text-ui-foreground p-6">
  <UIButton color="auto">Guardar</UIButton>
  <UICard variant="soft" color="info" title="También sigue la isla" />
</section>`,
	colorsCustom: `<!-- Cualquier color CSS: el texto y color="auto" se calculan desde él -->
<UICard surface="#7c3aed" title="Violeta propio">
  <UIButton color="auto">Elegir</UIButton>
</UICard>
<UICard bind:surface="brand.value" title="Desde una variable" />`,
	colorsMeasure: `// Sólo para una demostración o una prueba: un componente nunca mide.
const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
function resolve(color: string): [number, number, number] {
  canvas.fillStyle = '#000'
  canvas.fillStyle = color // color-mix(), oklab() y light-dark() pasan a sRGB
  canvas.fillRect(0, 0, 1, 1)
  const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}
const style = getComputedStyle(document.querySelector('button')!)
const ratio = contrast(resolve(style.color), resolve(style.backgroundColor))`,
} as const
