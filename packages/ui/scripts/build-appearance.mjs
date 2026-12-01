// Genera src/app/theme/base/treatments.ts, las clases de cada variante, y hues.ts, los nombres de los tonos crudos.
// Cada clase se escribe completa para que Tailwind la encuentre al escanear. Los archivos generados se versionan.
// Uso: pnpm -F @meekojs/ui run generate:appearance [carpeta de destino]
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// `{c}` es la escala con la que pinta la variante: el tono del elemento (`tone-*`, styles/tones.css), que declara
// `--ui-tone-1…12`, `--ui-tone-contrast` y `--ui-tone-contrast-hover`. Pasos de Radix: 1–2 fondos, 3–5 fondo de
// componente (normal/hover/activo), 6–8 bordes, 9–10 sólido (normal/hover), 11–12 texto. `plain` no pinta nada.
export const templates = {
	solid: 'border-transparent bg-{c}-9 text-{c}-contrast not-disabled:hover:bg-{c}-10 not-disabled:hover:text-{c}-contrast-hover not-disabled:active:bg-{c}-10',
	soft: 'border-transparent bg-{c}-3 text-{c}-11 not-disabled:hover:bg-{c}-4 not-disabled:active:bg-{c}-5',
	outline: 'border-(length:--ui-border-width) border-{c}-7 text-{c}-11 not-disabled:hover:border-{c}-8 not-disabled:hover:bg-{c}-2 not-disabled:active:bg-{c}-3',
	ghost: 'border-transparent text-{c}-11 not-disabled:hover:bg-{c}-3 not-disabled:active:bg-{c}-4',
	surface: 'border-(length:--ui-border-width) border-{c}-6 bg-{c}-2 text-{c}-11 not-disabled:hover:border-{c}-7 not-disabled:hover:bg-{c}-3 not-disabled:active:bg-{c}-4',
	subtle: 'border-transparent bg-{c}-2 text-{c}-11 not-disabled:hover:bg-{c}-3 not-disabled:active:bg-{c}-4',
	link: 'border-transparent text-{c}-11 underline-offset-4 not-disabled:hover:text-{c}-12 not-disabled:hover:underline',
	plain: '',
	glass: 'border-(length:--ui-border-width) border-gray-a6 bg-gray-a3 text-{c}-11 backdrop-blur-md not-disabled:hover:bg-gray-a4',
}

/** Los colores semánticos: sus tonos están en la hoja principal (styles/tones.css). */
export const semanticColors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger']

/** Orden y nombres de @radix-ui/colors 3.0.0 (escalas de 12 pasos; se omiten blackA y whiteA). */
export const hueNames = ['gray', 'mauve', 'slate', 'sage', 'olive', 'sand', 'tomato', 'red', 'ruby', 'crimson', 'pink', 'plum', 'purple', 'violet', 'iris', 'indigo', 'blue', 'cyan', 'teal', 'jade', 'green', 'grass', 'brown', 'bronze', 'gold', 'sky', 'mint', 'lime', 'yellow', 'amber', 'orange']

const header = '// Generado por scripts/build-appearance.mjs: no lo edites a mano. Cada clase se escribe completa para que Tailwind\n// la encuentre al escanear; no construyas nombres de clase en tiempo de ejecución.\n'

/** El contenido de treatments.ts. */
export const treatmentsSource = () => `${header}
/**
 * Las clases de cada variante (tratamiento visual). Pintan con el tono del elemento, \`--ui-tone-*\`, que declara la
 * clase de su color (\`tone-primary\`, \`tone-auto\`…): \`color\` y \`variant\` son dos ejes independientes y no hay
 * compuestas color × variante. \`plain\` no pinta.
 */
export const treatments = {
${Object.entries(templates)
	.map(([variant, template]) => `\t${variant}: '${template.replaceAll('{c}', 'tone')}',`)
	.join('\n')}
} as const
`

/** El contenido de hues.ts. */
export const huesSource = () => `${header}import type { HuePalette } from './types'

/** Nombres de las escalas de Radix Colors que se pueden usar como color crudo. */
export const hueNames = [
${hueNames.map((hue) => `\t'${hue}',`).join('\n')}
] as const

/**
 * Paleta de tonos crudos para \`appearance()\`. Habilítala de forma explícita con su segundo argumento: \`color\`
 * admite entonces estos nombres, que añaden la clase \`tone-<nombre>\` de \`@meekojs/ui/hues\`.
 *
 * @example
 * \`\`\`ts
 * import { appearance, defineTheme } from '@meekojs/ui/theme'
 * import { hues } from '@meekojs/ui/theme/hues'
 *
 * const tag = defineTheme({ ...appearance({ variant: ['soft'], color: ['primary', 'crimson'] }, { hues }) })
 * \`\`\`
 */
export const hues: HuePalette = { names: hueNames }
`

if (import.meta.main) {
	const out = resolve(process.argv[2] ?? fileURLToPath(new URL('../src/app/theme/base/', import.meta.url)))
	writeFileSync(resolve(out, 'treatments.ts'), treatmentsSource())
	writeFileSync(resolve(out, 'hues.ts'), huesSource())
	console.log(`Generados treatments.ts y hues.ts en ${out}`)
}
