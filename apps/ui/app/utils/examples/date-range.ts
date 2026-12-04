/** Ejemplos copiables de /components/date-range. */
export const dateRangeExamples = {
	dateRange: `<script lang="ts">
  import type { UIDateRangeValue } from '@meekojs/ui/runtime'

  const from = signal('')
  const to = signal('')
  // «Hoy» del servidor: los atajos salen activos en el HTML y coinciden al hidratar.
  const today = '2026-11-24'
  function load(range: UIDateRangeValue) {
    // Sólo llega un rango completo y válido.
  }
</script>

<template>
  <UIDateRange label="Periodo" model:from="from" model:to="to"
    fromName="desde" toName="hasta" bind:today="today"
    min="2020-01-01" bind:max="today" bind:maxDays="366" on:change="load" />
</template>`,
	dateRangeField: `<UIField id="period" label="Periodo de ventas" hint="Hasta 366 días">
  <snippet name="default" params="id, describedBy">
    <UIDateRange bind:id="id" bind:describedBy="describedBy"
      model:from="from" model:to="to" bind:maxDays="366" bind:presets="[]" />
  </snippet>
</UIField>`,
	presets: `<script lang="ts">
  import type { UIDateRangePreset } from '@meekojs/ui/runtime'

  const yesterday: UIDateRangePreset = {
    label: 'Ayer',
    range: (today) => {
      const day = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)
      return { from: day, to: day }
    },
  }
</script>

<template>
  <UIDateRange label="Periodo" model:from="from" model:to="to" bind:presets="[yesterday]" />
</template>`,
}

export const dateRangeEnglishExamples = {
	dateRange: `<script lang="ts">
  import type { UIDateRangeValue } from '@meekojs/ui/runtime'

  const from = signal('')
  const to = signal('')
  // The server's “today”: the shortcuts are active in the HTML and match on hydration.
  const today = '2026-11-24'
  function load(range: UIDateRangeValue) {
    // Only a complete and valid range arrives.
  }
</script>

<template>
  <UIDateRange label="Period" model:from="from" model:to="to"
    fromName="from" toName="to" bind:today="today"
    min="2020-01-01" bind:max="today" bind:maxDays="366" on:change="load" />
</template>`,
	dateRangeField: `<UIField id="period" label="Sales period" hint="Up to 366 days">
  <snippet name="default" params="id, describedBy">
    <UIDateRange bind:id="id" bind:describedBy="describedBy"
      model:from="from" model:to="to" bind:maxDays="366" bind:presets="[]" />
  </snippet>
</UIField>`,
	presets: `<script lang="ts">
  import type { UIDateRangePreset } from '@meekojs/ui/runtime'

  const yesterday: UIDateRangePreset = {
    label: 'Yesterday',
    range: (today) => {
      const day = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)
      return { from: day, to: day }
    },
  }
</script>

<template>
  <UIDateRange label="Period" model:from="from" model:to="to" bind:presets="[yesterday]" />
</template>`,
}
