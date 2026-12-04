/**
 * The drawing of a spinner: a ring of the current color with a gap on its trailing side that turns with the
 * `animate-spin` of the theme (`--ui-duration-spin`) and stands still with reduced motion. The size is not part
 * of it: <UISpinner> sets it with `--ui-spinner-size-*` and a busy button with `--ui-icon-size-sm`.
 *
 * The busy button (`aria-busy` and `aria-disabled` in `button.ts`) paints the same ring on its `::before`; those
 * classes are written out there because Tailwind needs each one whole to find it, and `tests/spinner.test.mjs`
 * checks that they stay equal to these.
 */
export const spinnerRing = [
	'box-border flex-none rounded-full',
	'border-2 border-current border-e-transparent',
	'animate-spin motion-reduce:animate-none',
]
