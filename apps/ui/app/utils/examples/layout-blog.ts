export const layoutBlogExamples = {
	usage: `<!-- app/layouts/blog.meeko -->
<UILayoutBlog>
  <snippet name="header">
    <UIHeader bind:brand="{ name: 'Meeko', href: '/' }" bind:items="items" />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutBlog>`,
	article: `<!-- Una entrada: encabezado, cuerpo, índice y navegación -->
<UILayoutBlog>
  <snippet name="heading">
    <UISectionHeader as="header" bind:headingLevel="1" bind:title="post.title" bind:eyebrow="post.date" />
  </snippet>
  <UIProse bind:html="post.html" />
  <snippet name="aside">
    <UITableOfContents bind:entries="post.toc" bind:label="'En esta página'" />
  </snippet>
  <snippet name="after">
    <UIPageNavigation bind:previous="previous" bind:next="next" />
  </snippet>
</UILayoutBlog>`,
	list: `<!-- El listado de entradas -->
<UILayoutBlog as="div" width="lg">
  <snippet name="heading">
    <UISectionHeader as="header" bind:headingLevel="1" title="Últimas entradas" />
  </snippet>
  <UIItemGroup layout="divided" bind:label="'Entradas'">
    <UIItem each:of="posts" each:as="post" each:key="post.slug" as="li" bind:href="post.href" bind:title="post.title" bind:description="post.summary" />
  </UIItemGroup>
</UILayoutBlog>`,
	aside: `<!-- La columna lateral al principio, y un encabezado que la cubre -->
<UILayoutBlog asideSide="start" headingSpan="full">…</UILayoutBlog>

<!-- En pantallas estrechas, el índice plegable dentro del encabezado -->
<snippet name="heading">
  <UISectionHeader as="header" bind:headingLevel="1" bind:title="post.title" />
  <UITableOfContents layout="collapsible" class="desktop:hidden" bind:entries="post.toc" />
</snippet>`,
	width: `<!-- Más ancho de lectura y menos margen -->
<UILayoutBlog width="lg" gutter="sm">…</UILayoutBlog>`,
	theme: `<UILayoutBlog bind:ui="{ heading: 'mb-14', after: 'mt-24' }">…</UILayoutBlog>

// Para todas las instancias
ui.defaults.layoutBlog = { ui: { body: 'pb-24' } }`,
}

export const layoutBlogEnglishExamples = {
	usage: `<!-- app/layouts/blog.meeko -->
<UILayoutBlog>
  <snippet name="header">
    <UIHeader bind:brand="{ name: 'Meeko', href: '/' }" bind:items="items" />
  </snippet>
  <MeekoOutlet />
  <snippet name="footer">
    <UIFooter bind:groups="groups" />
  </snippet>
</UILayoutBlog>`,
	article: `<!-- An entry: heading, body, index and navigation -->
<UILayoutBlog>
  <snippet name="heading">
    <UISectionHeader as="header" bind:headingLevel="1" bind:title="post.title" bind:eyebrow="post.date" />
  </snippet>
  <UIProse bind:html="post.html" />
  <snippet name="aside">
    <UITableOfContents bind:entries="post.toc" bind:label="'On this page'" />
  </snippet>
  <snippet name="after">
    <UIPageNavigation bind:previous="previous" bind:next="next" />
  </snippet>
</UILayoutBlog>`,
	list: `<!-- The list of entries -->
<UILayoutBlog as="div" width="lg">
  <snippet name="heading">
    <UISectionHeader as="header" bind:headingLevel="1" title="Latest posts" />
  </snippet>
  <UIItemGroup layout="divided" bind:label="'Posts'">
    <UIItem each:of="posts" each:as="post" each:key="post.slug" as="li" bind:href="post.href" bind:title="post.title" bind:description="post.summary" />
  </UIItemGroup>
</UILayoutBlog>`,
	aside: `<!-- The side column at the start, and a heading that covers it -->
<UILayoutBlog asideSide="start" headingSpan="full">…</UILayoutBlog>

<!-- On narrow screens, the collapsible index inside the heading -->
<snippet name="heading">
  <UISectionHeader as="header" bind:headingLevel="1" bind:title="post.title" />
  <UITableOfContents layout="collapsible" class="desktop:hidden" bind:entries="post.toc" />
</snippet>`,
	width: `<!-- A wider reading column and a smaller margin -->
<UILayoutBlog width="lg" gutter="sm">…</UILayoutBlog>`,
	theme: `<UILayoutBlog bind:ui="{ heading: 'mb-14', after: 'mt-24' }">…</UILayoutBlog>

// For every instance
ui.defaults.layoutBlog = { ui: { body: 'pb-24' } }`,
}
