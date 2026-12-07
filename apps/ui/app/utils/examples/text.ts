/** Ejemplos copiables de la página de text, en español. */
export const textExamples = {
	text: `<UIText as="h3" size="heading-sm" weight="semibold">Pedidos de hoy</UIText>
<UIText as="p" color="muted">Se actualizan cada minuto con los de todas las sucursales.</UIText>`,
	sizes: `<!-- Un paso de la escala, con su interlineado y su interletrado -->
<UIText as="p" size="xs">xs · metadatos</UIText>
<UIText as="p" size="md">md · texto de interfaz</UIText>
<UIText as="p" size="lg">lg · lectura</UIText>

<!-- Un papel, que lee sus tokens --ui-text-<papel>-* -->
<UIText as="p" size="lead">Una entrada bajo un título.</UIText>
<UIText as="h2" size="heading-md" weight="semibold">Un título de sección</UIText>`,
	tokens: `/* La escala de la marca, en la hoja de la aplicación */
:root,
[data-theme] {
  --ui-font-display: 'Onest', var(--ui-font-sans);
  --ui-text-body-size: clamp(1rem, 0.975rem + 0.1vw, 1.125rem);
  --ui-text-heading-md-size: clamp(1.5rem, 1.25rem + 0.8vw, 2.25rem);
  --ui-text-heading-md-tracking: -0.025em;
}`,
	color: `<UIText color="default">default</UIText>
<UIText color="muted">muted</UIText>
<UIText color="auto">auto</UIText>
<UIText color="success">success</UIText>
<UIText color="warning">warning</UIText>
<UIText color="danger">danger</UIText>`,
	semantics: `<!-- La etiqueta da la semántica; size, el aspecto -->
<UIText as="h3" size="heading-sm">Un h3 con el tamaño de heading-sm</UIText>
<UIText as="label" for="email" size="sm" weight="medium">Correo</UIText>
<UIText as="time" datetime="2026-12-06" color="muted">6 de diciembre</UIText>`,
	lines: `<UIText as="h3" size="heading-sm" wrap="balance">Un título largo que reparte sus líneas</UIText>
<UIText as="p" class="max-w-48" truncate>Un nombre de archivo muy largo que no cabe.pdf</UIText>`,
}

/** The copyable examples of the text page, in English. */
export const textEnglishExamples = {
	text: `<UIText as="h3" size="heading-sm" weight="semibold">Today's orders</UIText>
<UIText as="p" color="muted">They refresh every minute with those of every branch.</UIText>`,
	sizes: `<!-- A step of the scale, with its line height and tracking -->
<UIText as="p" size="xs">xs · metadata</UIText>
<UIText as="p" size="md">md · interface text</UIText>
<UIText as="p" size="lg">lg · reading</UIText>

<!-- A role, which reads its --ui-text-<role>-* tokens -->
<UIText as="p" size="lead">An introduction under a title.</UIText>
<UIText as="h2" size="heading-md" weight="semibold">A section title</UIText>`,
	tokens: `/* The scale of the brand, in the stylesheet of the application */
:root,
[data-theme] {
  --ui-font-display: 'Onest', var(--ui-font-sans);
  --ui-text-body-size: clamp(1rem, 0.975rem + 0.1vw, 1.125rem);
  --ui-text-heading-md-size: clamp(1.5rem, 1.25rem + 0.8vw, 2.25rem);
  --ui-text-heading-md-tracking: -0.025em;
}`,
	color: `<UIText color="default">default</UIText>
<UIText color="muted">muted</UIText>
<UIText color="auto">auto</UIText>
<UIText color="success">success</UIText>
<UIText color="warning">warning</UIText>
<UIText color="danger">danger</UIText>`,
	semantics: `<!-- The tag gives the semantics; size, the look -->
<UIText as="h3" size="heading-sm">An h3 with the size of heading-sm</UIText>
<UIText as="label" for="email" size="sm" weight="medium">Email</UIText>
<UIText as="time" datetime="2026-12-06" color="muted">December 6</UIText>`,
	lines: `<UIText as="h3" size="heading-sm" wrap="balance">A long title that shares out its lines</UIText>
<UIText as="p" class="max-w-48" truncate>A very long file name that does not fit.pdf</UIText>`,
}
