/** Ejemplos copiables de la página de file-input, en español. */
export const fileInputExamples = {
	usage: `<script lang="ts">
  const chosen = signal<string[]>([])
  const rejected = signal(0)
</script>

<template>
  <!-- La subida es de la aplicación: el control sólo entrega los archivos que pasan accept y max. -->
  <UIFileInput
    label="Subir fotos"
    description="PNG o JPG, hasta 3 a la vez"
    accept="image/*"
    multiple
    bind:max="3"
    on:select="(files) => (chosen.value = files.map((file) => file.name))"
    on:reject="(files) => (rejected.value = files.length)"
  />
</template>`,
	compact: `<!-- Cuadrado, sólo con el icono: para una rejilla de miniaturas. label es su nombre accesible. -->
<UIFileInput compact label="Añadir fotos" accept="image/*" multiple on:select="addPhotos" />`,
	states: `<!-- loading mientras sube; error y describedBy llegan del UIField que lo contiene -->
<UIFileInput label="Subir informe" bind:loading="pending.value" on:select="upload" />

<UIField id="report" label="Informe" bind:error="error.value">
  <UIFileInput id="report" name="report" />
</UIField>`,
}

/** The copyable examples of the file-input page, in English. */
export const fileInputEnglishExamples = {
	usage: `<script lang="ts">
  const chosen = signal<string[]>([])
  const rejected = signal(0)
</script>

<template>
  <!-- The upload is the application's: the control only hands out the files that pass accept and max. -->
  <UIFileInput
    label="Upload photos"
    description="PNG or JPG, up to 3 at a time"
    accept="image/*"
    multiple
    bind:max="3"
    on:select="(files) => (chosen.value = files.map((file) => file.name))"
    on:reject="(files) => (rejected.value = files.length)"
  />
</template>`,
	compact: `<!-- A square with only the icon: for a grid of thumbnails. label is its accessible name. -->
<UIFileInput compact label="Add photos" accept="image/*" multiple on:select="addPhotos" />`,
	states: `<!-- loading while it uploads; error and describedBy come from the UIField around it -->
<UIFileInput label="Upload report" bind:loading="pending.value" on:select="upload" />

<UIField id="report" label="Report" bind:error="error.value">
  <UIFileInput id="report" name="report" />
</UIField>`,
}
