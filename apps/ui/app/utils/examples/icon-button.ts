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
	iconButtonBadge: `<UIIconButton label="Avisos" icon="info" bind:badge="unread.value" />
<UIIconButton label="Carrito" icon="menu" variant="outline" bind:badge="items.value" />
<UIIconButton label="Avisos" icon="info" bind:badge="150" />
<UIIconButton label="Mensajes" icon="info" bind:badge="true" badgeLabel="hay novedades" />
<UIIconButton label="Favoritos" icon="check" badgeColor="primary" bind:badge="3" badgeLabel="3 nuevos" />`,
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
	iconButtonBadge: `<UIIconButton label="Alerts" icon="info" bind:badge="unread.value" />
<UIIconButton label="Cart" icon="menu" variant="outline" bind:badge="items.value" />
<UIIconButton label="Alerts" icon="info" bind:badge="150" />
<UIIconButton label="Messages" icon="info" bind:badge="true" badgeLabel="there is news" />
<UIIconButton label="Favorites" icon="check" badgeColor="primary" bind:badge="3" badgeLabel="3 new" />`,
}
