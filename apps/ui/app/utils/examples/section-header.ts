/** Ejemplos copiables de la página de section-header. */
export const sectionHeaderExamples = {
	usage: `<!-- El encabezado de una sección: nómbrala con su título -->
<section aria-labelledby="plans">
  <UISectionHeader headingId="plans" eyebrow="Precios" title="Un plan para cada equipo" description="Empieza gratis y cambia de plan cuando quieras.">
    <snippet name="actions">
      <UIButton color="primary">Ver planes</UIButton>
      <UIButton variant="outline">Hablar con ventas</UIButton>
    </snippet>
  </UISectionHeader>
</section>`,
	layout: `<!-- El título a la izquierda y el resto a la derecha desde lg -->
<UISectionHeader layout="split" size="lg" title="Una base propia" description="El texto de apoyo va en la columna derecha." />

<!-- Una subsección con un contador y su acción en la misma fila -->
<UISectionHeader layout="inline" size="sm" title="Notas internas" bind:headingLevel="3">
  <snippet name="meta"><UIBadge>3</UIBadge></snippet>
  <snippet name="actions"><UIButton size="sm">Añadir</UIButton></snippet>
</UISectionHeader>

<!-- Centrado, con antetítulo -->
<UISectionHeader align="center" eyebrow="Precios" title="Un plan para cada equipo" />`,
}

/** The same examples, in English. */
export const sectionHeaderEnglishExamples = {
	usage: `<!-- The heading of a section: name it with its title -->
<section aria-labelledby="plans">
  <UISectionHeader headingId="plans" eyebrow="Pricing" title="A plan for every team" description="Start for free and change plans whenever you want.">
    <snippet name="actions">
      <UIButton color="primary">See plans</UIButton>
      <UIButton variant="outline">Talk to sales</UIButton>
    </snippet>
  </UISectionHeader>
</section>`,
	layout: `<!-- The title on the left and the rest on the right from lg -->
<UISectionHeader layout="split" size="lg" title="A base of our own" description="The supporting text goes in the right column." />

<!-- A subsection with a counter and its action on the same row -->
<UISectionHeader layout="inline" size="sm" title="Internal notes" bind:headingLevel="3">
  <snippet name="meta"><UIBadge>3</UIBadge></snippet>
  <snippet name="actions"><UIButton size="sm">Add</UIButton></snippet>
</UISectionHeader>

<!-- Centered, with an eyebrow -->
<UISectionHeader align="center" eyebrow="Pricing" title="A plan for every team" />`,
}
