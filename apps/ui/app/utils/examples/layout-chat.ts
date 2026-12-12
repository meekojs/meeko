export const layoutChatExamples = {
	usage: `<!-- app/pages/chat.meeko: la página es el armazón y ocupa la ventana -->
<script lang="ts">
  const current = signal('')
  const open = signal(false)
  const chosen = computed(() => conversations.value.find((item) => item.value === current.value))
</script>

<template>
  <UILayoutChat model:detail="open" bind:sidebar="{ persist: true, groups, accounts, user }" bind:selected="chosen.value !== undefined">
    <snippet name="listHeader"><strong>Chats</strong></snippet>
    <snippet name="list">
      <UIConversations filterable model="current" bind:items="conversations.value" on:select="() => (open.value = true)" />
    </snippet>
    <snippet name="header"><strong>{chosen.value?.label}</strong></snippet>
    <UIPage fill>
      <UIEmpty if:when="!chosen.value" title="Elige una conversación" />
      <UIMessageScroller if:when="chosen.value" label="Mensajes" bind:items="messages.value">
        <snippet name="item" params="message">
          <UIMessage bind:author="message.author" bind:align="message.own ? 'end' : 'start'">
            <UIBubble>{message.text}</UIBubble>
          </UIMessage>
        </snippet>
      </UIMessageScroller>
    </UIPage>
    <snippet name="composer">
      <UIComposer model="draft" on:submit="send" />
    </snippet>
  </UILayoutChat>
</template>`,
	routes: `<!-- app/layouts/chat.meeko: cada conversación es la página /chats/[id] -->
<script lang="ts">
  const route = useRoute()
  const open = signal(route.params.value.id !== undefined)
  // Sigue a la ruta, también con el botón «atrás» del navegador.
  effect(() => {
    open.value = route.params.value.id !== undefined
  })
</script>

<template>
  <UILayoutChat model:detail="open" bind:sidebar="sidebar">
    <snippet name="list">
      <UIConversations bind:items="conversations" on:select="() => (open.value = true)" />
    </snippet>
    <MeekoOutlet />
  </UILayoutChat>
</template>`,
	embedded: `<!-- Dentro de un panel que ya tiene su UIPage: sin otra UIPage ni enlace para saltar -->
<UILayoutDashboard scroll="main" flush sidebarId="menu">
  <snippet name="sidebar"><UISidebar id="menu" bind:bar="false" bind:groups="groups" /></snippet>
  <UIPage fill>
    <UILayoutChat embedded label="Chat con Ana">
      <snippet name="header"><strong>Ana</strong></snippet>
      <UIMessageScroller bind:items="messages.value" bind:label="'Mensajes'">…</UIMessageScroller>
      <snippet name="composer">…</snippet>
    </UILayoutChat>
  </UIPage>
</UILayoutDashboard>`,
	width: `<!-- Ancho de lectura de 64rem, con un margen lateral mínimo grande -->
<UILayoutChat width="lg" gutter="lg">…</UILayoutChat>

<!-- Los mensajes y la caja de envío a todo el ancho de la columna -->
<UILayoutChat width="full">…</UILayoutChat>`,
	sidebarId: `<UILayoutChat sidebarId="chats" menuLabel="Conversaciones">
  <snippet name="sidebar">
    <UISidebar id="chats" bind:bar="false" bind:groups="groups" />
  </snippet>
  …
</UILayoutChat>`,
	theme: `<!-- ui añade clases a cada zona; aquí, otro relleno lateral para la lista de mensajes -->
<UILayoutChat bind:ui="{ main: '[--ui-message-scroller-padding-inline:var(--ui-space-8)]', composer: 'bg-ui-surface' }">…</UILayoutChat>`,
}

export const layoutChatEnglishExamples = {
	usage: `<!-- app/pages/chat.meeko: the page is the shell and fills the window -->
<script lang="ts">
  const current = signal('')
  const open = signal(false)
  const chosen = computed(() => conversations.value.find((item) => item.value === current.value))
</script>

<template>
  <UILayoutChat model:detail="open" bind:sidebar="{ persist: true, groups, accounts, user }" bind:selected="chosen.value !== undefined">
    <snippet name="listHeader"><strong>Chats</strong></snippet>
    <snippet name="list">
      <UIConversations filterable model="current" bind:items="conversations.value" on:select="() => (open.value = true)" />
    </snippet>
    <snippet name="header"><strong>{chosen.value?.label}</strong></snippet>
    <UIPage fill>
      <UIEmpty if:when="!chosen.value" title="Choose a conversation" />
      <UIMessageScroller if:when="chosen.value" label="Messages" bind:items="messages.value">
        <snippet name="item" params="message">
          <UIMessage bind:author="message.author" bind:align="message.own ? 'end' : 'start'">
            <UIBubble>{message.text}</UIBubble>
          </UIMessage>
        </snippet>
      </UIMessageScroller>
    </UIPage>
    <snippet name="composer">
      <UIComposer model="draft" on:submit="send" />
    </snippet>
  </UILayoutChat>
</template>`,
	routes: `<!-- app/layouts/chat.meeko: each conversation is the page /chats/[id] -->
<script lang="ts">
  const route = useRoute()
  const open = signal(route.params.value.id !== undefined)
  // It follows the route, also with the back button of the browser.
  effect(() => {
    open.value = route.params.value.id !== undefined
  })
</script>

<template>
  <UILayoutChat model:detail="open" bind:sidebar="sidebar">
    <snippet name="list">
      <UIConversations bind:items="conversations" on:select="() => (open.value = true)" />
    </snippet>
    <MeekoOutlet />
  </UILayoutChat>
</template>`,
	embedded: `<!-- Inside a panel that already has its <main>: no <main> and no skip link -->
<UILayoutDashboard scroll="main" flush sidebarId="menu">
  <snippet name="sidebar"><UISidebar id="menu" bind:bar="false" bind:groups="groups" /></snippet>
  <UIPage fill>
    <UILayoutChat embedded label="Chat with Ana">
      <snippet name="header"><strong>Ana</strong></snippet>
      <UIMessageScroller bind:items="messages.value" bind:label="'Messages'">…</UIMessageScroller>
      <snippet name="composer">…</snippet>
    </UILayoutChat>
  </UIPage>
</UILayoutDashboard>`,
	width: `<!-- A reading width of 64rem, with a large minimum side margin -->
<UILayoutChat width="lg" gutter="lg">…</UILayoutChat>

<!-- The messages and the composer at the full width of the column -->
<UILayoutChat width="full">…</UILayoutChat>`,
	sidebarId: `<UILayoutChat sidebarId="chats" menuLabel="Conversations">
  <snippet name="sidebar">
    <UISidebar id="chats" bind:bar="false" bind:groups="groups" />
  </snippet>
  …
</UILayoutChat>`,
	theme: `<!-- ui adds classes to each zone; here, another side padding for the list of messages -->
<UILayoutChat bind:ui="{ main: '[--ui-message-scroller-padding-inline:var(--ui-space-8)]', composer: 'bg-ui-surface' }">…</UILayoutChat>`,
}
