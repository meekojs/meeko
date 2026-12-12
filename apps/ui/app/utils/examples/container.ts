export const containerExamples = {
	container: `<UIContainer as="section" width="4k" gutter="md" ariaLabel="Proyectos">
  <h2>Proyectos del equipo</h2>
  <p>Contenido centrado, con espacio lateral adaptable.</p>
</UIContainer>`,
	containerNested: `<UIContainer width="4k">
  <header>Cabecera del espacio de trabajo</header>
  <UIContainer width="lg" gutter="none">
    <h1>Contenido de lectura</h1>
    <p>Un ancho menor dentro de una superficie amplia.</p>
  </UIContainer>
</UIContainer>`,
	containerAnchor: `<a href="#precios">Precios</a>
…
<UIContainer as="section" id="precios" aria-labelledby="precios-title">
  <h2 id="precios-title">Precios</h2>
</UIContainer>`,
	containerCss: `.workspace {
  --ui-container-max-width: 110rem;
  --ui-container-gutter: clamp(1rem, 3vw, 5rem);
}`,
}

export const containerEnglishExamples = {
	container: `<UIContainer as="section" width="4k" gutter="md" ariaLabel="Projects">
  <h2>Team projects</h2>
  <p>Centered content, with responsive side spacing.</p>
</UIContainer>`,
	containerNested: `<UIContainer width="4k">
  <header>Workspace header</header>
  <UIContainer width="lg" gutter="none">
    <h1>Reading content</h1>
    <p>A narrower width inside a wide surface.</p>
  </UIContainer>
</UIContainer>`,
	containerAnchor: `<a href="#pricing">Pricing</a>
…
<UIContainer as="section" id="pricing" aria-labelledby="pricing-title">
  <h2 id="pricing-title">Pricing</h2>
</UIContainer>`,
	containerCss: `.workspace {
  --ui-container-max-width: 110rem;
  --ui-container-gutter: clamp(1rem, 3vw, 5rem);
}`,
}
