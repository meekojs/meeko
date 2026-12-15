/** Ejemplos copiables de /components/field. */
export const fieldExamples = {
	form: `<script lang="ts">
  const name = signal('')
  const error = signal<string | undefined>(undefined)
  function save() {
    error.value = name.value.trim() ? undefined : 'Escribe un nombre.'
  }
</script>

<template>
  <UIField id="name" label="Nombre" bind:error="error.value" required>
    <snippet name="default" params="id, describedBy">
      <UIInput bind:id="id" bind:describedBy="describedBy"
        model="name" bind:invalid="Boolean(error.value)" required />
    </snippet>
  </UIField>
  <UIButton on:click="save">Guardar</UIButton>
</template>`,
	meta: `<UIField id="bio" label="Biografía" description="Una frase sobre ti."
  hint="Se muestra en tu perfil." bind:counter="bio.value.length + '/160'">
  <snippet name="default" params="id, describedBy">
    <UITextarea model="bio" bind:id="id" bind:describedBy="describedBy" bind:maxlength="160" />
  </snippet>
</UIField>`,
	width: `<UIField id="postal-code" label="Código postal" width="xs">
  <snippet name="default" params="id"><UIInput inputmode="numeric" bind:id="id" /></snippet>
</UIField>`,
	useForm: `<UIField bind:field="form.field('email')" label="Correo">
  <snippet name="default" params="id, describedBy">
    <UIInput type="email" bind:field="form.field('email')" />
  </snippet>
</UIField>`,
}

export const fieldEnglishExamples = {
	form: `<script lang="ts">
  const name = signal('')
  const error = signal<string | undefined>(undefined)
  function save() {
    error.value = name.value.trim() ? undefined : 'Write a name.'
  }
</script>

<template>
  <UIField id="name" label="Name" bind:error="error.value" required>
    <snippet name="default" params="id, describedBy">
      <UIInput bind:id="id" bind:describedBy="describedBy"
        model="name" bind:invalid="Boolean(error.value)" required />
    </snippet>
  </UIField>
  <UIButton on:click="save">Save</UIButton>
</template>`,
	meta: `<UIField id="bio" label="Bio" description="One sentence about you."
  hint="Shown on your profile." bind:counter="bio.value.length + '/160'">
  <snippet name="default" params="id, describedBy">
    <UITextarea model="bio" bind:id="id" bind:describedBy="describedBy" bind:maxlength="160" />
  </snippet>
</UIField>`,
	width: `<UIField id="postal-code" label="Postal code" width="xs">
  <snippet name="default" params="id"><UIInput inputmode="numeric" bind:id="id" /></snippet>
</UIField>`,
	useForm: `<UIField bind:field="form.field('email')" label="Email">
  <snippet name="default" params="id, describedBy">
    <UIInput type="email" bind:field="form.field('email')" />
  </snippet>
</UIField>`,
}
