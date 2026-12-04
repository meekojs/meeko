/** Ejemplos copiables de la página de hover-card, en español. */
export const hoverCardExamples = {
	hoverCard: `<UIHoverCard placement="bottom-start">
  <snippet name="anchor" params="trigger">
    <UILink variant="link" to="/people/meeko" bind:id="trigger.id">@meeko</UILink>
  </snippet>
  <span class="flex gap-3">
    <UIAvatar name="Meeko UI" />
    <span class="grid gap-2">
      <span><strong>Meeko UI</strong> · @meeko</span>
      <span>Componentes sin dependencias, accesibles y con el diseño de Meeko.</span>
      <UILink variant="link" size="sm" to="/people/meeko">Ver perfil</UILink>
    </span>
  </span>
</UIHoverCard>`,
	timing: `<!-- Retrasos propios: se abre a los 150 ms y se cierra a los 100 -->
<UIHoverCard placement="top" bind:openDelay="150" bind:closeDelay="100">
  <snippet name="trigger">Con pocos retrasos</snippet>
  Contenido de la tarjeta
</UIHoverCard>`,
	snippets: `<UIHoverCard label="Vista previa de la página" bind:offset="12">
  <!-- Tu propio disparador: un enlace, un botón, un avatar... Debe poder recibir el foco -->
  <snippet name="anchor" params="trigger">
    <a href="/docs/signals" bind="trigger">Señales</a>
  </snippet>
  <!-- El contenido de la tarjeta: puede llevar enlaces y botones -->
  <strong>Señales</strong>
  <span>Estado reactivo sin ceremonia.</span>
  <a href="/docs/signals">Leer la guía</a>
</UIHoverCard>`,
}

/** The copyable examples of the hover-card page, in English. */
export const hoverCardEnglishExamples = {
	hoverCard: `<UIHoverCard placement="bottom-start">
  <snippet name="anchor" params="trigger">
    <UILink variant="link" to="/people/meeko" bind:id="trigger.id">@meeko</UILink>
  </snippet>
  <span class="flex gap-3">
    <UIAvatar name="Meeko UI" />
    <span class="grid gap-2">
      <span><strong>Meeko UI</strong> · @meeko</span>
      <span>Dependency-free, accessible components with the Meeko design.</span>
      <UILink variant="link" size="sm" to="/people/meeko">View profile</UILink>
    </span>
  </span>
</UIHoverCard>`,
	timing: `<!-- Delays of its own: it opens at 150 ms and closes at 100 -->
<UIHoverCard placement="top" bind:openDelay="150" bind:closeDelay="100">
  <snippet name="trigger">With short delays</snippet>
  Content of the card
</UIHoverCard>`,
	snippets: `<UIHoverCard label="Page preview" bind:offset="12">
  <!-- Your own trigger: a link, a button, an avatar... It must be able to take the focus -->
  <snippet name="anchor" params="trigger">
    <a href="/docs/signals" bind="trigger">Signals</a>
  </snippet>
  <!-- The content of the card: it can hold links and buttons -->
  <strong>Signals</strong>
  <span>Reactive state without ceremony.</span>
  <a href="/docs/signals">Read the guide</a>
</UIHoverCard>`,
}
