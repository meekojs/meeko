/** The strokes of the icons the components draw themselves, on a grid of 16 by 16. */
export const icons = {
	arrowDown: 'M8 3v10M4 9l4 4 4-4',
	arrowEnd: 'M3 8h10M9 4l4 4-4 4',
	arrowStart: 'M13 8H3M7 4 3 8l4 4',
	arrowUp: 'M8 13V3M4 7l4-4 4 4',
	/** Una hoja de calendario con sus dos anillas: el botón de <UIDatePicker> que abre el calendario. */
	calendar: 'M3.75 3.5h8.5a1 1 0 0 1 1 1v8.25a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1ZM2.75 6.75h10.5M5.5 2v2.5M10.5 2v2.5',
	check: 'm3.5 8.5 3 3 6-7',
	chevron: 'm5.5 6.5 2.5 2.5 2.5-2.5',
	/** La flecha de un campo que abre una lista (<UISelect>, <UICombobox>): más ancha que `chevron`, para leerse junto al texto. */
	chevronDown: 'm4 6 4 4 4-4',
	/** Un ángulo hacia el final de la línea: la página siguiente de <UIPagination>. */
	chevronEnd: 'm6 4 4 4-4 4',
	/** Un ángulo hacia el principio de la línea: la página anterior de <UIPagination>. */
	chevronStart: 'M10 4 6 8l4 4',
	/** Dos ángulos hacia el final de la línea: la última página de <UIPagination>. */
	chevronsEnd: 'm4 4 4 4-4 4M8 4l4 4-4 4',
	/** Dos ángulos hacia el principio de la línea: la primera página de <UIPagination>. */
	chevronsStart: 'M8 4 4 8l4 4M12 4 8 8l4 4',
	close: 'm4.5 4.5 7 7M11.5 4.5l-7 7',
	/** Una tabla de tres columnas: el botón que elige las columnas visibles de <UIDataTable>. */
	columns: 'M2.75 2.75h10.5a.75.75 0 0 1 .75.75v9a.75.75 0 0 1-.75.75H2.75A.75.75 0 0 1 2 12.5v-9a.75.75 0 0 1 .75-.75ZM6 2.75v10.5M10 2.75v10.5',
	/** Two sheets, one over the other: the action of <UICopyButton>. */
	copy: 'M6.25 5.75h6a.75.75 0 0 1 .75.75v6.75a.75.75 0 0 1-.75.75h-6a.75.75 0 0 1-.75-.75V6.5a.75.75 0 0 1 .75-.75ZM3 10.25v-6.5a.75.75 0 0 1 .75-.75h6.5',
	/** Three dots in a row, the trigger of a menu of actions: each one a circle as small as its stroke. */
	dots: 'M2.75 8a.75.75 0 1 0 1.5 0 .75.75 0 1 0-1.5 0M7.25 8a.75.75 0 1 0 1.5 0 .75.75 0 1 0-1.5 0M11.75 8a.75.75 0 1 0 1.5 0 .75.75 0 1 0-1.5 0',
	/** Un cuadrado con una flecha que sale de su esquina: el enlace externo de <UITextLink>. */
	external: 'M9.5 2.75h3.75V6.5M13.25 2.75 7.75 8.25M11.75 9.5v2.75a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H6.5',
	/** Un ojo abierto: el botón de `reveal` de <UIInput> que muestra la contraseña. */
	eye: 'M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
	/** El mismo ojo tachado: el botón de `reveal` de <UIInput> que vuelve a ocultarla. */
	eyeOff: 'M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM2.5 2.5l11 11',
	globe: 'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5ZM1.75 8h12.5M8 1.75c1.6 1.7 2.4 3.8 2.4 6.25S9.6 12.55 8 14.25C6.4 12.55 5.6 10.45 5.6 8S6.4 3.45 8 1.75Z',
	info: 'M8 14.25A6.25 6.25 0 1 0 8 1.75a6.25 6.25 0 0 0 0 12.5ZM8 7.25v4M8 4.75v.01',
	menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11',
	/** Una campana tachada: una conversación silenciada de <UIConversations>. */
	muted: 'M4.25 11h7.5c-.7-.8-1-1.7-1-3V6.75a2.75 2.75 0 0 0-5.5 0V8c0 1.3-.3 2.2-1 3ZM6.9 13.25h2.2M2.5 2.5l11 11',
	/** Una raya: el botón de <UINumberInput> que disminuye el valor. */
	minus: 'M3.5 8h9',
	/** Una página con una columna a su inicio: el botón que pliega y despliega <UISidebar>. */
	panelStart: 'M3.25 2.75h9.5a.75.75 0 0 1 .75.75v9a.75.75 0 0 1-.75.75h-9.5a.75.75 0 0 1-.75-.75v-9a.75.75 0 0 1 .75-.75ZM6.25 2.75v10.5',
	/** Una cabeza y unos hombros: el <UIAvatar> sin imagen ni nombre. */
	person: 'M8 8.25a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5ZM2.75 14c.6-2.6 2.7-4.25 5.25-4.25s4.65 1.65 5.25 4.25',
	/** Una chincheta: una conversación fijada de <UIConversations>. */
	pin: 'M5.75 2.5h4.5M6.5 2.5v4L4.25 9.25h7.5L9.5 6.5v-4M8 9.25v4.25',
	/** Una cruz: el botón de <UINumberInput> que aumenta el valor. */
	plus: 'M8 3.5v9M3.5 8h9',
	/** Un cuadrado de esquinas redondeadas: el botón de <UIComposer> que detiene la respuesta en curso. */
	stop: 'M5.25 5.25h5.5v5.5h-5.5Z',
	/** Un ángulo hacia arriba y otro hacia abajo: la columna de <UIDataTable> que se puede ordenar y aún no lo está. */
	sortBoth: 'm5.5 6 2.5-2.5L10.5 6M5.5 10 8 12.5 10.5 10',
	themeDark: 'M13.5 9.7A5.6 5.6 0 0 1 6.3 2.5a5.6 5.6 0 1 0 7.2 7.2Z',
	themeLight: 'M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6ZM8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1',
	themeSystem: 'M3.2 2.8h9.6a1.4 1.4 0 0 1 1.4 1.4v5.6a1.4 1.4 0 0 1-1.4 1.4H3.2a1.4 1.4 0 0 1-1.4-1.4V4.2a1.4 1.4 0 0 1 1.4-1.4ZM5.5 13.8h5M8 11.2v2.6',
	/** Una flecha que sale de una bandeja: <UIFileInput>, que elige archivos para subir. */
	upload: 'M8 10.5v-8M4.75 5.5 8 2.25l3.25 3.25M3 13.25h10',
} as const

/** The `d` of a `<path>` on the grid of 16 by 16: it starts with a moveto, `M` or `m`. */
export type IconPath = `${'M' | 'm'}${string}`

/** The name of an icon of a collection of `@meekojs/icon`, `lucide:pencil`: only the snippet `icon` of a component can paint it. */
export type IconReference = `${string}:${string}`

/** Whether `icon` names an icon of a collection (`lucide:pencil`): a `d` has no colon. */
export function isIconReference(icon: string): boolean {
	return icon.includes(':')
}

/** The shape of a stroke: a moveto, `M` or `m`, followed by a number (with or without sign or point) after optional spaces. */
const strokeShape = /^[Mm]\s*[-+.\d]/

/** Whether `icon` is the `d` of a `<path>` by its shape, so that a name that starts with `m` (`menuu`) is not one. */
export function isIconStroke(icon: string): boolean {
	return strokeShape.test(icon)
}

const warnedReferences = new Set<string>()

/**
 * The stroke to paint for the `icon` of an item: the name of an icon of the package becomes its stroke and a stroke (by its
 * shape, {@link isIconStroke}) goes as it is. Anything else, the name of a collection (`lucide:pencil`) or a misspelled one
 * (`pencil`), is not a stroke, so it gives `undefined` (nothing is painted instead of a broken `<path>`) and, in
 * development only (`import.meta.env.DEV` of the bundler), a warning once per name. With the snippet `icon` the component
 * does not call it: the snippet paints.
 */
export function iconPath(icon: string | undefined, component: string): string | undefined {
	if (icon === undefined || icon === '') return undefined
	if (Object.hasOwn(icons, icon)) return icons[icon as keyof typeof icons]
	if (isIconStroke(icon)) return icon
	if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV && !warnedReferences.has(icon)) {
		warnedReferences.add(icon)
		const hint = isIconReference(icon) ? 'the name of an icon of a collection' : 'neither the name of an icon of the package nor an SVG stroke'
		console.warn(`@meekojs/ui: the \`icon\` "${icon}" of a <${component}> item is ${hint}. Paint it in the \`icon\` snippet (<snippet name="icon" params="item"><UIIcon bind:name="item.icon" /></snippet>), use a name of the package or give a stroke of 16 by 16.`)
	}
	return undefined
}
