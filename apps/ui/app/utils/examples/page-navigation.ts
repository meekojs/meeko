/** Ejemplos copiables de `UIPageNavigation` y de la barra de progreso de navegación. */
export const pageNavigationExamples = {
	basic: `<UIPageNavigation bind:previous="{ label: 'Modal', to: '/modals' }" bind:next="{ label: 'Popover', to: '/popover' }" />`,
	labels: `<UIPageNavigation label="Capítulos" previousLabel="Capítulo anterior" nextLabel="Capítulo siguiente"
  bind:previous="{ label: 'Inicio', to: '/' }" />`,
	progress: `/* Más gruesa, de otro color y más paciente */
:root {
  --ui-navigation-progress-height: 0.1875rem;
  --ui-navigation-progress-color: var(--ui-color-info);
  --ui-navigation-progress-error-color: var(--ui-color-warning);
  --ui-navigation-progress-delay: 250ms;
}

/* Sin barra */
:root {
  --ui-navigation-progress-height: 0;
}`,
}

/** Ejemplos copiables de `UIPageNavigation` y de la barra de progreso de navegación, en inglés. */
export const pageNavigationEnglishExamples = {
	basic: `<UIPageNavigation bind:previous="{ label: 'Modal', to: '/modals' }" bind:next="{ label: 'Popover', to: '/popover' }" />`,
	labels: `<UIPageNavigation label="Chapters" previousLabel="Previous chapter" nextLabel="Next chapter"
  bind:previous="{ label: 'Start', to: '/' }" />`,
	progress: `/* Thicker, another color and more patient */
:root {
  --ui-navigation-progress-height: 0.1875rem;
  --ui-navigation-progress-color: var(--ui-color-info);
  --ui-navigation-progress-error-color: var(--ui-color-warning);
  --ui-navigation-progress-delay: 250ms;
}

/* No bar */
:root {
  --ui-navigation-progress-height: 0;
}`,
}
