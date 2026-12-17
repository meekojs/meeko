/**
 * The card that says the value of a mark, in <UIChart> and <UISparkline interactive>: raised, with the border of the surface,
 * and the pointer goes through it. Here and not in a component: an app with one of them does not take the styles of the other.
 */
export const markTooltip =
	'pointer-events-none absolute z-10 grid w-max max-w-(--ui-tooltip-max-width) gap-1 rounded-md ui-surface-raised border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface px-2 py-1.5 text-sm leading-snug text-ui-foreground [box-shadow:var(--ui-shadow-sm)]'
