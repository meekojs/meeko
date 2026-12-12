export const pageExamples = {
	page: `<!-- app/pages/orders.meeko -->
<UIPage>
  <UIContainer>
    <UIPageHeader title="Pedidos" />
    …
  </UIContainer>
</UIPage>`,
	fill: `<UIPage fill>
  <UIMessageScroller bind:items="messages.value" label="Mensajes">…</UIMessageScroller>
</UIPage>`,
	nested: `<UILayoutDefault mainId="preview">
  <UIPage as="div" id="preview">…</UIPage>
</UILayoutDefault>`,
}

export const pageEnglishExamples = {
	page: `<!-- app/pages/orders.meeko -->
<UIPage>
  <UIContainer>
    <UIPageHeader title="Orders" />
    …
  </UIContainer>
</UIPage>`,
	fill: `<UIPage fill>
  <UIMessageScroller bind:items="messages.value" label="Messages">…</UIMessageScroller>
</UIPage>`,
	nested: `<UILayoutDefault mainId="preview">
  <UIPage as="div" id="preview">…</UIPage>
</UILayoutDefault>`,
}
