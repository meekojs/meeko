export const blogArticleExamples = {
	usage: `<!-- app/pages/blog/[slug].meeko -->
<UIPage>
  <UIBlogArticle
    bind:title="post.title"
    bind:description="post.excerpt"
    bind:date="post.publishedAt"
    bind:readingMinutes="post.minutes"
    bind:author="{ name: post.author }"
    bind:image="post.cover"
    bind:tags="post.tags"
  >
    <UIProse bind:html="post.html" />
  </UIBlogArticle>
</UIPage>`,
	snippets: `<UIBlogArticle bind="post">
  <snippet name="breadcrumb"><UIBreadcrumb bind:items="trail" /></snippet>
  <snippet name="actions"><UICopyButton label="Copiar enlace" bind:value="url" /></snippet>
  <UIProse bind:html="html" />
  <snippet name="footer"><AboutTheAuthor /></snippet>
</UIBlogArticle>`,
}

/** The same examples, in English. */
export const blogArticleEnglishExamples = {
	usage: `<!-- app/pages/blog/[slug].meeko -->
<UIPage>
  <UIBlogArticle
    bind:title="post.title"
    bind:description="post.excerpt"
    bind:date="post.publishedAt"
    bind:readingMinutes="post.minutes"
    bind:author="{ name: post.author }"
    bind:image="post.cover"
    bind:tags="post.tags"
  >
    <UIProse bind:html="post.html" />
  </UIBlogArticle>
</UIPage>`,
	snippets: `<UIBlogArticle bind="post">
  <snippet name="breadcrumb"><UIBreadcrumb bind:items="trail" /></snippet>
  <snippet name="actions"><UICopyButton label="Copy link" bind:value="url" /></snippet>
  <UIProse bind:html="html" />
  <snippet name="footer"><AboutTheAuthor /></snippet>
</UIBlogArticle>`,
}
