/** Ejemplos copiables de `UILocaleSuggestion`. */
export const localeSuggestionExamples = {
	basic: `<UILocaleSuggestion if:when="suggestion.value" bind:items="items" bind:suggested="suggestion.value"
  message="This page is also in English." goLabel="Read this page in English" stayLabel="Seguir en español"
  on:stay="stay" />`,
	app: `<script lang="ts">
  const suggestion = signal<string | undefined>(undefined)

  // La aplicación decide cuándo mostrarla (tras montar, para no desajustar la hidratación) y qué guarda.
  function stay() {
    localStorage.setItem('locale-dismissed', '1')
    suggestion.value = undefined
  }
</script>`,
	surface: `<UILocaleSuggestion surface="#7c3aed" bind:items="items" suggested="en" on:stay="stay" />`,
}

/** Ejemplos copiables de `UILocaleSuggestion`, en inglés. */
export const localeSuggestionEnglishExamples = {
	basic: `<UILocaleSuggestion if:when="suggestion.value" bind:items="items" bind:suggested="suggestion.value"
  message="Esta página también está en español." goLabel="Leer esta página en español" stayLabel="Stay in English"
  on:stay="stay" />`,
	app: `<script lang="ts">
  const suggestion = signal<string | undefined>(undefined)

  // The application decides when to show it (after mounting, so hydration does not mismatch) and what it stores.
  function stay() {
    localStorage.setItem('locale-dismissed', '1')
    suggestion.value = undefined
  }
</script>`,
	surface: `<UILocaleSuggestion surface="#7c3aed" bind:items="items" suggested="es" on:stay="stay" />`,
}
