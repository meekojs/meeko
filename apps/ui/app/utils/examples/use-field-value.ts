export const useFieldValueExamples = {
	control: `<script lang="ts">
	const { field, label } = defineProps<{
		field?: FormField<null | number>
		label: string
	}>()

	const model = defineModel<null | number>({ default: null })

	// El del campo del formulario, si lo hay, y si no, el suyo.
	const value = useFieldValue(() => field, model)
</script>

<template>
	<UINumberInput model="model" bind:field="field" bind:label="label" />
	<UIButton on:click="() => (value.value = 50)">50 €</UIButton>
</template>`,
	use: `<!-- Suelto, con una señal. -->
<AmountInput label="Importe" model="amount" />

<!-- En un formulario, con su campo. -->
<AmountInput label="Importe" bind:field="form.field('amount')" />`,
}
