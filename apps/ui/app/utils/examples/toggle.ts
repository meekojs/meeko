/** Ejemplos copiables de la página de toggle, en español. */
export const toggleExamples = {
	toggle: `<script lang="ts">
  const bold = signal(false)
  const starred = signal(true)
</script>

<template>
  <UIToggle model:pressed="bold">Negrita</UIToggle>
  <UIToggle variant="outline" iconOnly ariaLabel="Favorito" model:pressed="starred">
    <UIIcon name="lucide:star" />
  </UIToggle>
  <p role="status">Negrita: {bold.value ? 'sí' : 'no'}</p>
</template>`,
	variants: `<UIToggle variant="ghost" model:pressed="on">ghost</UIToggle>
<UIToggle variant="outline" model:pressed="on">outline</UIToggle>
<UIToggle variant="soft" model:pressed="on">soft</UIToggle>
<UIToggle variant="solid" model:pressed="on">solid</UIToggle>

<UIToggle variant="outline" size="sm" model:pressed="bold">Pequeño</UIToggle>
<UIToggle variant="outline" color="danger" model:pressed="liked"><UIIcon name="lucide:heart" /> Me gusta</UIToggle>
<UIToggle variant="outline" size="lg" disabled>Deshabilitado</UIToggle>`,
	iconOnly: `<UIToggle iconOnly ariaLabel="Cursiva" model:pressed="italic" on:change="save">
  <UIIcon name="lucide:italic" />
</UIToggle>`,
}

/** The copyable examples of the toggle page, in English. */
export const toggleEnglishExamples = {
	toggle: `<script lang="ts">
  const bold = signal(false)
  const starred = signal(true)
</script>

<template>
  <UIToggle model:pressed="bold">Bold</UIToggle>
  <UIToggle variant="outline" iconOnly ariaLabel="Favorite" model:pressed="starred">
    <UIIcon name="lucide:star" />
  </UIToggle>
  <p role="status">Bold: {bold.value ? 'yes' : 'no'}</p>
</template>`,
	variants: `<UIToggle variant="ghost" model:pressed="on">ghost</UIToggle>
<UIToggle variant="outline" model:pressed="on">outline</UIToggle>
<UIToggle variant="soft" model:pressed="on">soft</UIToggle>
<UIToggle variant="solid" model:pressed="on">solid</UIToggle>

<UIToggle variant="outline" size="sm" model:pressed="bold">Small</UIToggle>
<UIToggle variant="outline" color="danger" model:pressed="liked"><UIIcon name="lucide:heart" /> Like</UIToggle>
<UIToggle variant="outline" size="lg" disabled>Disabled</UIToggle>`,
	iconOnly: `<UIToggle iconOnly ariaLabel="Italic" model:pressed="italic" on:change="save">
  <UIIcon name="lucide:italic" />
</UIToggle>`,
}
