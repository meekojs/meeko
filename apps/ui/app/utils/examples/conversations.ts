export const conversationsExamples = {
	usage: `<UIConversations
  filterable
  model="current"
  bind:items="conversations.value"
  on:select="(conversation) => open(conversation)"
>
  <snippet name="filters">
    <UISegmentedControl size="sm" model="only" ariaLabel="Mostrar" bind:options="options" />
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
    <UISegmentedControl size="sm" model="only" ariaLabel="Show" bind:options="options" />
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
}
