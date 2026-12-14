export const modalExamples = {
	modal: `<script lang="ts">
  const opened = signal(false)
</script>

<template>
  <UIButton on:click="() => (opened.value = true)">Abrir</UIButton>
  <UIModal title="Editar proyecto" model="opened" size="md">
    <p>Contenido del diálogo.</p>
    <snippet name="footer">
      <UIButton on:click="() => (opened.value = false)">Listo</UIButton>
    </snippet>
  </UIModal>
</template>`,
	modalLazy: `<!-- app/components/ProjectForm.meeko carga sus datos:
     const project = await useApi('/api/projects/[id]', { params: { id: props.id } }) -->
<UIModal title="Editar proyecto" model="opened" lazy on:ready="focusFirstField">
  <ProjectForm bind:id="projectId" />
  <snippet name="loading"><UISkeleton bind:lines="4" /></snippet>
  <snippet name="footer" params="ready">
    <UIButton bind:disabled="!ready" on:click="save">Guardar</UIButton>
  </snippet>
</UIModal>`,
	modalOpen: `const modal = useModal()

// Invoca esta función desde una acción del usuario.
async function confirm() {
  const accepted = await modal.open<boolean>('ModalConfirm', {
    message: '¿Quieres confirmar esta acción?',
  })
  // boolean | undefined: descartar devuelve undefined.
  return accepted
}`,
	modalInstance: `<!-- app/components/Modal/Confirm.meeko -->
<script lang="ts">
  const props = defineProps<{ message: string }>()

  const modal = useModalInstance<boolean>()
</script>

<template>
  <UIModal title="Confirmar" bind:description="props.message">
    <snippet name="footer">
      <UIButton variant="outline" color="neutral" on:click="() => modal.dismiss()">Cancelar</UIButton>
      <UIButton on:click="() => modal.close(true)">Confirmar</UIButton>
    </snippet>
  </UIModal>
</template>`,
	modalConfirm: `const modal = useModal()

async function remove() {
  const confirmed = await modal.confirm({
    title: '¿Eliminar el proyecto?',
    description: 'Se borran sus archivos y no se puede deshacer.',
    confirmLabel: 'Eliminar',
    color: 'danger',
  })
  if (confirmed) await deleteProject()
}`,
}

export const modalEnglishExamples = {
	modal: `<script lang="ts">
  const opened = signal(false)
</script>

<template>
  <UIButton on:click="() => (opened.value = true)">Open</UIButton>
  <UIModal title="Edit project" model="opened" size="md">
    <p>Content of the dialog.</p>
    <snippet name="footer">
      <UIButton on:click="() => (opened.value = false)">Done</UIButton>
    </snippet>
  </UIModal>
</template>`,
	modalLazy: `<!-- app/components/ProjectForm.meeko loads its data:
     const project = await useApi('/api/projects/[id]', { params: { id: props.id } }) -->
<UIModal title="Edit project" model="opened" lazy on:ready="focusFirstField">
  <ProjectForm bind:id="projectId" />
  <snippet name="loading"><UISkeleton bind:lines="4" /></snippet>
  <snippet name="footer" params="ready">
    <UIButton bind:disabled="!ready" on:click="save">Save</UIButton>
  </snippet>
</UIModal>`,
	modalOpen: `const modal = useModal()

// Call this function from a user action.
async function confirm() {
  const accepted = await modal.open<boolean>('ModalConfirm', {
    message: 'Do you want to confirm this action?',
  })
  // boolean | undefined: dismissing returns undefined.
  return accepted
}`,
	modalInstance: `<!-- app/components/Modal/Confirm.meeko -->
<script lang="ts">
  const props = defineProps<{ message: string }>()

  const modal = useModalInstance<boolean>()
</script>

<template>
  <UIModal title="Confirm" bind:description="props.message">
    <snippet name="footer">
      <UIButton variant="outline" color="neutral" on:click="() => modal.dismiss()">Cancel</UIButton>
      <UIButton on:click="() => modal.close(true)">Confirm</UIButton>
    </snippet>
  </UIModal>
</template>`,
	modalConfirm: `const modal = useModal()

async function remove() {
  const confirmed = await modal.confirm({
    title: 'Delete the project?',
    description: 'Its files are deleted and it cannot be undone.',
    confirmLabel: 'Delete',
    color: 'danger',
  })
  if (confirmed) await deleteProject()
}`,
}
