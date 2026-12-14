/** Ejemplos copiables de /components/radio-group. */
export const radioGroupExamples = {
	radio: `<script lang="ts">
  const period = signal('week')
  const periods = [
    { value: 'day', label: 'Día' },
    { value: 'week', label: 'Semana' },
    { value: 'year', label: 'Año', disabled: true },
  ]
</script>

<template>
  <UIRadioGroup model="period" legend="Periodo" name="period" bind:options="periods" />
  <UIRadioGroup model="period" legend="Periodo" layout="segmented" bind:options="periods" />
</template>`,
	messages: `<UIRadioGroup model="billing" legend="Periodo de facturación" name="billing" required
  description="Puedes cambiarlo más tarde."
  bind:error="billing.value ? undefined : 'Elige un periodo.'" bind:options="periods" />`,
}

export const radioGroupEnglishExamples = {
	radio: `<script lang="ts">
  const period = signal('week')
  const periods = [
    { value: 'day', label: 'Day' },
    { value: 'week', label: 'Week' },
    { value: 'year', label: 'Year', disabled: true },
  ]
</script>

<template>
  <UIRadioGroup model="period" legend="Period" name="period" bind:options="periods" />
  <UIRadioGroup model="period" legend="Period" layout="segmented" bind:options="periods" />
</template>`,
	messages: `<UIRadioGroup model="billing" legend="Billing period" name="billing" required
  description="You can change it later."
  bind:error="billing.value ? undefined : 'Choose a period.'" bind:options="periods" />`,
}
