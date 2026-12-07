export const layoutChatExamples = {
	usage: `<!-- app/pages/chat.meeko: la página es el armazón y ocupa la ventana -->
<UILayoutChat sidebarId="chats" label="Chat">
  <snippet name="sidebar">
    <UISidebar id="chats" bind:bar="false" bind:groups="groups" />
  </snippet>
  <snippet name="header">
    <strong>{current.title}</strong>
  </snippet>
  <UIMessageScroller bind:items="messages.value" bind:label="'Mensajes'">
    <snippet name="item" params="message">
      <UIMessage bind:author="message.author" bind:align="message.own ? 'end' : 'start'">
        <UIBubble>{message.text}</UIBubble>
      </UIMessage>
    </snippet>
  </UIMessageScroller>
  <snippet name="composer">
    <form on:submit="send">
      <UIInputGroup>
        <UITextarea model="draft" aria-label="Mensaje" />
        <snippet name="bottom">
          <UIButton type="submit" size="sm" class="ms-auto">Enviar</UIButton>
        </snippet>
      </UIInputGroup>
    </form>
  </snippet>
</UILayoutChat>`,
	embedded: `<!-- Dentro de un panel que ya tiene su <main>: sin <main> ni enlace para saltar -->
<UILayoutDashboard scroll="main" flush sidebarId="menu">
  <snippet name="sidebar"><UISidebar id="menu" bind:bar="false" bind:groups="groups" /></snippet>
  <UILayoutChat embedded label="Chat con Ana">
    <snippet name="header"><strong>Ana</strong></snippet>
    <UIMessageScroller bind:items="messages.value" bind:label="'Mensajes'">…</UIMessageScroller>
    <snippet name="composer">…</snippet>
  </UILayoutChat>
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
<UILayoutChat sidebarId="chats" label="Chat">
  <snippet name="sidebar">
    <UISidebar id="chats" bind:bar="false" bind:groups="groups" />
  </snippet>
  <snippet name="header">
    <strong>{current.title}</strong>
  </snippet>
  <UIMessageScroller bind:items="messages.value" bind:label="'Messages'">
    <snippet name="item" params="message">
      <UIMessage bind:author="message.author" bind:align="message.own ? 'end' : 'start'">
        <UIBubble>{message.text}</UIBubble>
      </UIMessage>
    </snippet>
  </UIMessageScroller>
  <snippet name="composer">
    <form on:submit="send">
      <UIInputGroup>
        <UITextarea model="draft" aria-label="Message" />
        <snippet name="bottom">
          <UIButton type="submit" size="sm" class="ms-auto">Send</UIButton>
        </snippet>
      </UIInputGroup>
    </form>
  </snippet>
</UILayoutChat>`,
	embedded: `<!-- Inside a panel that already has its <main>: no <main> and no skip link -->
<UILayoutDashboard scroll="main" flush sidebarId="menu">
  <snippet name="sidebar"><UISidebar id="menu" bind:bar="false" bind:groups="groups" /></snippet>
  <UILayoutChat embedded label="Chat with Ana">
    <snippet name="header"><strong>Ana</strong></snippet>
    <UIMessageScroller bind:items="messages.value" bind:label="'Messages'">…</UIMessageScroller>
    <snippet name="composer">…</snippet>
  </UILayoutChat>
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
