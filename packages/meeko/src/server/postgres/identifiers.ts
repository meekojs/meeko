// Table and schema names cannot travel as parameters: they are checked and quoted before they reach a statement.

/** PostgreSQL cuts longer names, so two of them could end up being the same one. */
export const maxIdentifierLength = 63

/** `name` quoted for a statement. Throws unless it is a plain lowercase identifier that needs no escape. */
export function quotedIdentifier(name: string, label: string): string {
	if (typeof name !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(name) || name.length > maxIdentifierLength) {
		throw new TypeError(`${label} must be a lowercase identifier (a-z, 0-9 and _) of at most ${maxIdentifierLength} characters`)
	}
	return `"${name}"`
}
