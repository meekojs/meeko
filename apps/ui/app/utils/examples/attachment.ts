/** Ejemplos copiables de la página de attachment. */
export const attachmentExamples = {
	attachment: `<script lang="ts">
  const files = signal<readonly Upload[]>([])

  function choose(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    for (const file of input.files ?? []) start(file)
    input.value = ''
  }
</script>

<template>
  <input type="file" multiple on:change="choose" />
  <UIAttachmentGroup aria-label="Archivos adjuntos">
    <UIAttachment
      each:of="files.value"
      each:as="file"
      each:key="file.id"
      as="li"
      bind:name="file.name"
      bind:type="file.type"
      bind:bytes="file.bytes"
      bind:state="file.state"
      bind:progress="file.progress"
      removable
      on:remove="() => remove(file.id)"
      on:retry="() => start(file.file)"
    />
  </UIAttachmentGroup>
</template>`,
	states: `<!-- Cada estado tiene su texto; la barra es un <progress> nativo -->
<UIAttachment name="informe-final-2026.pdf" bind:bytes="482304" />
<UIAttachment name="fotos-del-viaje.zip" bind:bytes="18350080" state="uploading" bind:progress="0.45" removable />
<UIAttachment name="video.mp4" state="uploading" removable /> <!-- sin progress, indeterminada -->
<UIAttachment name="presentacion.pptx" state="processing" />
<UIAttachment name="datos.csv" state="error" error="El servidor no responde" removable on:retry="send" />
<UIAttachment name="logo.png" state="done" />`,
	card: `<!-- La tarjeta pone la miniatura arriba; en una rejilla ocupa toda su columna -->
<UIAttachmentGroup layout="grid" aria-label="Imágenes">
  <UIAttachment as="li" orientation="card" name="costa.jpg" src="/img/costa.jpg" alt="Costa al amanecer" bind:bytes="1204000" removable />
  <UIAttachment as="li" orientation="card" name="informe.pdf" type="application/pdf" bind:bytes="482304" state="uploading" bind:progress="0.6" />
</UIAttachmentGroup>`,
	actions: `<!-- Un enlace, un botón que emite open y un enlace de descarga: las acciones quedan fuera -->
<UIAttachment name="manual.pdf" href="/docs/manual.pdf" target="_blank" downloadHref="/docs/manual.pdf" />
<UIAttachment name="informe.xlsx" openable on:open="preview" removable on:remove="discard" />
<UIAttachment name="notas.txt" removeLabel="Descartar las notas">
  <snippet name="actions">
    <UIIconButton label="Compartir notas.txt" icon="globe" bind:tooltip="false" size="sm" />
  </snippet>
</UIAttachment>`,
	group: `<!-- Una fila que se desplaza hacia los lados -->
<UIAttachmentGroup layout="scroll" aria-label="Archivos adjuntos">
  <UIAttachment as="li" each:of="files" each:as="file" each:key="file.id" bind:name="file.name" bind:bytes="file.bytes" removable />
</UIAttachmentGroup>`,
}

/** The same examples, in English. */
export const attachmentEnglishExamples = {
	attachment: `<script lang="ts">
  const files = signal<readonly Upload[]>([])

  function choose(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    for (const file of input.files ?? []) start(file)
    input.value = ''
  }
</script>

<template>
  <input type="file" multiple on:change="choose" />
  <UIAttachmentGroup aria-label="Attached files">
    <UIAttachment
      each:of="files.value"
      each:as="file"
      each:key="file.id"
      as="li"
      bind:name="file.name"
      bind:type="file.type"
      bind:bytes="file.bytes"
      bind:state="file.state"
      bind:progress="file.progress"
      removable
      on:remove="() => remove(file.id)"
      on:retry="() => start(file.file)"
    />
  </UIAttachmentGroup>
</template>`,
	states: `<!-- Each state has its text; the bar is a native <progress> -->
<UIAttachment name="final-report-2026.pdf" bind:bytes="482304" />
<UIAttachment name="trip-photos.zip" bind:bytes="18350080" state="uploading" bind:progress="0.45" removable />
<UIAttachment name="video.mp4" state="uploading" removable /> <!-- without progress, indeterminate -->
<UIAttachment name="slides.pptx" state="processing" />
<UIAttachment name="data.csv" state="error" error="The server does not answer" removable on:retry="send" />
<UIAttachment name="logo.png" state="done" />`,
	card: `<!-- The card puts the thumbnail on top; in a grid it fills its column -->
<UIAttachmentGroup layout="grid" aria-label="Images">
  <UIAttachment as="li" orientation="card" name="coast.jpg" src="/img/coast.jpg" alt="Coast at dawn" bind:bytes="1204000" removable />
  <UIAttachment as="li" orientation="card" name="report.pdf" type="application/pdf" bind:bytes="482304" state="uploading" bind:progress="0.6" />
</UIAttachmentGroup>`,
	actions: `<!-- A link, a button that emits open and a download link: the actions stay outside -->
<UIAttachment name="manual.pdf" href="/docs/manual.pdf" target="_blank" downloadHref="/docs/manual.pdf" />
<UIAttachment name="report.xlsx" openable on:open="preview" removable on:remove="discard" />
<UIAttachment name="notes.txt" removeLabel="Discard the notes">
  <snippet name="actions">
    <UIIconButton label="Share notes.txt" icon="globe" bind:tooltip="false" size="sm" />
  </snippet>
</UIAttachment>`,
	group: `<!-- A row that scrolls sideways -->
<UIAttachmentGroup layout="scroll" aria-label="Attached files">
  <UIAttachment as="li" each:of="files" each:as="file" each:key="file.id" bind:name="file.name" bind:bytes="file.bytes" removable />
</UIAttachmentGroup>`,
}
