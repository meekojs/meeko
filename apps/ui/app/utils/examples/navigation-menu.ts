/** Ejemplos copiables de la página de navigation-menu, en español. */
export const navigationMenuExamples = {
	navigationMenu: `<script lang="ts">
  import type { UINavigationMenuItem } from '@meekojs/ui/runtime'

  const items: UINavigationMenuItem[] = [
    { label: 'Inicio', to: '/' },
    {
      label: 'Componentes',
      columns: 2,
      items: [
        { label: 'Button', description: 'Acciones con variantes, tamaños y carga.', to: '/components/button' },
        { label: 'Menu', description: 'Menú de acciones con teclado completo.', to: '/components/menu' },
      ],
    },
    { label: 'GitHub', href: 'https://github.com/meekojs/meeko', target: '_blank' },
  ]
</script>

<template>
  <UINavigationMenu label="Navegación principal" bind:items="items" />
</template>`,
	navigationMenuHover: `<UINavigationMenu openOnHover bind:openDelay="100" bind:closeDelay="250" label="Navegación" bind:items="items" />`,
	navigationMenuHeader: `<script lang="ts">
  // El menú del móvil es una lista plana de los mismos enlaces.
  const flat = items.flatMap((item) => ('items' in item && item.items ? item.items : [item]))
</script>

<template>
  <UIHeader bind:brand="{ name: 'Meeko', to: '/' }" bind:items="flat">
    <snippet name="nav">
      <UINavigationMenu class="max-tablet:hidden" label="Navegación principal" bind:items="items" />
    </snippet>
  </UIHeader>
</template>`,
	navigationMenuSnippet: `<UINavigationMenu label="Navegación principal" bind:items="items">
  <snippet name="panel" params="item">
    <UICard variant="soft">
      <h3>{item.label}</h3>
      <p>Contenido propio del panel.</p>
    </UICard>
  </snippet>
</UINavigationMenu>`,
}

/** The copyable examples of the navigation-menu page, in English. */
export const navigationMenuEnglishExamples = {
	navigationMenu: `<script lang="ts">
  import type { UINavigationMenuItem } from '@meekojs/ui/runtime'

  const items: UINavigationMenuItem[] = [
    { label: 'Home', to: '/' },
    {
      label: 'Components',
      columns: 2,
      items: [
        { label: 'Button', description: 'Actions with variants, sizes and loading.', to: '/components/button' },
        { label: 'Menu', description: 'Action menu with full keyboard support.', to: '/components/menu' },
      ],
    },
    { label: 'GitHub', href: 'https://github.com/meekojs/meeko', target: '_blank' },
  ]
</script>

<template>
  <UINavigationMenu label="Main navigation" bind:items="items" />
</template>`,
	navigationMenuHover: `<UINavigationMenu openOnHover bind:openDelay="100" bind:closeDelay="250" label="Navigation" bind:items="items" />`,
	navigationMenuHeader: `<script lang="ts">
  // The menu of the phone is a flat list of the same links.
  const flat = items.flatMap((item) => ('items' in item && item.items ? item.items : [item]))
</script>

<template>
  <UIHeader bind:brand="{ name: 'Meeko', to: '/' }" bind:items="flat">
    <snippet name="nav">
      <UINavigationMenu class="max-tablet:hidden" label="Main navigation" bind:items="items" />
    </snippet>
  </UIHeader>
</template>`,
	navigationMenuSnippet: `<UINavigationMenu label="Main navigation" bind:items="items">
  <snippet name="panel" params="item">
    <UICard variant="soft">
      <h3>{item.label}</h3>
      <p>Content of your own for the panel.</p>
    </UICard>
  </snippet>
</UINavigationMenu>`,
}
