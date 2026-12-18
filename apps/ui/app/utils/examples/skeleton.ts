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
  <div class="grid gap-1 text-sm">
    <div class="text-ui-muted">Estado del pedido</div>
    <UISkeleton if:when="loading.value" shape="line" class="w-40" />
    <div if:when="!loading.value">Ya ha llegado el contenido.</div>
    <div>Gracias por tu compra.</div>
  </div>

  <!-- Avatar y dos líneas de texto: cada una mide una línea de text-sm. -->
  <div class="flex items-center gap-3 text-sm">
    <UISkeleton decorative shape="circle" />
    <UISkeleton decorative shape="line" bind:lines="2" bind:widths="['long', 'short']" class="w-48" />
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
  <div class="grid gap-1 text-sm">
    <div class="text-ui-muted">Order status</div>
    <UISkeleton if:when="loading.value" shape="line" class="w-40" />
    <div if:when="!loading.value">The content has arrived.</div>
    <div>Thank you for your purchase.</div>
  </div>

  <!-- Avatar and two lines of text: each is as tall as a text-sm line. -->
  <div class="flex items-center gap-3 text-sm">
    <UISkeleton decorative shape="circle" />
    <UISkeleton decorative shape="line" bind:lines="2" bind:widths="['long', 'short']" class="w-48" />
  </div>

  <!-- A 24 px bar: with a height in class, it is a single bar that fills it. -->
  <UISkeleton class="h-6 w-48" />
</template>`,
}
