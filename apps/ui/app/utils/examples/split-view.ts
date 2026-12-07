/** Ejemplos copiables de la página de split view, en español. */
export const splitViewExamples = {
	splitView: `<script lang="ts">
  const chosen = signal<Conversation | null>(null)
  const showDetail = signal(false)

  function choose(conversation: Conversation) {
    chosen.value = conversation
    // En una pantalla estrecha, pasa al detalle; su botón «volver» lo devuelve a la lista.
    showDetail.value = true
  }
</script>

<template>
  <UISplitView
    listLabel="Conversaciones"
    detailLabel="Conversación elegida"
    backLabel="Volver a las conversaciones"
    class="h-[36rem]"
    model:detail="showDetail"
    bind:selected="chosen.value !== null"
  >
    <snippet name="listHeader"><h2>Bandeja</h2></snippet>
    <snippet name="list">
      <ul>
        <li each:of="conversations" each:as="conversation" each:key="conversation.id">
          <UIButton variant="ghost" bind:pressed="conversation === chosen.value" on:click="() => choose(conversation)">
            {conversation.name}
          </UIButton>
        </li>
      </ul>
    </snippet>
    <snippet name="detailHeader"><h3>{chosen.value?.name}</h3></snippet>
    <snippet name="detail"><p>{chosen.value?.text}</p></snippet>
    <snippet name="detailFooter"><UIButton color="primary">Responder</UIButton></snippet>
    <snippet name="empty"><UIEmpty title="Elige una conversación" /></snippet>
  </UISplitView>
</template>`,
	loading: `<UISplitView
  listLabel="Artículos"
  detailLabel="Editor del artículo"
  model:detail="showDetail"
  bind:loading="loading.value"
  bind:selected="chosen.value !== null"
>
  <snippet name="list">…</snippet>
  <snippet name="detail">…</snippet>
  <!-- Sin este snippet, el detalle muestra unos marcadores de <UISkeleton> -->
  <snippet name="loading"><UISkeleton bind:lines="2" /></snippet>
</UISplitView>`,
	columns: `<UISplitView
  listLabel="Pedidos"
  detailLabel="Pedido elegido"
  columns="list-wide"
  padding="sm"
  bind:ui="{ body: 'lg:grid-cols-[minmax(18rem,0.7fr)_minmax(28rem,1.3fr)]', detailBody: 'p-0' }"
>
  …
</UISplitView>`,
}

/** The copyable examples of the split view page, in English. */
export const splitViewEnglishExamples = {
	splitView: `<script lang="ts">
  const chosen = signal<Conversation | null>(null)
  const showDetail = signal(false)

  function choose(conversation: Conversation) {
    chosen.value = conversation
    // On a narrow screen, go to the detail; its back button returns to the list.
    showDetail.value = true
  }
</script>

<template>
  <UISplitView
    listLabel="Conversations"
    detailLabel="Chosen conversation"
    backLabel="Back to the conversations"
    class="h-[36rem]"
    model:detail="showDetail"
    bind:selected="chosen.value !== null"
  >
    <snippet name="listHeader"><h2>Inbox</h2></snippet>
    <snippet name="list">
      <ul>
        <li each:of="conversations" each:as="conversation" each:key="conversation.id">
          <UIButton variant="ghost" bind:pressed="conversation === chosen.value" on:click="() => choose(conversation)">
            {conversation.name}
          </UIButton>
        </li>
      </ul>
    </snippet>
    <snippet name="detailHeader"><h3>{chosen.value?.name}</h3></snippet>
    <snippet name="detail"><p>{chosen.value?.text}</p></snippet>
    <snippet name="detailFooter"><UIButton color="primary">Reply</UIButton></snippet>
    <snippet name="empty"><UIEmpty title="Choose a conversation" /></snippet>
  </UISplitView>
</template>`,
	loading: `<UISplitView
  listLabel="Articles"
  detailLabel="Article editor"
  model:detail="showDetail"
  bind:loading="loading.value"
  bind:selected="chosen.value !== null"
>
  <snippet name="list">…</snippet>
  <snippet name="detail">…</snippet>
  <!-- Without this snippet, the detail shows some <UISkeleton> placeholders -->
  <snippet name="loading"><UISkeleton bind:lines="2" /></snippet>
</UISplitView>`,
	columns: `<UISplitView
  listLabel="Orders"
  detailLabel="Chosen order"
  columns="list-wide"
  padding="sm"
  bind:ui="{ body: 'lg:grid-cols-[minmax(18rem,0.7fr)_minmax(28rem,1.3fr)]', detailBody: 'p-0' }"
>
  …
</UISplitView>`,
}
