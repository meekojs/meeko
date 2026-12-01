// Generado por scripts/build-appearance.mjs: no lo edites a mano. Cada clase se escribe completa para que Tailwind
// la encuentre al escanear; no construyas nombres de clase en tiempo de ejecución.

/**
 * Las clases de cada variante (tratamiento visual). Pintan con el tono del elemento, `--ui-tone-*`, que declara la
 * clase de su color (`tone-primary`, `tone-auto`…): `color` y `variant` son dos ejes independientes y no hay
 * compuestas color × variante. `plain` no pinta.
 */
export const treatments = {
	solid: 'border-transparent bg-tone-9 text-tone-contrast not-disabled:hover:bg-tone-10 not-disabled:hover:text-tone-contrast-hover not-disabled:active:bg-tone-10',
	soft: 'border-transparent bg-tone-3 text-tone-11 not-disabled:hover:bg-tone-4 not-disabled:active:bg-tone-5',
	outline: 'border-(length:--ui-border-width) border-tone-7 text-tone-11 not-disabled:hover:border-tone-8 not-disabled:hover:bg-tone-2 not-disabled:active:bg-tone-3',
	ghost: 'border-transparent text-tone-11 not-disabled:hover:bg-tone-3 not-disabled:active:bg-tone-4',
	surface: 'border-(length:--ui-border-width) border-tone-6 bg-tone-2 text-tone-11 not-disabled:hover:border-tone-7 not-disabled:hover:bg-tone-3 not-disabled:active:bg-tone-4',
	subtle: 'border-transparent bg-tone-2 text-tone-11 not-disabled:hover:bg-tone-3 not-disabled:active:bg-tone-4',
	link: 'border-transparent text-tone-11 underline-offset-4 not-disabled:hover:text-tone-12 not-disabled:hover:underline',
	plain: '',
	glass: 'border-(length:--ui-border-width) border-gray-a6 bg-gray-a3 text-tone-11 backdrop-blur-md not-disabled:hover:bg-gray-a4',
} as const
