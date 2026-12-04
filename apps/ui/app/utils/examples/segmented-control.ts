/** Ejemplos copiables de /components/segmented-control. */
export const segmentedControlExamples = {
	segmented: `<script lang="ts">
  const days = signal('30')
  const options = [
    { value: '7', label: '7 días' },
    { value: '30', label: '30 días' },
    { value: '90', label: '90 días' },
  ]
</script>

<template>
  <form method="get">
    <UISegmentedControl legend="Periodo del gráfico" hideLegend size="sm" name="days" model="days" bind:options="options" />
  </form>
</template>`,
	ariaLabel: `<UISegmentedControl ariaLabel="Intervalo" name="range" model="range" bind:options="ranges" />`,
}

export const segmentedControlEnglishExamples = {
	segmented: `<script lang="ts">
  const days = signal('30')
  const options = [
    { value: '7', label: '7 days' },
    { value: '30', label: '30 days' },
    { value: '90', label: '90 days' },
  ]
</script>

<template>
  <form method="get">
    <UISegmentedControl legend="Chart period" hideLegend size="sm" name="days" model="days" bind:options="options" />
  </form>
</template>`,
	ariaLabel: `<UISegmentedControl ariaLabel="Range" name="range" model="range" bind:options="ranges" />`,
}
