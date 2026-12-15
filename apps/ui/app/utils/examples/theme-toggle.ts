/** Ejemplos copiables de la página de theme-toggle, en español. */
export const themeToggleExamples = {
	themeToggle: `// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  theme: { default: 'dark' },
})

<!-- app/app.meeko -->
<UIThemeToggle />`,
	themeToggleSelect: `<UIThemeToggle mode="select" />`,
	themeToggleLook: `<UIThemeToggle icons variant="ghost" />
<UIThemeToggle icons variant="soft" color="primary" radius="full" />
<UIThemeToggle mode="select" icons size="sm" />
<UIThemeToggle mode="select" icons variant="soft" radius="full" />
<UIThemeToggle mode="select" variant="solid" color="primary" />`,
	themeToggleCustom: `<UIThemeToggle
  bind:themes="['light', 'dark']"
  bind:labels="{ light: 'Light', dark: 'Dark' }"
  bind:messages="{
    group: 'Theme',
    unknown: 'Change theme',
    cycle: (current, next) => 'Theme: ' + current + '. Switch to ' + next,
  }">
  <snippet name="light"><svg aria-hidden="true">…</svg></snippet>
  <snippet name="dark"><svg aria-hidden="true">…</svg></snippet>
</UIThemeToggle>`,
	shows: `<UIThemeToggle icons shows="next" />`,
}

/** The copyable examples of the theme-toggle page, in English. */
export const themeToggleEnglishExamples = {
	themeToggle: `// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/ui'],
  theme: { default: 'dark' },
})

<!-- app/app.meeko -->
<UIThemeToggle />`,
	themeToggleSelect: `<UIThemeToggle mode="select" />`,
	themeToggleLook: `<UIThemeToggle icons variant="ghost" />
<UIThemeToggle icons variant="soft" color="primary" radius="full" />
<UIThemeToggle mode="select" icons size="sm" />
<UIThemeToggle mode="select" icons variant="soft" radius="full" />
<UIThemeToggle mode="select" variant="solid" color="primary" />`,
	themeToggleCustom: `<UIThemeToggle
  bind:themes="['light', 'dark']"
  bind:labels="{ light: 'Light', dark: 'Dark' }"
  bind:messages="{
    group: 'Theme',
    unknown: 'Change theme',
    cycle: (current, next) => 'Theme: ' + current + '. Switch to ' + next,
  }">
  <snippet name="light"><svg aria-hidden="true">…</svg></snippet>
  <snippet name="dark"><svg aria-hidden="true">…</svg></snippet>
</UIThemeToggle>`,
	shows: `<UIThemeToggle icons shows="next" />`,
}
