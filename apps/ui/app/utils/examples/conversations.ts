export const conversationsExamples = {
	usage: `<UIConversations
  filterable
  model="current"
  bind:items="conversations.value"
  on:select="(conversation) => open(conversation)"
>
  <snippet name="filters">
    <UISegmentedControl size="sm" model="only" label="Mostrar" bind:options="options" />
  </snippet>
</UIConversations>`,
	data: `const conversations: UIConversation[] = rows.map((row) => ({
  value: row.id,
  label: row.name,
  image: row.avatar,
  preview: row.lastMessage,
  time: row.lastMessageAt, // '2026-12-12T14:03:00Z'
  unread: row.unread,
  online: row.online,
  typing: row.typing,
  pinned: row.pinned,
  muted: row.muted,
}))`,
	links: `const conversations: UIConversation[] = rows.map((row) => ({
  value: row.id,
  label: row.name,
  to: '/chats/[id]',
  params: { id: row.id },
}))`,
	search: `<!-- El servidor busca con «query» y la lista pinta lo que llega -->
<UIConversations filterable manual model:filter="query" bind:items="results.value" bind:loading="searching.value" />`,
	actions: `<UIConversations model="current" bind:items="conversations.value">
  <snippet name="actions" params="item">
    <UIMenu size="sm" placement="bottom-end" bind:ariaLabel="\`Acciones de \${item.label}\`" bind:items="actionsFor(item)" />
  </snippet>
</UIConversations>`,
	picture: `<!-- En un chat con un solo asistente las iniciales no dicen nada -->
<UIConversations hidePicture model="current" bind:items="conversations.value" />`,
}

/** The same examples, in English. */
export const conversationsEnglishExamples = {
	usage: `<UIConversations
  filterable
  model="current"
  bind:items="conversations.value"
  on:select="(conversation) => open(conversation)"
>
  <snippet name="filters">
    <UISegmentedControl size="sm" model="only" label="Show" bind:options="options" />
  </snippet>
</UIConversations>`,
	data: `const conversations: UIConversation[] = rows.map((row) => ({
  value: row.id,
  label: row.name,
  image: row.avatar,
  preview: row.lastMessage,
  time: row.lastMessageAt, // '2026-12-12T14:03:00Z'
  unread: row.unread,
  online: row.online,
  typing: row.typing,
  pinned: row.pinned,
  muted: row.muted,
}))`,
	links: `const conversations: UIConversation[] = rows.map((row) => ({
  value: row.id,
  label: row.name,
  to: '/chats/[id]',
  params: { id: row.id },
}))`,
	search: `<!-- The server searches with "query" and the list paints what comes -->
<UIConversations filterable manual model:filter="query" bind:items="results.value" bind:loading="searching.value" />`,
	actions: `<UIConversations model="current" bind:items="conversations.value">
  <snippet name="actions" params="item">
    <UIMenu size="sm" placement="bottom-end" bind:ariaLabel="\`Actions of \${item.label}\`" bind:items="actionsFor(item)" />
  </snippet>
</UIConversations>`,
	picture: `<!-- In a chat with a single assistant the initials say nothing -->
<UIConversations hidePicture model="current" bind:items="conversations.value" />`,
}
