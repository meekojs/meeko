/** Ejemplos copiables de la página de alert, en español. */
export const alertExamples = {
	alert: `<UIAlert color="success" title="Cambios guardados" description="Ya están publicados." />
<UIAlert color="danger" title="No se pudo publicar" dismiss on:dismiss="clear">
  <p>La base de datos no responde.</p>
  <snippet name="actions"><UIButton size="sm" on:click="retry">Reintentar</UIButton></snippet>
</UIAlert>`,
}

/** The copyable examples of the alert page, in English. */
export const alertEnglishExamples = {
	alert: `<UIAlert color="success" title="Changes saved" description="They are already published." />
<UIAlert color="danger" title="Could not publish" dismiss on:dismiss="clear">
  <p>The database does not respond.</p>
  <snippet name="actions"><UIButton size="sm" on:click="retry">Retry</UIButton></snippet>
</UIAlert>`,
}
