export const blogPostsExamples = {
	usage: `<UIPage>
  <UIPageHeader title="Blog" />
  <UIBlogPosts label="Entradas" bind:posts="posts" />
</UIPage>`,
	post: `const posts: UIBlogPost[] = rows.map((row) => ({
  to: '/blog/[slug]',
  params: { slug: row.slug },
  title: row.title,
  description: row.excerpt,
  date: row.publishedAt, // '2026-12-12'
  readingMinutes: row.minutes,
  author: { name: row.author, image: row.avatar },
  tags: row.tags.map((tag) => ({ label: tag, href: \`/blog?tag=\${encodeURIComponent(tag)}\` })),
  image: { src: row.cover, width: 1280, height: 800 },
}))`,
	grid: `<UIBlogPosts layout="grid" featured label="Entradas" bind:posts="posts" />`,
	empty: `<UIBlogPosts bind:posts="posts">
  <snippet name="empty">
    Nada con esa etiqueta. <UITextLink to="/blog">Ver todas</UITextLink>
  </snippet>
</UIBlogPosts>`,
}

/** The same examples, in English. */
export const blogPostsEnglishExamples = {
	usage: `<UIPage>
  <UIPageHeader title="Blog" />
  <UIBlogPosts label="Posts" bind:posts="posts" />
</UIPage>`,
	post: `const posts: UIBlogPost[] = rows.map((row) => ({
  to: '/blog/[slug]',
  params: { slug: row.slug },
  title: row.title,
  description: row.excerpt,
  date: row.publishedAt, // '2026-12-12'
  readingMinutes: row.minutes,
  author: { name: row.author, image: row.avatar },
  tags: row.tags.map((tag) => ({ label: tag, href: \`/blog?tag=\${encodeURIComponent(tag)}\` })),
  image: { src: row.cover, width: 1280, height: 800 },
}))`,
	grid: `<UIBlogPosts layout="grid" featured label="Posts" bind:posts="posts" />`,
	empty: `<UIBlogPosts bind:posts="posts">
  <snippet name="empty">
    Nothing with that tag. <UITextLink to="/blog">See all</UITextLink>
  </snippet>
</UIBlogPosts>`,
}
