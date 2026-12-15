/** Ejemplos copiables de `UITabs`. */
export const tabsExamples = {
	basic: `<UITabs model="tab" label="Ajustes"
  bind:items="[{ value: 'account', label: 'Cuenta' }, { value: 'team', label: 'Equipo' }]">
  <snippet name="panel-account">Tu cuenta</snippet>
  <snippet name="panel-team">Tu equipo</snippet>
</UITabs>`,
	script: `<script lang="ts">
  // El modelo es el value elegido; sin él, la primera pestaña habilitada.
  const tab = signal<'account' | 'team'>('account')
</script>`,
	disabled: `<UITabs model="tab" label="Ajustes" bind:items="[
  { value: 'account', label: 'Cuenta' },
  { value: 'billing', label: 'Facturación', disabled: true },
  { value: 'team', label: 'Equipo' },
]">
  <snippet name="panel-account">Tu cuenta</snippet>
  <snippet name="panel-team">Tu equipo</snippet>
</UITabs>`,
	snippets: `<UITabs model="tab" labelledBy="settings-title" bind:items="items" on:change="remember">
  <snippet name="tab" params="item">{item.label}</snippet>
  <snippet name="panel" params="item">Contenido de {item.label}</snippet>
  <snippet name="panel-team">Las personas de tu equipo.</snippet>
</UITabs>`,
	loading: `<!-- app/components/TeamMembers.meeko carga sus datos con await useApi(...) -->
<UITabs model="tab" label="Ajustes" lazy bind:loadingDelay="150" bind:items="items">
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>No se pudo cargar: {error.message}</p>
    <UIButton on:click="retry">Reintentar</UIButton>
  </snippet>
  <snippet name="panel-team"><TeamMembers /></snippet>
</UITabs>`,
	shown: `<script lang="ts">
  const step = signal('account')
  // El panel ya es visible: el campo puede recibir el foco.
  function focusField(value: string) {
    document.getElementById('field-' + value)?.focus()
  }
</script>

<template>
  <UITabs model="step" label="Pasos" bind:items="steps" on:shown="focusField">
    <snippet name="panel-account"><input id="field-account" /></snippet>
    <snippet name="panel-team"><input id="field-team" /></snippet>
  </UITabs>
  <!-- Aunque el modelo cambie desde código, por ejemplo al validar -->
  <UIButton on:click="() => (step.value = 'team')">Ir al equipo</UIButton>
</template>`,
}

/** Ejemplos copiables de `UITabs`, en inglés. */
export const tabsEnglishExamples = {
	basic: `<UITabs model="tab" label="Settings"
  bind:items="[{ value: 'account', label: 'Account' }, { value: 'team', label: 'Team' }]">
  <snippet name="panel-account">Your account</snippet>
  <snippet name="panel-team">Your team</snippet>
</UITabs>`,
	script: `<script lang="ts">
  // The model is the chosen value; without it, the first enabled tab.
  const tab = signal<'account' | 'team'>('account')
</script>`,
	disabled: `<UITabs model="tab" label="Settings" bind:items="[
  { value: 'account', label: 'Account' },
  { value: 'billing', label: 'Billing', disabled: true },
  { value: 'team', label: 'Team' },
]">
  <snippet name="panel-account">Your account</snippet>
  <snippet name="panel-team">Your team</snippet>
</UITabs>`,
	snippets: `<UITabs model="tab" labelledBy="settings-title" bind:items="items" on:change="remember">
  <snippet name="tab" params="item">{item.label}</snippet>
  <snippet name="panel" params="item">Content of {item.label}</snippet>
  <snippet name="panel-team">The people of your team.</snippet>
</UITabs>`,
	loading: `<!-- app/components/TeamMembers.meeko loads its data with await useApi(...) -->
<UITabs model="tab" label="Settings" lazy bind:loadingDelay="150" bind:items="items">
  <snippet name="loading"><UISkeleton bind:lines="3" /></snippet>
  <snippet name="error" params="error, retry">
    <p>It could not be loaded: {error.message}</p>
    <UIButton on:click="retry">Retry</UIButton>
  </snippet>
  <snippet name="panel-team"><TeamMembers /></snippet>
</UITabs>`,
	shown: `<script lang="ts">
  const step = signal('account')
  // The panel is already visible: the field can take the focus.
  function focusField(value: string) {
    document.getElementById('field-' + value)?.focus()
  }
</script>

<template>
  <UITabs model="step" label="Steps" bind:items="steps" on:shown="focusField">
    <snippet name="panel-account"><input id="field-account" /></snippet>
    <snippet name="panel-team"><input id="field-team" /></snippet>
  </UITabs>
  <!-- Even when the model changes from code, for example on validation -->
  <UIButton on:click="() => (step.value = 'team')">Go to the team</UIButton>
</template>`,
}
