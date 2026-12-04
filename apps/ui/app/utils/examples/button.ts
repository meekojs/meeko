/** Ejemplos copiables de la página de button, en español. */
export const buttonExamples = {
	button: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UIButton on:click="() => count.value++">Guardar cambios</UIButton>
<UIButton variant="outline" color="neutral">Cancelar</UIButton>
<UIButton size="sm" disabled>No disponible</UIButton>
<p role="status">Cambios: {count.value}</p>
</template>`,
	buttonAppearance: `<UIButton variant="solid" color="primary" size="lg" radius="full" elevation="sm">Guardar</UIButton>
<UIButton variant="soft" color="success" size="sm">Publicar</UIButton>
<UIButton variant="outline" color="info">outline</UIButton>
<UIButton variant="ghost" color="primary">ghost</UIButton>
<UIButton variant="link" color="primary">link</UIButton>`,
	buttonKinds: `<!-- Una ruta de la aplicación: navega sin recargar, con params y search tipados -->
<UIButton to="/components/link">Ver enlaces</UIButton>
<UIButton to="/users/[id]" bind:params="{ id: user.id }"
  bind:search="{ tab: 'actividad' }">Perfil</UIButton>

<!-- Cualquier URL: un <a>; con target="_blank" añade rel="noopener noreferrer" -->
<UIButton href="https://github.com/meekojs/meeko" target="_blank"
  variant="outline"
  color="neutral">GitHub</UIButton>
<UIButton href="/informe.pdf" download="informe.pdf">Descargar</UIButton>

<!-- Sin to ni href: un <button type="button"> -->
<UIButton type="submit" bind:disabled="saving.value">Guardar</UIButton>

<!-- id, title, aria-* y data-* llegan al elemento -->
<UIButton aria-describedby="hint" data-testid="reset" on:click="reset">Reiniciar</UIButton>`,
	buttonStates: `<UIButton color="danger">Eliminar</UIButton>
<UIButton color="danger" variant="outline">Revocar</UIButton>
<UIButton bind:loading="saving.value">Guardar</UIButton>
<UIButton iconOnly ariaLabel="Eliminar" variant="outline" color="neutral">
  <UIIcon name="lucide:trash-2" />
</UIButton>`,
}

/** The copyable examples of the button page, in English. */
export const buttonEnglishExamples = {
	button: `<script lang="ts">
  const count = signal(0)
</script>

<template>
<UIButton on:click="() => count.value++">Save changes</UIButton>
<UIButton variant="outline" color="neutral">Cancel</UIButton>
<UIButton size="sm" disabled>Unavailable</UIButton>
<p role="status">Changes: {count.value}</p>
</template>`,
	buttonAppearance: `<UIButton variant="solid" color="primary" size="lg" radius="full" elevation="sm">Save</UIButton>
<UIButton variant="soft" color="success" size="sm">Publish</UIButton>
<UIButton variant="outline" color="info">outline</UIButton>
<UIButton variant="ghost" color="primary">ghost</UIButton>
<UIButton variant="link" color="primary">link</UIButton>`,
	buttonKinds: `<!-- A route of the application: navigates without reloading, with typed params and search -->
<UIButton to="/components/link">See links</UIButton>
<UIButton to="/users/[id]" bind:params="{ id: user.id }"
  bind:search="{ tab: 'activity' }">Profile</UIButton>

<!-- Any URL: an <a>; with target="_blank" it adds rel="noopener noreferrer" -->
<UIButton href="https://github.com/meekojs/meeko" target="_blank"
  variant="outline"
  color="neutral">GitHub</UIButton>
<UIButton href="/report.pdf" download="report.pdf">Download</UIButton>

<!-- Without to or href: a <button type="button"> -->
<UIButton type="submit" bind:disabled="saving.value">Save</UIButton>

<!-- id, title, aria-* and data-* reach the element -->
<UIButton aria-describedby="hint" data-testid="reset" on:click="reset">Reset</UIButton>`,
	buttonStates: `<UIButton color="danger">Delete</UIButton>
<UIButton color="danger" variant="outline">Revoke</UIButton>
<UIButton bind:loading="saving.value">Save</UIButton>
<UIButton iconOnly ariaLabel="Delete" variant="outline" color="neutral">
  <UIIcon name="lucide:trash-2" />
</UIButton>`,
}
