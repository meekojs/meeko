export const layoutDefaultExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<UILayoutDefault>
  <snippet name="header">
    <UIHeader bind:brand="{ name: 'Meeko', href: '/' }" bind:items="items" />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutDefault>`,
	shared: `<!-- app/components/SiteHeader.meeko: la única barra de navegación del sitio -->
<template>
  <UIHeader bind:brand="{ name: 'Meeko', to: '/' }" bind:items="items" />
</template>

<!-- app/layouts/default.meeko y app/layouts/blog.meeko -->
<UILayoutDefault>
  <snippet name="header"><SiteHeader /></snippet>
  <MeekoOutlet />
</UILayoutDefault>`,
	sticky: `<!-- La cabecera se queda arriba al desplazarse (por defecto). -->
<UILayoutDefault>…</UILayoutDefault>

<!-- La cabecera se va con la página. -->
<UILayoutDefault bind:sticky="false">…</UILayoutDefault>`,
	overlay: `<!-- Cabecera fija sobre el hero: transparente arriba y con fondo al desplazarse. -->
<UILayoutDefault overlay>
  <snippet name="header">
    <UIHeader data-theme="dark" bind:brand="brand" bind:items="items" />
  </snippet>
  <UIPage>
    <UISection data-theme="dark" offsetHeader padding="xl">
      <h1>Una portada</h1>
    </UISection>
    …
  </UIPage>
</UILayoutDefault>

<!-- Sin sticky, la cabecera es absolute: queda sobre el hero y se va con la página. -->
<UILayoutDefault overlay bind:sticky="false">…</UILayoutDefault>`,
	sidebar: `<UILayoutDefault>
  <snippet name="header"><SiteHeader /></snippet>
  <snippet name="sidebar"><UISidebar bind:groups="groups" /></snippet>
  <MeekoOutlet />
</UILayoutDefault>`,
}

export const layoutDefaultEnglishExamples = {
	usage: `<!-- app/layouts/default.meeko -->
<UILayoutDefault>
  <snippet name="header">
    <UIHeader bind:brand="{ name: 'Meeko', href: '/' }" bind:items="items" />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutDefault>`,
	shared: `<!-- app/components/SiteHeader.meeko: the only navigation bar of the site -->
<template>
  <UIHeader bind:brand="{ name: 'Meeko', to: '/' }" bind:items="items" />
</template>

<!-- app/layouts/default.meeko and app/layouts/blog.meeko -->
<UILayoutDefault>
  <snippet name="header"><SiteHeader /></snippet>
  <MeekoOutlet />
</UILayoutDefault>`,
	sticky: `<!-- The header stays at the top while scrolling (the default). -->
<UILayoutDefault>…</UILayoutDefault>

<!-- The header goes away with the page. -->
<UILayoutDefault bind:sticky="false">…</UILayoutDefault>`,
	overlay: `<!-- A fixed header over the hero: transparent at the top and filled on scroll. -->
<UILayoutDefault overlay>
  <snippet name="header">
    <UIHeader data-theme="dark" bind:brand="brand" bind:items="items" />
  </snippet>
  <UIPage>
    <UISection data-theme="dark" offsetHeader padding="xl">
      <h1>A home page</h1>
    </UISection>
    …
  </UIPage>
</UILayoutDefault>

<!-- Without sticky, the header is absolute: over the hero, gone with the page. -->
<UILayoutDefault overlay bind:sticky="false">…</UILayoutDefault>`,
	sidebar: `<UILayoutDefault>
  <snippet name="header"><SiteHeader /></snippet>
  <snippet name="sidebar"><UISidebar bind:groups="groups" /></snippet>
  <MeekoOutlet />
</UILayoutDefault>`,
}
