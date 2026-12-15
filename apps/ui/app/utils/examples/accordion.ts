/** Ejemplos copiables de la página de accordion. */
export const accordionExamples = {
	accordion: `<script lang="ts">
  const open = signal<string | null>('shipping')
  const items = [
    { value: 'shipping', title: 'Envíos' },
    { value: 'returns', title: 'Devoluciones' },
    { value: 'gifts', title: 'Regalos', disabled: true },
  ]
</script>

<template>
  <UIAccordion model:open="open" bind:items="items">
    <snippet name="item" params="item">
      <p>Contenido de {item.title}</p>
    </snippet>
  </UIAccordion>
</template>`,
	multiple: `<script lang="ts">
  // Con multiple, el modelo es la lista de las secciones abiertas
  const open = signal<string[]>(['shipping', 'payments'])
</script>

<template>
  <UIAccordion multiple model:open="open" bind:items="items">
    <snippet name="item" params="item"><p>{item.title}</p></snippet>
  </UIAccordion>
</template>`,
	card: `<!-- Dentro de una card, con el título de cada sección como encabezado de nivel 3 -->
<UIAccordion layout="card" bind:headingLevel="3" bind:items="items">
  <snippet name="item" params="item"><p>{item.title}</p></snippet>
</UIAccordion>

<!-- Un título con formato: el snippet title sustituye al texto -->
<UIAccordion bind:items="items">
  <snippet name="title" params="item"><strong>{item.title}</strong></snippet>
  <snippet name="item" params="item"><p>{item.title}</p></snippet>
</UIAccordion>`,
	byHand: `<!-- Los <UIDisclosure> con el mismo name forman un grupo exclusivo, sin JavaScript -->
<UIDisclosure name="faq" summary="Envíos"><p>…</p></UIDisclosure>
<UIDisclosure name="faq" summary="Devoluciones"><p>…</p></UIDisclosure>`,
	loading: `<!-- Cada sección espera por separado; app/components/ReturnsPolicy.meeko carga con await useApi(...) -->
<UIAccordion model:open="open" lazy bind:loadingDelay="150" bind:items="items">
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>No se pudo cargar: {error.message}</p>
    <UIButton on:click="retry">Reintentar</UIButton>
  </snippet>
  <snippet name="item" params="item">
    <ReturnsPolicy bind:section="item.value" />
  </snippet>
</UIAccordion>`,
}

/** The same examples, in English. */
export const accordionEnglishExamples = {
	accordion: `<script lang="ts">
  const open = signal<string | null>('shipping')
  const items = [
    { value: 'shipping', title: 'Shipping' },
    { value: 'returns', title: 'Returns' },
    { value: 'gifts', title: 'Gifts', disabled: true },
  ]
</script>

<template>
  <UIAccordion model:open="open" bind:items="items">
    <snippet name="item" params="item">
      <p>Content of {item.title}</p>
    </snippet>
  </UIAccordion>
</template>`,
	multiple: `<script lang="ts">
  // With multiple, the model is the list of the open sections
  const open = signal<string[]>(['shipping', 'payments'])
</script>

<template>
  <UIAccordion multiple model:open="open" bind:items="items">
    <snippet name="item" params="item"><p>{item.title}</p></snippet>
  </UIAccordion>
</template>`,
	card: `<!-- Inside a card, with the title of each section as a level 3 heading -->
<UIAccordion layout="card" bind:headingLevel="3" bind:items="items">
  <snippet name="item" params="item"><p>{item.title}</p></snippet>
</UIAccordion>

<!-- A title with formatting: the title snippet replaces the text -->
<UIAccordion bind:items="items">
  <snippet name="title" params="item"><strong>{item.title}</strong></snippet>
  <snippet name="item" params="item"><p>{item.title}</p></snippet>
</UIAccordion>`,
	byHand: `<!-- <UIDisclosure> with the same name form an exclusive group, without JavaScript -->
<UIDisclosure name="faq" summary="Shipping"><p>…</p></UIDisclosure>
<UIDisclosure name="faq" summary="Returns"><p>…</p></UIDisclosure>`,
	loading: `<!-- Each section waits on its own; app/components/ReturnsPolicy.meeko loads with await useApi(...) -->
<UIAccordion model:open="open" lazy bind:loadingDelay="150" bind:items="items">
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>It could not be loaded: {error.message}</p>
    <UIButton on:click="retry">Retry</UIButton>
  </snippet>
  <snippet name="item" params="item">
    <ReturnsPolicy bind:section="item.value" />
  </snippet>
</UIAccordion>`,
}
