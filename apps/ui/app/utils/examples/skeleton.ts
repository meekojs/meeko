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
	height: `<script lang="ts">
  const loading = signal(true)
</script>

<template>
  <!-- Mide lo mismo que la línea de texto que sustituye: no se mueve nada al llegar el dato. -->
  <div class="text-sm">
    <UISkeleton if:when="loading.value" shape="line" class="w-40" />
    <template if:when="!loading.value">Ya ha llegado el contenido.</template>
  </div>

  <!-- Una barra de 24 px: con una altura en class, es una sola barra que la llena. -->
  <UISkeleton class="h-6 w-48" />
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
	height: `<script lang="ts">
  const loading = signal(true)
</script>

<template>
  <!-- It is as tall as the line of text it replaces: nothing moves when the data arrives. -->
  <div class="text-sm">
    <UISkeleton if:when="loading.value" shape="line" class="w-40" />
    <template if:when="!loading.value">The content has arrived.</template>
  </div>

  <!-- A 24 px bar: with a height in class, it is a single bar that fills it. -->
  <UISkeleton class="h-6 w-48" />
</template>`,
}
