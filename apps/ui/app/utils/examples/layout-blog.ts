export const layoutBlogExamples = {
	usage: `<!-- app/layouts/blog.meeko -->
<UILayoutBlog>
  <snippet name="header">
    <SiteHeader />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutBlog>`,
	article: `<!-- Una entrada: título, datos, cuerpo, índice y navegación -->
<UILayoutBlog>
  <UIPage>
    <UIBlogArticle bind="post">
      <UIProse bind:html="html" />
    </UIBlogArticle>
  </UIPage>
  <snippet name="aside">
    <UITableOfContents bind:entries="toc" bind:label="'En esta página'" />
  </snippet>
  <snippet name="after">
    <UIPageNavigation bind:previous="previous" bind:next="next" />
  </snippet>
</UILayoutBlog>`,
	list: `<!-- El listado de entradas -->
<UILayoutBlog width="lg">
  <UIPage>
    <UIPageHeader title="Últimas entradas" />
    <UIBlogPosts featured label="Entradas" bind:posts="posts" />
  </UIPage>
</UILayoutBlog>`,
	aside: `<!-- La columna lateral al principio -->
<UILayoutBlog asideSide="start">…</UILayoutBlog>

<!-- En pantallas estrechas, el índice plegable al principio del texto -->
<UIPage>
  <UIBlogArticle bind="post">
    <UITableOfContents layout="collapsible" class="desktop:hidden" bind:entries="toc" />
    …
  </UIBlogArticle>
</UIPage>`,
	width: `<!-- Más ancho de lectura y menos margen -->
<UILayoutBlog width="lg" gutter="sm">…</UILayoutBlog>`,
	theme: `<UILayoutBlog bind:ui="{ after: 'mt-24' }">…</UILayoutBlog>

// Para todas las instancias
ui.defaults.layoutBlog = { ui: { body: 'pb-24' } }`,
}

export const layoutBlogEnglishExamples = {
	usage: `<!-- app/layouts/blog.meeko -->
<UILayoutBlog>
  <snippet name="header">
    <SiteHeader />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutBlog>`,
	article: `<!-- An entry: title, facts, body, index and navigation -->
<UILayoutBlog>
  <UIPage>
    <UIBlogArticle bind="post">
      <UIProse bind:html="html" />
    </UIBlogArticle>
  </UIPage>
  <snippet name="aside">
    <UITableOfContents bind:entries="toc" bind:label="'On this page'" />
  </snippet>
  <snippet name="after">
    <UIPageNavigation bind:previous="previous" bind:next="next" />
  </snippet>
</UILayoutBlog>`,
	list: `<!-- The list of entries -->
<UILayoutBlog width="lg">
  <UIPage>
    <UIPageHeader title="Latest posts" />
    <UIBlogPosts featured label="Posts" bind:posts="posts" />
  </UIPage>
</UILayoutBlog>`,
	aside: `<!-- The aside at the start -->
<UILayoutBlog asideSide="start">…</UILayoutBlog>

<!-- On narrow screens, the collapsible index at the start of the text -->
<UIPage>
  <UIBlogArticle bind="post">
    <UITableOfContents layout="collapsible" class="desktop:hidden" bind:entries="toc" />
    …
  </UIBlogArticle>
</UIPage>`,
	width: `<!-- A wider reading column and a smaller margin -->
<UILayoutBlog width="lg" gutter="sm">…</UILayoutBlog>`,
	theme: `<UILayoutBlog bind:ui="{ after: 'mt-24' }">…</UILayoutBlog>

// For every instance
ui.defaults.layoutBlog = { ui: { body: 'pb-24' } }`,
}
