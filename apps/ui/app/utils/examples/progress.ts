/** Ejemplos copiables de la página de progress, en español. */
export const progressExamples = {
	progress: `<script lang="ts">
  const done = signal(3)
</script>

<template>
  <UIProgress
    aria-label="Archivos subidos"
    bind:aria-valuetext="\`\${done.value} de 10 archivos\`"
    bind:value="done.value"
    bind:max="10"
  />
</template>`,
	indeterminate: `<!-- Sin value, la barra es indeterminada: se desplaza y lleva aria-busy -->
<UIProgress aria-label="Preparando la exportación" />`,
	appearance: `<UIProgress aria-label="Espacio usado" color="success" bind:value="60" />
<UIProgress aria-label="Subida" size="lg" bind:value="45" />
<UIProgress aria-label="Subida" variant="soft" color="info" size="sm" bind:value="45" />`,
}

/** The copyable examples of the progress page, in English. */
export const progressEnglishExamples = {
	progress: `<script lang="ts">
  const done = signal(3)
</script>

<template>
  <UIProgress
    aria-label="Uploaded files"
    bind:aria-valuetext="\`\${done.value} of 10 files\`"
    bind:value="done.value"
    bind:max="10"
  />
</template>`,
	indeterminate: `<!-- Without value, the bar is indeterminate: it slides and has aria-busy -->
<UIProgress aria-label="Preparing the export" />`,
	appearance: `<UIProgress aria-label="Space used" color="success" bind:value="60" />
<UIProgress aria-label="Upload" size="lg" bind:value="45" />
<UIProgress aria-label="Upload" variant="soft" color="info" size="sm" bind:value="45" />`,
}
