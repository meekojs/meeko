/** Ejemplos copiables de la página de icon. */
export const iconExamples = {
	icon: `<p><UIIcon name="lucide:search" /> Buscar en el proyecto</p>
<UIButton variant="outline" color="neutral">
  <UIIcon name="lucide:trash-2" label="Eliminar" />
</UIButton>`,
	iconConfig: `// pnpm add @meekojs/icon && pnpm add -D @iconify-json/lucide
// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/icon'],
  icon: {
    collections: ['lucide'], // @iconify-json/lucide del proyecto
    componentName: 'AppIcon', // UIIcon por defecto
    local: 'app/icons', // SVG propios: 'local:<nombre>'
    size: '1em',
    include: ['lucide:sun', 'lucide:moon'], // para bind:name
  },
})`,
	iconDynamic: `<!-- Literales de la expresión: se resuelven al compilar -->
<AppIcon
  bind:name="open.value ? 'lucide:x' : 'lucide:menu'"
  bind:label="open.value ? 'Cerrar menú' : 'Abrir menú'" />

<!-- Un valor que llega de datos: el icono debe estar en icon.include -->
<AppIcon bind:name="mode.value" />`,
	iconTypes: `import type { IconName } from '@meekojs/icon'

const close: IconName = 'lucide:x'`,
	iconLocal: `<!-- app/icons/paw.svg -->
<AppIcon name="local:paw" label="Meeko" size="1.5em" />`,
}

/** Los mismos ejemplos, en inglés. */
export const iconEnglishExamples = {
	icon: `<p><UIIcon name="lucide:search" /> Search the project</p>
<UIButton variant="outline" color="neutral">
  <UIIcon name="lucide:trash-2" label="Delete" />
</UIButton>`,
	iconConfig: `// pnpm add @meekojs/icon && pnpm add -D @iconify-json/lucide
// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/icon'],
  icon: {
    collections: ['lucide'], // @iconify-json/lucide of the project
    componentName: 'AppIcon', // UIIcon by default
    local: 'app/icons', // your own SVG files: 'local:<name>'
    size: '1em',
    include: ['lucide:sun', 'lucide:moon'], // for bind:name
  },
})`,
	iconDynamic: `<!-- Literals of the expression: they are resolved at compile time -->
<AppIcon
  bind:name="open.value ? 'lucide:x' : 'lucide:menu'"
  bind:label="open.value ? 'Close menu' : 'Open menu'" />

<!-- A value that comes from data: the icon must be in icon.include -->
<AppIcon bind:name="mode.value" />`,
	iconTypes: `import type { IconName } from '@meekojs/icon'

const close: IconName = 'lucide:x'`,
	iconLocal: `<!-- app/icons/paw.svg -->
<AppIcon name="local:paw" label="Meeko" size="1.5em" />`,
}
