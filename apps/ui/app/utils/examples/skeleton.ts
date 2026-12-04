/** Ejemplos copiables de la página de skeleton, en español. */
export const skeletonExamples = {
	skeleton: `<script lang="ts">
  const loading = signal(true)
</script>

<template>
  <UISkeleton
    if:when="loading.value"
    bind:lines="3"
    bind:widths="['full', 'long', 'short']" />
  <p if:when="!loading.value">Ya ha llegado el contenido.</p>
</template>`,
}

/** The copyable examples of the skeleton page, in English. */
export const skeletonEnglishExamples = {
	skeleton: `<script lang="ts">
  const loading = signal(true)
</script>

<template>
  <UISkeleton
    if:when="loading.value"
    bind:lines="3"
    bind:widths="['full', 'long', 'short']" />
  <p if:when="!loading.value">The content has arrived.</p>
</template>`,
}
