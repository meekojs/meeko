**Un campo con `field` o con `model`.** Un componente de campo reutilizable puede servir dentro de un formulario, con `bind:field`, y fuera de él, con `model` o sin nada. Declare `field` opcional y el modelo por defecto con opciones sin nombre, `defineModel<string>({ default: "" })`, para que también sea opcional (véase [Modelos de componente](api.md#modelos-de-componente-definemodel-y-model)); con `defineModel<string>()`, `<AppTextField bind:field="…" />` da `TS2741` porque el modelo sería obligatorio. Elija entre los dos dentro de un `computed`:

```html
<!-- app/components/AppTextField.meeko -->
<script lang="ts">
	import type { FormField } from '@meekojs/meeko/framework'
	const props = defineProps<{ field?: FormField<string>; label: string; hint?: string; error?: string }>()
	// Sin field, el valor es el modelo: la señal del padre (model="señal") o una propia.
	const model = defineModel<string>({ default: '' })
	const ownId = useId()
	const id = computed(() => props.field?.id ?? ownId)
	const hintId = computed(() => `${id.value}-hint`)
	const errorId = computed(() => `${id.value}-error`)
	const value = computed(() => props.field?.value ?? model)
	const error = computed(() => (props.field ? props.field.error.value : props.error))
	const describedBy = computed(() => [props.hint ? hintId.value : '', error.value ? errorId.value : ''].filter(Boolean).join(' ') || null)
</script>
<template>
	<div class="field">
		<label bind:for="id.value">{props.label}</label>
		<input
			bind:id="id.value"
			bind:name="props.field?.name"
			model="value.value"
			bind:aria-invalid="error.value ? 'true' : null"
			bind:aria-describedby="describedBy.value"
		/>
		<p
			if:when="props.hint"
			class="field-hint"
			bind:id="hintId.value"
		>
			{props.hint}
		</p>
		<p
			if:when="error.value"
			class="field-error"
			bind:id="errorId.value"
		>
			{error.value}
		</p>
	</div>
</template>
```

```html
<form
	on:submit="form.submit"
	novalidate
>
	<AppTextField
		bind:field="form.field('email')"
		label="Correo"
	/>
</form>
<AppTextField
	model="query"
	label="Buscar"
	hint="Por nombre o correo."
/>
<AppTextField label="Notas" />
```
