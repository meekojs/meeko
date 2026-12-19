/** Ejemplos copiables de la página de toast, en español. */
export const toastExamples = {
	toast: `<script lang="ts">
  const toast = useToast()
</script>

<template>
  <UIButton on:click="() => toast.add({ text: 'Cambios guardados', color: 'success', duration: 5000 })">
    Guardar
  </UIButton>
</template>`,
	titled: `<script lang="ts">
  const toast = useToast()
</script>

<template>
  <UIButton on:click="() => toast.add({ title: 'Plan activado', description: 'Ya puedes invitar a tu equipo', color: 'success' })">
    Activar
  </UIButton>
</template>`,
}

/** The copyable examples of the toast page, in English. */
export const toastEnglishExamples = {
	toast: `<script lang="ts">
  const toast = useToast()
</script>

<template>
  <UIButton on:click="() => toast.add({ text: 'Changes saved', color: 'success', duration: 5000 })">
    Save
  </UIButton>
</template>`,
	titled: `<script lang="ts">
  const toast = useToast()
</script>

<template>
  <UIButton on:click="() => toast.add({ title: 'Plan activated', description: 'You can now invite your team', color: 'success' })">
    Activate
  </UIButton>
</template>`,
}
