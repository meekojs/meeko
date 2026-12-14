export const appExamples = {
	app: `<!-- app/app.meeko -->
<template>
  <UIApp>
    <MeekoOutlet />
  </UIApp>
</template>`,
	modalOpen: `const modal = useModal()

// Invoca esta función desde una acción del usuario.
async function confirm() {
  const accepted = await modal.open<boolean>('ModalConfirm', {
    message: '¿Quieres confirmar esta acción?',
  })
  // boolean | undefined: descartar devuelve undefined.
  return accepted
}`,
	modalParam: `<script lang="ts">
  const props = defineProps<{ customers: { id: string; name: string }[] }>()
  const modal = useModal()
  const dirty = signal(false)
  const canClose = () => !dirty.value || modal.confirm({ title: '¿Descartar los cambios?' })

  const customer = useModalParam('customer', { beforeDismiss: canClose })
</script>

<template>
  <UIButton
    each:of="props.customers"
    each:as="item"
    each:key="item.id"
    on:click="() => customer.show(item.id)"
  >
    {item.name}
  </UIButton>

  <UIModal model="customer.open" title="Cliente" bind:beforeDismiss="canClose">
    <CustomerForm if="customer.value.value" bind:id="customer.value.value" on:saved="() => customer.close()" />
  </UIModal>
</template>`,
	toast: `<script lang="ts">
  const toast = useToast()
</script>

<template>
  <UIButton on:click="() => toast.add({ text: 'Cambios guardados', color: 'success', duration: 5000 })">
    Guardar
  </UIButton>
</template>`,
}

export const appEnglishExamples = {
	app: `<!-- app/app.meeko -->
<template>
  <UIApp>
    <MeekoOutlet />
  </UIApp>
</template>`,
	modalOpen: `const modal = useModal()

// Call this function from a user action.
async function confirm() {
  const accepted = await modal.open<boolean>('ModalConfirm', {
    message: 'Do you want to confirm this action?',
  })
  // boolean | undefined: dismissing returns undefined.
  return accepted
}`,
	modalParam: `<script lang="ts">
  const props = defineProps<{ customers: { id: string; name: string }[] }>()
  const modal = useModal()
  const dirty = signal(false)
  const canClose = () => !dirty.value || modal.confirm({ title: 'Discard the changes?' })

  const customer = useModalParam('customer', { beforeDismiss: canClose })
</script>

<template>
  <UIButton
    each:of="props.customers"
    each:as="item"
    each:key="item.id"
    on:click="() => customer.show(item.id)"
  >
    {item.name}
  </UIButton>

  <UIModal model="customer.open" title="Customer" bind:beforeDismiss="canClose">
    <CustomerForm if="customer.value.value" bind:id="customer.value.value" on:saved="() => customer.close()" />
  </UIModal>
</template>`,
	toast: `<script lang="ts">
  const toast = useToast()
</script>

<template>
  <UIButton on:click="() => toast.add({ text: 'Changes saved', color: 'success', duration: 5000 })">
    Save
  </UIButton>
</template>`,
}
