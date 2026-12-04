export const commandPaletteExamples = {
	commandPalette: `<script lang="ts">
  const query = signal('')
  const pages = [{ title: 'Instalación', url: '/installation' }, { title: 'Temas', url: '/theming' }]
  const results = computed(() => pages.filter((page) => page.title.toLowerCase().includes(query.value.toLowerCase())))
</script>

<template>
  <UICommandPalette model:query="query" bind:results="results.value"
    bind:status="results.value.length ? 'ready' : 'empty'" hrefBy="url" labelBy="title" />
</template>`,
}

export const commandPaletteEnglishExamples = {
	commandPalette: `<script lang="ts">
  const query = signal('')
  const pages = [{ title: 'Installation', url: '/installation' }, { title: 'Theming', url: '/theming' }]
  const results = computed(() => pages.filter((page) => page.title.toLowerCase().includes(query.value.toLowerCase())))
</script>

<template>
  <UICommandPalette model:query="query" bind:results="results.value"
    bind:status="results.value.length ? 'ready' : 'empty'" hrefBy="url" labelBy="title" />
</template>`,
}
