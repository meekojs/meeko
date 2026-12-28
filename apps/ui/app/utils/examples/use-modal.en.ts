import type { useModalCode as spanish } from './use-modal'

export const englishUseModalCode = {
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
	<UIModal title="New contact" bind:form="form">
		<UIInput label="Name" bind:field="form.field('name')" />
		<snippet name="footer">
			<UIButton type="submit" variant="inverted">Add</UIButton>
			<UIButton on:click="modal.dismiss">Cancel</UIButton>
		</snippet>
	</UIModal>
</template>`,
} satisfies typeof spanish
