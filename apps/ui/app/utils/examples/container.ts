export const containerExamples = {
	container: `<UIContainer as="section" size="4k" gutter="md" ariaLabel="Proyectos">
  <h2>Proyectos del equipo</h2>
  <p>Contenido centrado, con espacio lateral adaptable.</p>
</UIContainer>`,
	containerNested: `<UIContainer size="4k">
  <header>Cabecera del espacio de trabajo</header>
  <UIContainer size="lg" gutter="none">
    <h1>Contenido de lectura</h1>
    <p>Un ancho menor dentro de una superficie amplia.</p>
  </UIContainer>
</UIContainer>`,
	containerCss: `.workspace {
  --ui-container-max-width: 110rem;
  --ui-container-gutter: clamp(1rem, 3vw, 5rem);
}`,
}

export const containerEnglishExamples = {
	container: `<UIContainer as="section" size="4k" gutter="md" ariaLabel="Projects">
  <h2>Team projects</h2>
  <p>Centered content, with responsive side spacing.</p>
</UIContainer>`,
	containerNested: `<UIContainer size="4k">
  <header>Workspace header</header>
  <UIContainer size="lg" gutter="none">
    <h1>Reading content</h1>
    <p>A narrower width inside a wide surface.</p>
  </UIContainer>
</UIContainer>`,
	containerCss: `.workspace {
  --ui-container-max-width: 110rem;
  --ui-container-gutter: clamp(1rem, 3vw, 5rem);
}`,
}
