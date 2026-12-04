/** Ejemplos copiables de `UILocaleSwitcher`. */
export const localeSwitcherExamples = {
	basic: `<UILocaleSwitcher label="Idioma" bind:items="[
  { code: 'es', label: 'Español', href: '/guide', current: true },
  { code: 'en', label: 'English', href: '/en/guide' },
]" />`,
	to: `<!-- Con to, el destino pasa por @meekojs/i18n y hreflang elige el idioma del enlace -->
<UILocaleSwitcher bind:items="[
  { code: 'es', label: 'Español', to: '/guide', hreflang: 'es', current: true },
  { code: 'en', label: 'English', to: '/guide', hreflang: 'en' },
]" />`,
}

/** Ejemplos copiables de `UILocaleSwitcher`, en inglés. */
export const localeSwitcherEnglishExamples = {
	basic: `<UILocaleSwitcher label="Language" bind:items="[
  { code: 'es', label: 'Español', href: '/guide' },
  { code: 'en', label: 'English', href: '/en/guide', current: true },
]" />`,
	to: `<!-- With to, the target goes through @meekojs/i18n and hreflang picks the language of the link -->
<UILocaleSwitcher bind:items="[
  { code: 'es', label: 'Español', to: '/guide', hreflang: 'es' },
  { code: 'en', label: 'English', to: '/guide', hreflang: 'en', current: true },
]" />`,
}
