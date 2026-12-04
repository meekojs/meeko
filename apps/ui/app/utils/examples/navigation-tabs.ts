/** Ejemplos copiables de `UINavigationTabs`. */
export const navigationTabsExamples = {
	basic: `<UINavigationTabs label="Secciones" current="/metrics"
  bind:items="[{ label: 'Métricas', href: '/metrics' }, { label: 'Moderación', href: '/moderation' }]" />`,
	routes: `<UINavigationTabs label="Secciones" bind:items="[
  { label: 'Hoy', to: '/metrics' },
  { label: 'Mes', to: '/metrics/month' },
]" />`,
	badges: `<UINavigationTabs label="Traducciones" current="/translations" bind:items="[
  { label: 'Pendientes', href: '/translations', badge: '4', badgeColor: 'warning', badgeDot: true },
  { label: 'Traducidas', href: '/translations?status=translated', badge: '12', badgeColor: 'success' },
]" />`,
	segmented: `<UINavigationTabs layout="segmented" label="Rango" bind:items="[
  { label: '7 días', href: '?days=7', current: true },
  { label: '30 días', href: '?days=30' },
]" />`,
	select: `<UINavigationTabs label="Secciones" bind:items="items" on:select="(event, item) => track(item)" />`,
}

/** Ejemplos copiables de `UINavigationTabs`, en inglés. */
export const navigationTabsEnglishExamples = {
	basic: `<UINavigationTabs label="Sections" current="/metrics"
  bind:items="[{ label: 'Metrics', href: '/metrics' }, { label: 'Moderation', href: '/moderation' }]" />`,
	routes: `<UINavigationTabs label="Sections" bind:items="[
  { label: 'Today', to: '/metrics' },
  { label: 'Month', to: '/metrics/month' },
]" />`,
	badges: `<UINavigationTabs label="Translations" current="/translations" bind:items="[
  { label: 'Pending', href: '/translations', badge: '4', badgeColor: 'warning', badgeDot: true },
  { label: 'Translated', href: '/translations?status=translated', badge: '12', badgeColor: 'success' },
]" />`,
	segmented: `<UINavigationTabs layout="segmented" label="Range" bind:items="[
  { label: '7 days', href: '?days=7', current: true },
  { label: '30 days', href: '?days=30' },
]" />`,
	select: `<UINavigationTabs label="Sections" bind:items="items" on:select="(event, item) => track(item)" />`,
}
