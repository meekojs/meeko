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
}
