/** Ejemplos copiables de /components/tour. */
export const tourExamples = {
	usage: `<script lang="ts">
  const open = signal(false)
  const items = [
    { title: 'Te damos la bienvenida', description: 'Dos paradas y empiezas.' },
    { target: '#new-project', title: 'Crea tu primer proyecto', description: 'Todo empieza aquí.' },
    { target: '#search', title: 'Busca lo que sea', placement: 'right' },
  ]
</script>

<template>
  <UIButton id="new-project">Nuevo proyecto</UIButton>
  <UIButton id="search" variant="outline">Buscar</UIButton>
  <UIButton variant="ghost" on:click="() => (open.value = true)">Ver el recorrido</UIButton>
  <UITour model="open" bind:items="items" />
</template>`,
	once: `<UITour storageKey="recorrido-inicio" bind:items="items" />`,
	account: `<UITour model="open" bind:items="items" on:close="(reason, step) => saveTour({ reason, step })" />`,
	content: `<UITour model="open" bind:items="items">
  <snippet name="step" params="item, index">
    <p>{item.description}</p>
    <UIKbd if:when="index === 2">Ctrl K</UIKbd>
  </snippet>
</UITour>`,
}

/** The same examples, in English. */
export const tourEnglishExamples = {
	usage: `<script lang="ts">
  const open = signal(false)
  const items = [
    { title: 'Welcome', description: 'Two stops and you are ready.' },
    { target: '#new-project', title: 'Create your first project', description: 'Everything starts here.' },
    { target: '#search', title: 'Search for anything', placement: 'right' },
  ]
</script>

<template>
  <UIButton id="new-project">New project</UIButton>
  <UIButton id="search" variant="outline">Search</UIButton>
  <UIButton variant="ghost" on:click="() => (open.value = true)">Take the tour</UIButton>
  <UITour model="open" bind:items="items" />
</template>`,
	once: `<UITour storageKey="home-tour" bind:items="items" />`,
	account: `<UITour model="open" bind:items="items" on:close="(reason, step) => saveTour({ reason, step })" />`,
	content: `<UITour model="open" bind:items="items">
  <snippet name="step" params="item, index">
    <p>{item.description}</p>
    <UIKbd if:when="index === 2">Ctrl K</UIKbd>
  </snippet>
</UITour>`,
}
