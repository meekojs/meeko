/** Ejemplos copiables de /components/post-meta. */
export const postMetaExamples = {
	usage: `<UIPostMeta bind:author="{ name: 'Ana Pérez' }" date="2026-12-12" bind:readingMinutes="4" />`,
	page: `<UIPage>
  <UIPageHeader bind:title="post.title" />
  <UIPostMeta bind:author="post.author" bind:date="post.date" bind:readingMinutes="post.minutes" />
  <UIProse bind:html="post.html" />
</UIPage>`,
}

/** The same examples, in English. */
export const postMetaEnglishExamples = postMetaExamples
