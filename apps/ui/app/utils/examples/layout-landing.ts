export const layoutLandingExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<UILayoutLanding>
  <snippet name="header">
    <UIHeader bind:brand="{ name: 'Meeko', href: '/' }" bind:items="items" />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutLanding>`,
	sticky: `<!-- La cabecera se queda arriba al desplazarse (por defecto). -->
<UILayoutLanding>…</UILayoutLanding>

<!-- La cabecera se va con la página. -->
<UILayoutLanding bind:sticky="false">…</UILayoutLanding>`,
	overlay: `<!-- Cabecera fija sobre el hero: transparente arriba y con fondo al desplazarse. -->
<UILayoutLanding overlay>
  <snippet name="header">
    <UIHeader data-theme="dark" bind:brand="brand" bind:items="items" />
  </snippet>
  <section data-theme="dark" class="bg-ui-surface pt-(--ui-header-height)">
    <UIContainer class="py-24">
      <h1>Una landing</h1>
    </UIContainer>
  </section>
  …
</UILayoutLanding>

<!-- Sin sticky, la cabecera es absolute: queda sobre el hero y se va con la página. -->
<UILayoutLanding overlay bind:sticky="false">…</UILayoutLanding>`,
	sections: `<UILayoutLanding>
  <section class="py-16">
    <UIContainer size="xl">…</UIContainer>
  </section>
  <section class="bg-ui-control py-16">
    <UIContainer size="lg">…</UIContainer>
  </section>
</UILayoutLanding>`,
}

export const layoutLandingEnglishExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<UILayoutLanding>
  <snippet name="header">
    <UIHeader bind:brand="{ name: 'Meeko', href: '/' }" bind:items="items" />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutLanding>`,
	sticky: `<!-- The header stays at the top while scrolling (the default). -->
<UILayoutLanding>…</UILayoutLanding>

<!-- The header goes away with the page. -->
<UILayoutLanding bind:sticky="false">…</UILayoutLanding>`,
	overlay: `<!-- A fixed header over the hero: transparent at the top and filled on scroll. -->
<UILayoutLanding overlay>
  <snippet name="header">
    <UIHeader data-theme="dark" bind:brand="brand" bind:items="items" />
  </snippet>
  <section data-theme="dark" class="bg-ui-surface pt-(--ui-header-height)">
    <UIContainer class="py-24">
      <h1>A landing</h1>
    </UIContainer>
  </section>
  …
</UILayoutLanding>

<!-- Without sticky, the header is absolute: over the hero, gone with the page. -->
<UILayoutLanding overlay bind:sticky="false">…</UILayoutLanding>`,
	sections: `<UILayoutLanding>
  <section class="py-16">
    <UIContainer size="xl">…</UIContainer>
  </section>
  <section class="bg-ui-control py-16">
    <UIContainer size="lg">…</UIContainer>
  </section>
</UILayoutLanding>`,
}
