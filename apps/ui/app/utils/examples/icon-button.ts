/** Ejemplos copiables de la página de icon-button, en español. */
export const iconButtonExamples = {
	iconButton: `<UIIconButton label="Abrir el menú" icon="menu" />
<UIIconButton label="Cerrar" icon="close" variant="outline" />
<UIIconButton label="Confirmar" icon="check" variant="solid" color="primary" on:click="confirm" />
<UIIconButton label="Ver enlaces" icon="arrowEnd" to="/components/link" />
<UIIconButton label="Eliminar">
  <UIIcon name="lucide:trash-2" />
</UIIconButton>`,
	iconButtonStates: `<UIIconButton label="Fijar el panel" icon="check" variant="outline"
  bind:pressed="pinned.value" on:click="() => (pinned.value = !pinned.value)" />
<UIIconButton label="Borrar" icon="close" color="danger" />
<UIIconButton label="Guardando" icon="check" bind:loading="saving.value" />
<UIIconButton label="Pequeño" icon="menu" size="sm" />
<UIIconButton label="Sin tooltip" icon="menu" bind:tooltip="false" />`,
}

/** The copyable examples of the icon-button page, in English. */
export const iconButtonEnglishExamples = {
	iconButton: `<UIIconButton label="Open the menu" icon="menu" />
<UIIconButton label="Close" icon="close" variant="outline" />
<UIIconButton label="Confirm" icon="check" variant="solid" color="primary" on:click="confirm" />
<UIIconButton label="See links" icon="arrowEnd" to="/components/link" />
<UIIconButton label="Delete">
  <UIIcon name="lucide:trash-2" />
</UIIconButton>`,
	iconButtonStates: `<UIIconButton label="Pin the panel" icon="check" variant="outline"
  bind:pressed="pinned.value" on:click="() => (pinned.value = !pinned.value)" />
<UIIconButton label="Remove" icon="close" color="danger" />
<UIIconButton label="Saving" icon="check" bind:loading="saving.value" />
<UIIconButton label="Small" icon="menu" size="sm" />
<UIIconButton label="No tooltip" icon="menu" bind:tooltip="false" />`,
}
