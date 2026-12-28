export const useFieldValueEnglishExamples = {
	control: `<script lang="ts">
	const { field, label } = defineProps<{
		field?: FormField<null | number>
		label: string
	}>()

	const model = defineModel<null | number>({ default: null })

	// The one of the form field, if there is one, and otherwise its own.
	const value = useFieldValue(() => field, model)
</script>

<template>
	<UINumberInput model="model" bind:field="field" bind:label="label" />
	<UIButton on:click="() => (value.value = 50)">50 €</UIButton>
</template>`,
	use: `<!-- Standalone, with a signal. -->
<AmountInput label="Amount" model="amount" />

<!-- In a form, with its field. -->
<AmountInput label="Amount" bind:field="form.field('amount')" />`,
}
