/** Ejemplos copiables de la página de card. */
export const cardExamples = {
	card: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UICard title="Tu espacio de trabajo">
  <p role="status">Cambios guardados: {count.value}</p>
  <snippet name="footer">
    <UIButton on:click="() => count.value++">Guardar cambio</UIButton>
  </snippet>
</UICard>
</template>`,
	cardTheme: `<UICard
	title="Resumen semanal"
	color="primary"
	radius="xl"
	elevation="md"
>
	3 proyectos actualizados
</UICard>
<UICard
	title="outline"
	variant="outline"
	color="primary"
>
	3 proyectos actualizados
</UICard>
<UICard
	title="glass"
	variant="glass"
	color="primary"
>
	3 proyectos actualizados
</UICard>
<UICard
	title="plain"
	variant="plain"
	color="primary"
>
	3 proyectos actualizados
</UICard>`,
}

/** Los mismos ejemplos, en inglés. */
export const cardEnglishExamples = {
	card: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UICard title="Your workspace">
  <p role="status">Saved changes: {count.value}</p>
  <snippet name="footer">
    <UIButton on:click="() => count.value++">Save change</UIButton>
  </snippet>
</UICard>
</template>`,
	cardTheme: `<UICard
	title="Weekly summary"
	color="primary"
	radius="xl"
	elevation="md"
>
	3 projects updated
</UICard>
<UICard
	title="outline"
	variant="outline"
	color="primary"
>
	3 projects updated
</UICard>
<UICard
	title="glass"
	variant="glass"
	color="primary"
>
	3 projects updated
</UICard>
<UICard
	title="plain"
	variant="plain"
	color="primary"
>
	3 projects updated
</UICard>`,
}
