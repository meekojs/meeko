# meeko/ui-color-tokens

Protege el sistema de color contextual de [`@meekojs/ui`](../../../ui/README.md) en las clases de las recetas (`theme.ts`, `theme/base/*`) y de las plantillas `.meeko`. Cada superficie declara los colores que heredan sus descendientes (`ui-*`) y cada control declara su tono (`tone-*`): una clase que pinta con un nombre antiguo, un paso suelto de la paleta o un color fijo se ve bien sobre la página y mal sobre una superficie de color o en el tema oscuro.

La regla lee, en archivos `.ts`, `.js` y `.meeko`, los literales de texto, las plantillas de texto (sólo las partes fijas), las claves de objeto y los arrays, es decir, todo lo que puede ser una lista de clases, y en las plantillas `.meeko` también `class`, `bind:class` cualquier atributo que termine en `class`/`Class` (`inputClass`) y `ui`/`bind:ui`, las clases de los slots de un componente (`bind:ui="{ base: '…' }"`). Una clase se analiza sin sus variantes (`hover:`, `not-disabled:hover:`, `[&_svg]:`, `data-[x=1]:`), sin `!`, sin signo negativo y sin opacidad (`/50`). Las clases que rodean una interpolación (`bg-${x}-9`) no se leen.

## Comprobaciones

**`removed`** avisa de los colores que el sistema contextual sustituyó y propone el equivalente:

| Antes                                                      | Después                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| `text-text`                                                | `text-ui-foreground`                                                     |
| `border-border`                                            | `border-ui-border`                                                       |
| `border-border-strong`, `border-control-border`            | `border-ui-border-strong`                                                |
| `bg-control`                                               | `bg-ui-control`                                                          |
| `bg-primary-soft`, `bg-primary-soft-hover`                 | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`                           |
| `text-primary-text`, `border-primary-border`               | `text-ui-accent-text`, `border-ui-accent-border`                         |
| `text-text-soft`                                           | `text-ui-muted`, `text-ui-subtle` o `placeholder:text-ui-placeholder`    |
| `bg-control-hover`, `bg-control-active`                    | `ui-control-*` en campos, `ui-hover`/`ui-active` en filas y opciones     |
| `bg-surface`, `bg-surface-raised`, `bg-bg`, `bg-bg-subtle` | una clase de superficie más `bg-ui-surface`, o `bg-ui-panel`             |
| `outline-ring`, `border-ring`                              | `focusRing`/`focusRingInset` de `theme/base/focus.ts`, `border-ui-focus` |
| `text-selection`                                           | `ui-selected`                                                            |

Funciona con cualquier utilidad de color (`bg-`, `text-`, `border-`, `outline-`, `ring-`, `divide-`, `fill-`, `stroke-`…): `divide-border` es `divide-ui-border`.

**`palette`** avisa de un paso de la paleta usado para pintar directamente (`bg-primary-9`, `text-danger-11`, `border-success-7`, `bg-red-5`), para los colores semánticos y los tonos de Radix. Añade `tone-<color>` al elemento y pinta con `bg-tone-9`, `text-tone-11`…, o usa los colores `ui-accent-*` del contexto. No tiene corrección: hace falta decidir si el color es el acento de la superficie o un tono con significado propio.

**`literal`** avisa de colores escritos en la clase: valores arbitrarios (`bg-[#fff]`, `text-[rgb(…)]`, `border-[color:oklch(…)]`), `white`/`black` (`bg-white`, `text-black/80`) y la paleta por defecto de Tailwind (`bg-red-500`, `text-slate-950`).

Sólo `removed` tiene autofix, y sólo cuando la correspondencia es una sola (la primera mitad de la tabla): con `--fix`, `text-text` pasa a `text-ui-foreground` conservando variantes y opacidad. Donde la sustitución depende del uso (fila o control, texto o icono, superficie), el mensaje nombra las alternativas y no se corrige.

Incorrecto:

```ts
export const row = 'text-text border-border hover:bg-control-hover bg-primary-9 text-white bg-[#fff]'
```

```html
<p class="text-text-soft not-disabled:hover:bg-primary-soft/50">...</p>
```

Correcto:

```ts
export const row = 'text-ui-foreground border-ui-border hover:bg-ui-hover tone-primary bg-tone-9 text-tone-contrast bg-ui-surface'
```

## Dónde se activa

La regla es **optativa**: no está en la configuración recomendada ni en lo que activa `defineEslint` por defecto, igual que [`prefer-ui-components`](prefer-ui-components.md). Sólo tiene sentido en un proyecto que usa `@meekojs/ui` (o en el propio paquete), y sus tres comprobaciones son una política de diseño: una aplicación puede usar `bg-white` o `bg-red-500` con toda razón. Tampoco es un preset de UI aparte porque no depende de ningún otro paquete: es una regla normal que se activa donde interesa. Se aplica a todos los lenguajes habilitados (como `rules-of-composables`), porque las recetas de UI viven en `.ts`.

Actívala sólo sobre el código de recetas y componentes, no sobre las páginas de ejemplo ni las documentaciones que muestran clases de otros sistemas:

```ts
import { defineEslint } from '@meekojs/eslint-plugin'

export default defineEslint(
	{},
	{
		files: ['packages/ui/src/**/*.{ts,meeko}'],
		rules: { 'meeko/ui-color-tokens': 'error' },
	},
)
```

## Opciones

```ts
export default defineEslint({
	rules: {
		'meeko/ui-color-tokens': [
			'error',
			{
				checks: ['removed', 'palette'],
				allow: ['bg-primary-9'],
				allowPatterns: ['^(?:[\\w-]+:)*text-(?:red|green)-\\d+$'],
			},
		],
	},
})
```

- `checks`: comprobaciones activas, entre `removed`, `palette` y `literal`. Por defecto, las tres.
- `allow`: clases que no se avisan. Se compara con la clase completa (`hover:bg-primary-9/50`), con la utilidad sin variantes (`bg-primary-9/50`) y con la utilidad sin opacidad (`bg-primary-9`).
- `allowPatterns`: expresiones regulares (texto, sin barras) que se prueban contra la clase completa.

## Excepciones

Hay colores que no son contextuales a propósito: la paleta del código, los colores de un diff, un logotipo. Declara la excepción en el archivo o la carpeta, y explica el motivo:

```ts
export default defineEslint(
	{},
	{ files: ['packages/ui/src/**/*.{ts,meeko}'], rules: { 'meeko/ui-color-tokens': 'error' } },
	{
		// La paleta de código no cambia con la superficie.
		files: ['packages/ui/src/app/components/Code/**'],
		rules: { 'meeko/ui-color-tokens': ['error', { checks: ['removed'] }] },
	},
)
```

En el código, `// eslint-disable-next-line meeko/ui-color-tokens` funciona en `.ts`; los comentarios de una plantilla `.meeko` no admiten directivas.

La regla trata como clase cualquier texto con palabras separadas por espacios, así que un texto de prosa que contenga exactamente `bg-surface` también se avisaría: en ese caso usa `allow`.
