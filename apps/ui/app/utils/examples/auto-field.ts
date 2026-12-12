/** Ejemplos copiables de /components/auto-field. */
export const autoFieldExamples = {
	usage: `<script lang="ts">
  const form = useForm({ initial: { email: '', age: 30, news: true }, submit: save })
</script>

<template>
  <form bind:action="form.action" on:submit="form.submit">
    <UIAutoField bind:field="form.field('email')" label="Correo" type="email" required />
    <UIAutoField bind:field="form.field('age')" label="Edad" />
    <UIAutoField bind:field="form.field('news')" label="Recibir novedades" />
  </form>
</template>`,
	controls: `<UIAutoField bind:field="form.field('plan')" label="Plan" control="select" bind:options="['Gratis', 'Equipo']" />
<UIAutoField bind:field="form.field('note')" label="Nota" control="textarea" />
<UIAutoField bind:field="form.field('born')" label="Nacimiento" control="date" />`,
}

/** The same examples, in English. */
export const autoFieldEnglishExamples = {
	usage: `<script lang="ts">
  const form = useForm({ initial: { email: '', age: 30, news: true }, submit: save })
</script>

<template>
  <form bind:action="form.action" on:submit="form.submit">
    <UIAutoField bind:field="form.field('email')" label="Email" type="email" required />
    <UIAutoField bind:field="form.field('age')" label="Age" />
    <UIAutoField bind:field="form.field('news')" label="Receive news" />
  </form>
</template>`,
	controls: `<UIAutoField bind:field="form.field('plan')" label="Plan" control="select" bind:options="['Free', 'Team']" />
<UIAutoField bind:field="form.field('note')" label="Note" control="textarea" />
<UIAutoField bind:field="form.field('born')" label="Birth date" control="date" />`,
}
