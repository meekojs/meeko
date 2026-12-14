/** Ejemplos copiables de /components/form-errors. */
export const formErrorsExamples = {
	usage: `<script lang="ts">
  const form = useForm({ schema: signup, submit: save })
</script>

<template>
  <form novalidate on:submit="form.submit">
    <UIFormErrors bind:form="form" bind:labels="{ name: 'Nombre', email: 'Correo' }" />
    <UIAutoField label="Nombre" required bind:field="form.field('name')" />
    <UIAutoField label="Correo" required bind:field="form.field('email')" />
    <UICheckbox label="Acepto las condiciones" required bind:field="form.field('terms')" />
    <UIButton type="submit" color="primary">Enviar</UIButton>
  </form>
</template>`,
}

export const formErrorsEnglishExamples = {
	usage: `<script lang="ts">
  const form = useForm({ schema: signup, submit: save })
</script>

<template>
  <form novalidate on:submit="form.submit">
    <UIFormErrors bind:form="form" bind:labels="{ name: 'Name', email: 'Email' }" />
    <UIAutoField label="Name" required bind:field="form.field('name')" />
    <UIAutoField label="Email" required bind:field="form.field('email')" />
    <UICheckbox label="I accept the terms" required bind:field="form.field('terms')" />
    <UIButton type="submit" color="primary">Send</UIButton>
  </form>
</template>`,
}
