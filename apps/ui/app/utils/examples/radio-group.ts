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
	cards: `<script lang="ts">
  const delivery = signal('standard')
  const deliveries = [
    { value: 'standard', label: 'Estándar', description: 'De tres a cinco días. Gratis.' },
    { value: 'express', label: 'Exprés', description: 'Mañana antes de las 12:00.' },
  ]
</script>

<template>
  <UIRadioGroup name="delivery" layout="cards" model="delivery" legend="Entrega" bind:options="deliveries" />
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
	cards: `<script lang="ts">
  const delivery = signal('standard')
  const deliveries = [
    { value: 'standard', label: 'Standard', description: 'Three to five days. Free.' },
    { value: 'express', label: 'Express', description: 'Tomorrow before 12:00.' },
  ]
</script>

<template>
  <UIRadioGroup name="delivery" layout="cards" model="delivery" legend="Delivery" bind:options="deliveries" />
</template>`,
	messages: `<UIRadioGroup model="billing" legend="Billing period" name="billing" required
  description="You can change it later."
  bind:error="billing.value ? undefined : 'Choose a period.'" bind:options="periods" />`,
}
