export const accountSwitcherExamples = {
	usage: `<UIAccountSwitcher
  bind:current="workspace.value"
  bind:items="workspaces.value"
  createLabel="Crear espacio"
  on:choose="(account) => switchTo(account.value)"
  on:create="() => (creating.value = true)"
/>`,
	load: `<!-- La lista llega al abrir el panel; si falla, su botón vuelve a emitir «load» -->
<UIAccountSwitcher
  loadOnOpen
  bind:current="workspace.value"
  bind:items="workspaces.value"
  bind:loading="loading.value"
  bind:error="failed.value"
  on:load="loadWorkspaces"
  on:choose="(account) => switchTo(account.value)"
/>`,
}

/** The same examples, in English. */
export const accountSwitcherEnglishExamples = {
	usage: `<UIAccountSwitcher
  bind:current="workspace.value"
  bind:items="workspaces.value"
  createLabel="Create workspace"
  on:choose="(account) => switchTo(account.value)"
  on:create="() => (creating.value = true)"
/>`,
	load: `<!-- The list comes when the panel opens; if it fails, its button emits "load" again -->
<UIAccountSwitcher
  loadOnOpen
  bind:current="workspace.value"
  bind:items="workspaces.value"
  bind:loading="loading.value"
  bind:error="failed.value"
  on:load="loadWorkspaces"
  on:choose="(account) => switchTo(account.value)"
/>`,
}
