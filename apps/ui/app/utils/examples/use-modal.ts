/** Code of the page of `useModal`: what does not come from a <DocsExample>. */
export const useModalCode = {
	page: `const { open } = useModal()

const create = async () => {
	const saved = await open<Contact>('ContactModal', { taken })
	if (saved) contacts.value = [...contacts.value, saved]
}`,
	modal: `<script lang="ts">
	const { taken = [] } = defineProps<{ taken?: readonly string[] }>()

	const modal = useModalInstance<Contact>()

	const form = useForm({
		// …
		onSuccess: (saved: Contact) => modal.close(saved),
	})
<${'/script'}>

<template>
	<UIModal title="Nuevo contacto" bind:form="form">
		<UIInput label="Nombre" bind:field="form.field('name')" />
		<snippet name="footer">
			<UIButton type="submit" variant="inverted">Añadir</UIButton>
			<UIButton on:click="modal.dismiss">Cancelar</UIButton>
		</snippet>
	</UIModal>
</template>`,
}
