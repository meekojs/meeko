/** Ejemplos copiables de la página de section. */
export const sectionExamples = {
	usage: `<!-- Antes: <section class="py-16"><UIContainer>…</UIContainer></section> -->
<UISection id="precios" aria-labelledby="precios-titulo">
  <UISectionHeader headingId="precios-titulo" eyebrow="Precios" title="Un plan para cada equipo" />
  …
</UISection>`,
	padding: `<UISection padding="sm">…</UISection>
<UISection>…</UISection><!-- md, por defecto -->
<UISection padding="lg">…</UISection>
<UISection padding="xl">…</UISection>
<UISection padding="none">…</UISection>`,
	background: `<!-- La superficie tenue y un sólido del color principal -->
<UISection variant="muted">…</UISection>
<UISection variant="accent">…</UISection>

<!-- Una isla del tema oscuro y un color propio (gana a variant) -->
<UISection data-theme="dark">…</UISection>
<UISection surface="#0f172a">…</UISection>`,
	layout: `<UISection width="md" gutter="lg">…</UISection>
<UISection width="2xl">…</UISection>`,
	divided: `<UISection>…</UISection>
<UISection divided>…</UISection>`,
	offset: `<UILayoutLanding overlay>
  <snippet name="header">
    <UIHeader data-theme="dark" bind:brand="brand" bind:items="items" />
  </snippet>
  <UIPage>
    <UISection data-theme="dark" offsetHeader padding="lg">
      <h1>Una landing</h1>
    </UISection>
    <UISection>…</UISection>
  </UIPage>
</UILayoutLanding>`,
}

/** The same examples, in English. */
export const sectionEnglishExamples = {
	usage: `<!-- Before: <section class="py-16"><UIContainer>…</UIContainer></section> -->
<UISection id="pricing" aria-labelledby="pricing-title">
  <UISectionHeader headingId="pricing-title" eyebrow="Pricing" title="A plan for every team" />
  …
</UISection>`,
	padding: `<UISection padding="sm">…</UISection>
<UISection>…</UISection><!-- md, the default -->
<UISection padding="lg">…</UISection>
<UISection padding="xl">…</UISection>
<UISection padding="none">…</UISection>`,
	background: `<!-- The quiet surface and a solid of the primary color -->
<UISection variant="muted">…</UISection>
<UISection variant="accent">…</UISection>

<!-- An island of the dark theme and an own color (it wins over variant) -->
<UISection data-theme="dark">…</UISection>
<UISection surface="#0f172a">…</UISection>`,
	layout: `<UISection width="md" gutter="lg">…</UISection>
<UISection width="2xl">…</UISection>`,
	divided: `<UISection>…</UISection>
<UISection divided>…</UISection>`,
	offset: `<UILayoutLanding overlay>
  <snippet name="header">
    <UIHeader data-theme="dark" bind:brand="brand" bind:items="items" />
  </snippet>
  <UIPage>
    <UISection data-theme="dark" offsetHeader padding="lg">
      <h1>A landing</h1>
    </UISection>
    <UISection>…</UISection>
  </UIPage>
</UILayoutLanding>`,
}
