/** Ejemplos copiables de la página de composer. */
export const composerExamples = {
	usage: `<script lang="ts">
  const draft = signal('')

  function send(text: string) {
    // text ya está recortado; el campo se vacía solo
    messages.value = [...messages.value, { id: crypto.randomUUID(), own: true, text }]
  }
</script>

<template>
  <UIComposer model="draft" placeholder="Escribe un mensaje…" on:submit="send" />
</template>`,
	loading: `<script lang="ts">
  const replying = signal(false)
  let controller: AbortController | undefined

  async function ask(text: string) {
    replying.value = true
    controller = new AbortController()
    try {
      await reply(text, controller.signal)
    } finally {
      replying.value = false
    }
  }

  const stop = () => controller?.abort()
</script>

<template>
  <!-- Con loading el botón es «Detener» y emite stop; el campo sigue editable pero no envía -->
  <UIComposer bind:loading="replying.value" on:submit="ask" on:stop="stop" />
</template>`,
	submitOn: `<!-- Enter envía y Mayús + Enter salta de línea (por defecto) -->
<UIComposer on:submit="send" />

<!-- Ctrl/Cmd + Enter envía y Enter salta de línea -->
<UIComposer submitOn="mod-enter" on:submit="send" />`,
	rows: `<!-- Empieza con dos líneas, crece con el texto hasta cuatro y después se desplaza -->
<UIComposer bind:rows="2" bind:maxRows="4" on:submit="send" />`,
	extras: `<script lang="ts">
  const files = signal([{ id: 1, name: 'informe.pdf' }, { id: 2, name: 'foto.jpg' }])
  const remove = (id: number) => (files.value = files.value.filter((file) => file.id !== id))
</script>

<template>
  <!-- allowEmpty permite enviar sólo los adjuntos -->
  <UIComposer allowEmpty on:submit="(text) => send(text, files.value)">
    <snippet name="attachments">
      <UIAttachmentGroup layout="scroll" aria-label="Archivos adjuntos">
        <UIAttachment
          each:of="files.value"
          each:as="file"
          each:key="file.id"
          as="li"
          bind:name="file.name"
          removable
          on:remove="() => remove(file.id)"
        />
      </UIAttachmentGroup>
    </snippet>
    <snippet name="actions">
      <UIIconButton label="Adjuntar un archivo" icon="plus" size="sm" variant="ghost" on:click="pick" />
    </snippet>
  </UIComposer>

  <!-- Tu propio botón de enviar: recibe { loading, canSubmit } -->
  <UIComposer on:submit="send">
    <snippet name="submit" params="state">
      <UIButton type="submit" size="sm" bind:disabled="!state.canSubmit">Publicar</UIButton>
    </snippet>
  </UIComposer>
</template>`,
	footer: `<UIComposer on:submit="send">
  <snippet name="footer">El asistente puede equivocarse. Revisa la información importante.</snippet>
</UIComposer>`,
	native: `<!-- Sin JavaScript el formulario se envía con su botón: name da el campo; action, method y los demás atributos van al form -->
<UIComposer name="message" action="/messages" method="post" placeholder="Escribe un mensaje…" />

<!-- Con action emite submit y deja que el navegador lo envíe: no vacía el campo ni retiene el evento -->
<UIComposer name="message" action="/messages" method="post" on:submit="(text) => track(text)" />`,
	layout: `<UILayoutChat sidebarId="chats" label="Chat">
  …
  <snippet name="composer">
    <UIComposer model="draft" bind:loading="replying.value" on:submit="send" on:stop="stop">
      <snippet name="footer">Enter envía, Mayús + Enter salta de línea.</snippet>
    </UIComposer>
  </snippet>
</UILayoutChat>`,
	ref: `<script lang="ts">
  const composer = useElementRef('composer')
  const quote = (text: string) => {
    draft.value = '> ' + text + '\\n'
    composer.value?.focus()
  }
</script>

<template>
  <UIComposer ref:composer model="draft" on:submit="send" />
  <UIButton on:click="() => composer.value?.clear()">Descartar el borrador</UIButton>
</template>`,
	theme: `<UIComposer size="lg" radius="xl" on:submit="send" />

<!-- ui añade clases a cada slot -->
<UIComposer bind:ui="{ field: 'bg-ui-surface', footer: 'text-center' }" on:submit="send" />`,
	messages: `export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: {
    messages: { es: { composer: { label: 'Tu mensaje', send: 'Mandar', stop: 'Parar' } } },
    defaults: { composer: { size: 'lg', radius: 'xl' } },
  },
})`,
}

/** The same examples, in English. */
export const composerEnglishExamples = {
	usage: `<script lang="ts">
  const draft = signal('')

  function send(text: string) {
    // text is already trimmed; the field empties itself
    messages.value = [...messages.value, { id: crypto.randomUUID(), own: true, text }]
  }
</script>

<template>
  <UIComposer model="draft" placeholder="Write a message…" on:submit="send" />
</template>`,
	loading: `<script lang="ts">
  const replying = signal(false)
  let controller: AbortController | undefined

  async function ask(text: string) {
    replying.value = true
    controller = new AbortController()
    try {
      await reply(text, controller.signal)
    } finally {
      replying.value = false
    }
  }

  const stop = () => controller?.abort()
</script>

<template>
  <!-- With loading the button is «Stop» and emits stop; the field stays editable but does not send -->
  <UIComposer bind:loading="replying.value" on:submit="ask" on:stop="stop" />
</template>`,
	submitOn: `<!-- Enter sends and Shift + Enter breaks the line (the default) -->
<UIComposer on:submit="send" />

<!-- Ctrl/Cmd + Enter sends and Enter breaks the line -->
<UIComposer submitOn="mod-enter" on:submit="send" />`,
	rows: `<!-- Starts with two lines, grows with the text up to four and then scrolls -->
<UIComposer bind:rows="2" bind:maxRows="4" on:submit="send" />`,
	extras: `<script lang="ts">
  const files = signal([{ id: 1, name: 'report.pdf' }, { id: 2, name: 'photo.jpg' }])
  const remove = (id: number) => (files.value = files.value.filter((file) => file.id !== id))
</script>

<template>
  <!-- allowEmpty lets a message with only attachments be sent -->
  <UIComposer allowEmpty on:submit="(text) => send(text, files.value)">
    <snippet name="attachments">
      <UIAttachmentGroup layout="scroll" aria-label="Attached files">
        <UIAttachment
          each:of="files.value"
          each:as="file"
          each:key="file.id"
          as="li"
          bind:name="file.name"
          removable
          on:remove="() => remove(file.id)"
        />
      </UIAttachmentGroup>
    </snippet>
    <snippet name="actions">
      <UIIconButton label="Attach a file" icon="plus" size="sm" variant="ghost" on:click="pick" />
    </snippet>
  </UIComposer>

  <!-- Your own send button: it receives { loading, canSubmit } -->
  <UIComposer on:submit="send">
    <snippet name="submit" params="state">
      <UIButton type="submit" size="sm" bind:disabled="!state.canSubmit">Publish</UIButton>
    </snippet>
  </UIComposer>
</template>`,
	footer: `<UIComposer on:submit="send">
  <snippet name="footer">The assistant can make mistakes. Check important information.</snippet>
</UIComposer>`,
	native: `<!-- Without JavaScript the form is sent with its button: name gives the field; action, method and the other attributes go to the form -->
<UIComposer name="message" action="/messages" method="post" placeholder="Write a message…" />

<!-- With action it emits submit and lets the browser send it: it does not empty the field or hold the event -->
<UIComposer name="message" action="/messages" method="post" on:submit="(text) => track(text)" />`,
	layout: `<UILayoutChat sidebarId="chats" label="Chat">
  …
  <snippet name="composer">
    <UIComposer model="draft" bind:loading="replying.value" on:submit="send" on:stop="stop">
      <snippet name="footer">Enter sends, Shift + Enter breaks the line.</snippet>
    </UIComposer>
  </snippet>
</UILayoutChat>`,
	ref: `<script lang="ts">
  const composer = useElementRef('composer')
  const quote = (text: string) => {
    draft.value = '> ' + text + '\\n'
    composer.value?.focus()
  }
</script>

<template>
  <UIComposer ref:composer model="draft" on:submit="send" />
  <UIButton on:click="() => composer.value?.clear()">Discard the draft</UIButton>
</template>`,
	theme: `<UIComposer size="lg" radius="xl" on:submit="send" />

<!-- ui adds classes to each slot -->
<UIComposer bind:ui="{ field: 'bg-ui-surface', footer: 'text-center' }" on:submit="send" />`,
	messages: `export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  ui: {
    messages: { en: { composer: { label: 'Your message', send: 'Post', stop: 'Cancel' } } },
    defaults: { composer: { size: 'lg', radius: 'xl' } },
  },
})`,
}
