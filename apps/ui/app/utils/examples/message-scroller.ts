/** Ejemplos copiables de la página de message-scroller. */
export const messageScrollerExamples = {
	messageScroller: `<script lang="ts">
  import { signal } from '@meekojs/meeko'

  const messages = signal([
    { id: 'm1', who: 'other', text: '¿Qué tal el despliegue?' },
    { id: 'm2', who: 'me', text: 'Bien, sin incidencias.' },
  ])
  const atEnd = signal(true)

  function add(text: string) {
    messages.value = [...messages.value, { id: 'm' + (messages.value.length + 1), who: 'me', text }]
  }
</script>

<template>
  <!-- Un alto: de una clase, de maxHeight o del contenedor -->
  <UIMessageScroller class="h-96" label="Conversación" bind:items="messages.value" model:atEnd="atEnd">
    <snippet name="item" params="message">
      <p>{message.text}</p>
    </snippet>
  </UIMessageScroller>
</template>

<!-- Sin items, los hijos del snippet por defecto son los mensajes; cada uno lleva data-message-id -->
<UIMessageScroller class="h-96" label="Registro">
  <snippet name="default">
    <p data-message-id="a">Primero</p>
    <p data-message-id="b">Segundo</p>
  </snippet>
</UIMessageScroller>`,
	history: `<script lang="ts">
  const messages = signal(latest)
  const loading = signal(false)
  const hasMore = signal(true)

  async function loadOlder() {
    loading.value = true
    const older = await api.messages.get({ before: messages.value[0]!.id })
    // Los antiguos van delante: la posición del lector no salta
    messages.value = [...older.items, ...messages.value]
    hasMore.value = older.hasMore
    loading.value = false
  }
</script>

<template>
  <UIMessageScroller
    class="h-96"
    bind:items="messages.value"
    bind:loading="loading.value"
    bind:hasMore="hasMore.value"
    on:top="loadOlder"
  >
    <snippet name="item" params="message">…</snippet>
  </UIMessageScroller>
</template>`,
	jump: `<script lang="ts">
  const scroller = useElementRef('scroller')

  // Lleva el mensaje al centro, lo resalta y le pasa el foco; false si no está
  function open(id: string) {
    scroller.value?.scrollToMessage(id)
  }
</script>

<template>
  <UIMessageScroller ref:scroller class="h-96" bind:items="messages.value">
    <snippet name="item" params="message">…</snippet>
  </UIMessageScroller>
  <UIButton on:click="() => open('m18')">Ir al mensaje 18</UIButton>
</template>`,
	position: `<!-- Empieza arriba, como un registro que se lee de arriba abajo -->
<UIMessageScroller position="start" class="h-72" bind:items="entries.value">
  <snippet name="item" params="entry">…</snippet>
</UIMessageScroller>`,
	tokens: `/* El hueco entre mensajes y el relleno de la lista */
.chat {
  --ui-message-scroller-gap: var(--ui-space-2);
  --ui-message-scroller-padding: var(--ui-space-6);
  /* Opcional: sólo el relleno lateral de la lista (sin declarar, los lados usan el de arriba) */
  --ui-message-scroller-padding-inline: var(--ui-space-10);
}

/* La barra es la fina de UIScrollArea */
.chat {
  --ui-scroll-area-thumb: var(--ui-foreground-subtle);
}`,
}

/** The same examples, in English. */
export const messageScrollerEnglishExamples = {
	messageScroller: `<script lang="ts">
  import { signal } from '@meekojs/meeko'

  const messages = signal([
    { id: 'm1', who: 'other', text: 'How did the deploy go?' },
    { id: 'm2', who: 'me', text: 'Fine, no incidents.' },
  ])
  const atEnd = signal(true)

  function add(text: string) {
    messages.value = [...messages.value, { id: 'm' + (messages.value.length + 1), who: 'me', text }]
  }
</script>

<template>
  <!-- A height: from a class, from maxHeight or from the container -->
  <UIMessageScroller class="h-96" label="Conversation" bind:items="messages.value" model:atEnd="atEnd">
    <snippet name="item" params="message">
      <p>{message.text}</p>
    </snippet>
  </UIMessageScroller>
</template>

<!-- Without items, the children of the default snippet are the messages; each has a data-message-id -->
<UIMessageScroller class="h-96" label="Log">
  <snippet name="default">
    <p data-message-id="a">First</p>
    <p data-message-id="b">Second</p>
  </snippet>
</UIMessageScroller>`,
	history: `<script lang="ts">
  const messages = signal(latest)
  const loading = signal(false)
  const hasMore = signal(true)

  async function loadOlder() {
    loading.value = true
    const older = await api.messages.get({ before: messages.value[0]!.id })
    // The old ones go first: the position of the reader does not jump
    messages.value = [...older.items, ...messages.value]
    hasMore.value = older.hasMore
    loading.value = false
  }
</script>

<template>
  <UIMessageScroller
    class="h-96"
    bind:items="messages.value"
    bind:loading="loading.value"
    bind:hasMore="hasMore.value"
    on:top="loadOlder"
  >
    <snippet name="item" params="message">…</snippet>
  </UIMessageScroller>
</template>`,
	jump: `<script lang="ts">
  const scroller = useElementRef('scroller')

  // Brings the message to the center, highlights it and focuses it; false if it is not there
  function open(id: string) {
    scroller.value?.scrollToMessage(id)
  }
</script>

<template>
  <UIMessageScroller ref:scroller class="h-96" bind:items="messages.value">
    <snippet name="item" params="message">…</snippet>
  </UIMessageScroller>
  <UIButton on:click="() => open('m18')">Go to message 18</UIButton>
</template>`,
	position: `<!-- It starts at the top, like a log that is read from top to bottom -->
<UIMessageScroller position="start" class="h-72" bind:items="entries.value">
  <snippet name="item" params="entry">…</snippet>
</UIMessageScroller>`,
	tokens: `/* The gap between messages and the padding of the list */
.chat {
  --ui-message-scroller-gap: var(--ui-space-2);
  --ui-message-scroller-padding: var(--ui-space-6);
  /* Optional: only the side padding of the list (if not declared, the sides use the one above) */
  --ui-message-scroller-padding-inline: var(--ui-space-10);
}

/* The scrollbar is the thin one of UIScrollArea */
.chat {
  --ui-scroll-area-thumb: var(--ui-foreground-subtle);
}`,
}
