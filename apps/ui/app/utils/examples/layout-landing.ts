export const layoutLandingExamples = {
	usage: `<!-- app/layouts/landing.meeko -->
<UILayoutLanding>
  <MeekoOutlet />
  <snippet name="footer"><UIFooter bind:items="[{ label: 'Términos', to: '/terminos' }]" /></snippet>
</UILayoutLanding>`,
	action: `<!-- La acción de la página, siempre a mano -->
<UILayoutLanding>
  <UIPage>…</UIPage>
  <snippet name="action">
    <strong>29 €</strong>
    <UILink href="#checkout" variant="solid">Comprar</UILink>
  </snippet>
</UILayoutLanding>`,
	sections: `<UILayoutLanding>
  <UIPage>
    <UISection>…</UISection>
    <UISection variant="muted" width="lg">…</UISection>
  </UIPage>
</UILayoutLanding>`,
}

export const layoutLandingEnglishExamples = {
	usage: `<!-- app/layouts/landing.meeko -->
<UILayoutLanding>
  <MeekoOutlet />
  <snippet name="footer"><UIFooter bind:items="[{ label: 'Terms', to: '/terms' }]" /></snippet>
</UILayoutLanding>`,
	action: `<!-- The action of the page, always at hand -->
<UILayoutLanding>
  <UIPage>…</UIPage>
  <snippet name="action">
    <strong>€29</strong>
    <UILink href="#checkout" variant="solid">Buy now</UILink>
  </snippet>
</UILayoutLanding>`,
	sections: `<UILayoutLanding>
  <UIPage>
    <UISection>…</UISection>
    <UISection variant="muted" width="lg">…</UISection>
  </UIPage>
</UILayoutLanding>`,
}
