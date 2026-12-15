/** Ejemplos copiables de la página de disclosure. */
export const disclosureExamples = {
	disclosure: `<UIDisclosure summary="Detalles técnicos">
  <p>El contenido ya está en el HTML, así que el buscador de la página lo encuentra.</p>
</UIDisclosure>

<!-- Abierto al empezar; el lector puede cambiarlo -->
<UIDisclosure summary="Añadir un comentario" bind:open="Boolean(comment.value)">
  <UITextarea model="comment" />
</UIDisclosure>`,
	loading: `<!-- app/components/OrderHistory.meeko carga sus datos con await useApi(...) -->
<UIDisclosure summary="Historial de pedidos" lazy bind:loadingDelay="150">
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>No se pudo cargar: {error.message}</p>
    <UIButton on:click="retry">Reintentar</UIButton>
  </snippet>
  <OrderHistory />
</UIDisclosure>`,
}

/** Los mismos ejemplos, en inglés. */
export const disclosureEnglishExamples = {
	disclosure: `<UIDisclosure summary="Technical details">
  <p>The content is already in the HTML, so the find feature of the browser reaches it.</p>
</UIDisclosure>

<!-- Open at the start; the reader can change it -->
<UIDisclosure summary="Add a comment" bind:open="Boolean(comment.value)">
  <UITextarea model="comment" />
</UIDisclosure>`,
	loading: `<!-- app/components/OrderHistory.meeko loads its data with await useApi(...) -->
<UIDisclosure summary="Order history" lazy bind:loadingDelay="150">
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>It could not be loaded: {error.message}</p>
    <UIButton on:click="retry">Retry</UIButton>
  </snippet>
  <OrderHistory />
</UIDisclosure>`,
}
