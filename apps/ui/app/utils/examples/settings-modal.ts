/** Ejemplos copiables de /components/settings-modal. */
export const settingsModalExamples = {
	usage: `<script lang="ts">
  const open = signal(false)
  const section = signal<string>()
  const groups = [
    { title: 'Tu cuenta', sections: [{ value: 'profile', label: 'Perfil', icon: 'person' }, { value: 'security', label: 'Seguridad' }] },
    { title: 'Espacio de trabajo', sections: [{ value: 'billing', label: 'Facturación', description: 'Tu plan y tus facturas.' }] },
  ]
</script>

<template>
  <UIButton on:click="() => (open.value = true)">Configuración</UIButton>
  <UISettingsModal title="Configuración" model="open" model:section="section" bind:groups="groups">
    <snippet name="section-profile"><ProfileSettings /></snippet>
    <snippet name="section-security"><SecuritySettings /></snippet>
    <snippet name="section-billing"><BillingSettings /></snippet>
  </UISettingsModal>
</template>`,
	section: `function openBilling() {
  section.value = 'billing'
  open.value = true
}`,
	modal: `<!-- app/components/Modal/Settings.meeko -->
<script lang="ts">
  const props = defineProps<{ section?: string }>()
  const section = signal(props.section)
</script>

<template>
  <UISettingsModal title="Configuración" model:section="section" bind:groups="settingsGroups">
    <snippet name="section-billing"><BillingSettings /></snippet>
  </UISettingsModal>
</template>`,
	url: `const modal = useModal()

// /dashboard?settings=billing
modal.openFromUrl('settings', (section) => ['ModalSettings', { section }])`,
	icons: `<UISettingsModal title="Configuración" model="open" bind:groups="groups">
  <snippet name="icon" params="section"><UIIcon bind:name="sectionIcons[section.value]" /></snippet>
</UISettingsModal>`,
}

/** The same examples, in English. */
export const settingsModalEnglishExamples = {
	usage: `<script lang="ts">
  const open = signal(false)
  const section = signal<string>()
  const groups = [
    { title: 'Your account', sections: [{ value: 'profile', label: 'Profile', icon: 'person' }, { value: 'security', label: 'Security' }] },
    { title: 'Workspace', sections: [{ value: 'billing', label: 'Billing', description: 'Your plan and your invoices.' }] },
  ]
</script>

<template>
  <UIButton on:click="() => (open.value = true)">Settings</UIButton>
  <UISettingsModal title="Settings" model="open" model:section="section" bind:groups="groups">
    <snippet name="section-profile"><ProfileSettings /></snippet>
    <snippet name="section-security"><SecuritySettings /></snippet>
    <snippet name="section-billing"><BillingSettings /></snippet>
  </UISettingsModal>
</template>`,
	section: `function openBilling() {
  section.value = 'billing'
  open.value = true
}`,
	modal: `<!-- app/components/Modal/Settings.meeko -->
<script lang="ts">
  const props = defineProps<{ section?: string }>()
  const section = signal(props.section)
</script>

<template>
  <UISettingsModal title="Settings" model:section="section" bind:groups="settingsGroups">
    <snippet name="section-billing"><BillingSettings /></snippet>
  </UISettingsModal>
</template>`,
	url: `const modal = useModal()

// /dashboard?settings=billing
modal.openFromUrl('settings', (section) => ['ModalSettings', { section }])`,
	icons: `<UISettingsModal title="Settings" model="open" bind:groups="groups">
  <snippet name="icon" params="section"><UIIcon bind:name="sectionIcons[section.value]" /></snippet>
</UISettingsModal>`,
}
