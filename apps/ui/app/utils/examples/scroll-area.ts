/** Ejemplos copiables de la página de scroll-area. */
export const scrollAreaExamples = {
	scrollArea: `<!-- Un texto largo sin nada enfocable: con label es una región que el teclado desplaza -->
<UIScrollArea label="Registro de cambios" maxHeight="md" class="rounded-md border border-ui-border p-3">
  <p each:of="entries" each:as="entry" each:key="entry">{entry}</p>
</UIScrollArea>

<!-- Con controles dentro, el foco llega por ellos y no hace falta label -->
<UIScrollArea maxHeight="lg">
  <ul>
    <li each:of="people" each:as="person" each:key="person.id">
      <UILink bind:href="person.url">{person.name}</UILink>
    </li>
  </ul>
</UIScrollArea>

<!-- El alto también puede venir de una clase o del contenedor -->
<UIScrollArea label="Registro" class="h-64">…</UIScrollArea>`,
	horizontal: `<UIScrollArea orientation="horizontal" label="Tabla de precios" class="rounded-md border border-ui-border">
  <UITable … />
</UIScrollArea>`,
	tokens: `/* La barra es la nativa, fina; su color sale del contexto y puedes retocarlo por zona */
.reports {
  --ui-scroll-area-thumb: var(--ui-foreground-subtle);
  --ui-scroll-area-track: var(--ui-control);
}

/* Las alturas de maxHeight (sm, md, lg y xl) */
:root {
  --ui-scroll-area-max-height-md: 20rem;
}`,
}

/** The same examples, in English. */
export const scrollAreaEnglishExamples = {
	scrollArea: `<!-- A long text with nothing focusable: with label it is a region that the keyboard scrolls -->
<UIScrollArea label="Changelog" maxHeight="md" class="rounded-md border border-ui-border p-3">
  <p each:of="entries" each:as="entry" each:key="entry">{entry}</p>
</UIScrollArea>

<!-- With controls inside, the focus reaches them and no label is needed -->
<UIScrollArea maxHeight="lg">
  <ul>
    <li each:of="people" each:as="person" each:key="person.id">
      <UILink bind:href="person.url">{person.name}</UILink>
    </li>
  </ul>
</UIScrollArea>

<!-- The height can also come from a class or the container -->
<UIScrollArea label="Log" class="h-64">…</UIScrollArea>`,
	horizontal: `<UIScrollArea orientation="horizontal" label="Price table" class="rounded-md border border-ui-border">
  <UITable … />
</UIScrollArea>`,
	tokens: `/* The bar is the native one, thin; its color comes from the context and you can adjust it by area */
.reports {
  --ui-scroll-area-thumb: var(--ui-foreground-subtle);
  --ui-scroll-area-track: var(--ui-control);
}

/* The heights of maxHeight (sm, md, lg and xl) */
:root {
  --ui-scroll-area-max-height-md: 20rem;
}`,
}
