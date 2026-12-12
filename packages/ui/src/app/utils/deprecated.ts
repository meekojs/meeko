/** Where a warning goes and whether this is the moment for one: the real ones are `console.warn` and the development mode of the bundler. */
export interface DeprecationWarnerOptions {
	/** Whether warnings are wanted at all: `false` in production, where nobody is reading the console. */
	readonly enabled: () => boolean
	/** Where the message goes. */
	readonly warn: (message: string) => void
}

/**
 * Builds the function that warns about a deprecated prop: `(component, prop, replacement, value)` speaks, once per
 * component and prop, when `value` is not `undefined` (the prop was passed). The message names the replacement and says
 * the old name stays until `3.0`, so nothing breaks while the application migrates.
 */
export function createDeprecationWarner({ enabled, warn }: DeprecationWarnerOptions): (component: string, prop: string, replacement: string, value: unknown) => void {
	const warned = new Set<string>()
	return (component, prop, replacement, value) => {
		if (value === undefined || !enabled()) return
		const key = `${component}.${prop}`
		if (warned.has(key)) return
		warned.add(key)
		warn(`@meekojs/ui: the \`${prop}\` prop of <${component}> is deprecated: use \`${replacement}\`. It keeps working until 3.0.`)
	}
}

/**
 * Warns, in development only (`import.meta.env.DEV` of the bundler) and once per component and prop, when an application
 * passes a prop that was renamed: `warnDeprecatedProp('UIButton', 'ariaLabel', 'label', ariaLabel)`. Every deprecated alias of
 * the package warns through this function, so the wording and the rule are one.
 */
export const warnDeprecatedProp = createDeprecationWarner({
	enabled: () => Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV),
	warn: (message) => console.warn(message),
})
