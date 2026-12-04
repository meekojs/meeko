/** Ejemplos copiables de la página de link, en español. */
export const linkExamples = {
	link: `<UILink to="/installation">Empezar</UILink>
<UILink to="/users/[id]" bind:params="{ id: user.id }">Perfil</UILink>
<UILink href="https://github.com/meekojs/meeko"
  target="_blank" variant="outline" color="neutral">GitHub</UILink>

<UILinkCard to="/theming" title="Personalización"
  description="Conecta los tokens con tu marca." />`,
}

/** The copyable examples of the link page, in English. */
export const linkEnglishExamples = {
	link: `<UILink to="/installation">Get started</UILink>
<UILink to="/users/[id]" bind:params="{ id: user.id }">Profile</UILink>
<UILink href="https://github.com/meekojs/meeko"
  target="_blank" variant="outline" color="neutral">GitHub</UILink>

<UILinkCard to="/theming" title="Customization"
  description="Connect the tokens to your brand." />`,
}
