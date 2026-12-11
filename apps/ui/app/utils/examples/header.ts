export const headerExamples = {
	header: `<UIHeader bind:sticky="false" bind:brand="{ name: 'Meeko', href: '/' }"
  bind:items="[{ label: 'Guía', href: '/guide' }, { label: 'API', href: '/api' }]" current="/guide">
  <snippet name="actions"><UIButton size="sm">Entrar</UIButton></snippet>
</UIHeader>`,
	headerSurface: `<UIHeader surface="#0f172a" bind:brand="brand" bind:items="items" />`,
	headerSnippets: `<UIHeader label="Principal" menuLabel="Menú" bind:items="items">
  <snippet name="brand"><img src="/logo.svg" alt="Meeko" width="96" height="24"></snippet>
  <snippet name="actions"><UIThemeToggle /></snippet>
</UIHeader>`,
	headerDrawer: `<UIHeader menuMode="drawer" menuSide="end" menuLabel="Menú" bind:items="items">
  <snippet name="menu"><UIButton class="mt-4" block>Entrar</UIButton></snippet>
</UIHeader>`,
	headerIcons: `<UIHeader bind:items="[{ label: 'Inicio', to: '/', icon: 'house' }, { label: 'Blog', to: '/blog', icon: 'newspaper' }]">
  <snippet name="icon" params="item, menu">
    <UIIcon if:when="menu" bind:name="'lucide:' + item.icon" />
  </snippet>
</UIHeader>`,
	headerAttributes: `<UIHeader size="full" gutter="none" bind:data-theme="dark ? 'dark' : undefined"
  bind:ui="{ bar: 'px-4' }" bind:items="items" />`,
}

export const headerEnglishExamples = {
	header: `<UIHeader bind:sticky="false" bind:brand="{ name: 'Meeko', href: '/' }"
  bind:items="[{ label: 'Guide', href: '/guide' }, { label: 'API', href: '/api' }]" current="/guide">
  <snippet name="actions"><UIButton size="sm">Sign in</UIButton></snippet>
</UIHeader>`,
	headerSurface: `<UIHeader surface="#0f172a" bind:brand="brand" bind:items="items" />`,
	headerSnippets: `<UIHeader label="Main" menuLabel="Menu" bind:items="items">
  <snippet name="brand"><img src="/logo.svg" alt="Meeko" width="96" height="24"></snippet>
  <snippet name="actions"><UIThemeToggle /></snippet>
</UIHeader>`,
	headerDrawer: `<UIHeader menuMode="drawer" menuSide="end" menuLabel="Menu" bind:items="items">
  <snippet name="menu"><UIButton class="mt-4" block>Sign in</UIButton></snippet>
</UIHeader>`,
	headerIcons: `<UIHeader bind:items="[{ label: 'Home', to: '/', icon: 'house' }, { label: 'Blog', to: '/blog', icon: 'newspaper' }]">
  <snippet name="icon" params="item, menu">
    <UIIcon if:when="menu" bind:name="'lucide:' + item.icon" />
  </snippet>
</UIHeader>`,
	headerAttributes: `<UIHeader size="full" gutter="none" bind:data-theme="dark ? 'dark' : undefined"
  bind:ui="{ bar: 'px-4' }" bind:items="items" />`,
}
