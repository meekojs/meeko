import { builtinComponentModules } from '../compiler'
/**
 * Meeko's own template tags (`<MeekoLink>`, `<MeekoOutlet />`…) as the editor sees them: their props,
 * their content, their documentation and where they are valid. One entry per tag; the virtual code,
 * the hover, "go to definition" and the completion read this table, so a new built-in tag only adds
 * an entry here, its props type in `@meekojs/meeko/framework` and that type's name in
 * `builtinTagTypes` of `autoimports/registry.ts`, which autoimports it.
 */
import { t } from './l10n'

/** A prop of a built-in tag, as the template writes it. */
export interface BuiltinTagProp {
	/** Name of the prop in the props type, such as `params`. */
	readonly name: string
	/** Attributes that set it, the preferred one first: `bind:params`; `to` also admits `bind:to`. */
	readonly attributes: readonly string[]
	/** Type shown when the package does not declare {@link BuiltinTag.propsType}. */
	readonly type: string
	readonly optional: boolean
	/** Markdown, used when the package does not declare the props type. */
	readonly documentation: string
	/** Completion snippet of the attribute, such as `bind:params="{ $1 }"`. */
	readonly insert: string
	/** Short text of the completion item. */
	readonly detail: string
	/** After inserting it, ask for completion again (the routes of `to="…"`). */
	readonly suggest?: boolean
}

/** A snippet a built-in tag renders: `default` is its content. */
export interface BuiltinTagSnippet {
	readonly name: string
	readonly parameters: string
	readonly optional: boolean
	readonly documentation: string
}

/** A tag of Meeko's own that the compiler turns into an element or a component. */
export interface BuiltinTag {
	readonly name: string
	/**
	 * Interface of `@meekojs/meeko/framework` that declares the props. The hover reads its members
	 * and their JSDoc, and "go to definition" opens it. An older package without it falls back to
	 * {@link props}.
	 */
	readonly propsType: string
	/**
	 * Type parameters of {@link propsType} and of the check of each tag, from its static attributes:
	 * `<MeekoLink to="/users/[id]">` checks `MeekoLinkProps<"/users/[id]">`.
	 */
	readonly typeArguments?: (attributes: ReadonlyMap<string, string>) => string | undefined
	/**
	 * Generic parameters of the virtual check `declare function __meeko_builtin_X<…>(props: …)`,
	 * whose argument then infers them from the tag's props; `props` is its parameter type.
	 */
	readonly check?: { readonly parameters: string; readonly props: string; readonly declarations?: string }
	readonly props: readonly BuiltinTagProp[]
	readonly snippets: readonly BuiltinTagSnippet[]
	/**
	 * HTML element it renders: every other attribute, its `on:` events (typed as that element's) and
	 * its content go to it. Without one the tag admits no other attributes.
	 */
	readonly element?: string
	/** Attributes the tag rejects, such as `href` on `<MeekoLink>`; the completion leaves them out. */
	readonly rejected?: readonly string[]
	/** One paragraph of Markdown for the hover. */
	readonly summary: string
	/** Guide of the tag. */
	readonly guide: string
	/** Detail of the `<` completion item. */
	readonly completion: string
	/** Components where the tag is valid; any component if omitted. */
	readonly allowedIn?: (filename: string) => boolean
	/**
	 * The tag is a component that Meeko compiles and ships (`<MeekoAwait>`): the virtual code
	 * checks it as a component tag, so its props, snippets and directives are typed like any other;
	 * the table gives its completion, hover and definition.
	 */
	readonly component?: boolean
	/**
	 * Module of a {@link component} tag that ships on its own (`@meekojs/meeko/builtins/await`):
	 * the virtual code declares the tag as that module, which the compiled component imports only
	 * when it uses the tag. Every component tag has one; the compiler reads the same specifiers from
	 * `builtinComponentModules`.
	 */
	readonly module?: string
}

const guide = 'https://meekojs.com/docs/framework#meekooutlet--y-meekolink'
const framework = 'import("@meekojs/meeko/framework")'

/** `app/app.meeko`, a layout of `app/layouts` or a `+layout.meeko`: where `<MeekoOutlet />` is valid. */
export function isOutletHost(filename: string): boolean {
	return /[\\/]app[\\/]app\.meeko$|[\\/]app[\\/]layouts[\\/].+\.meeko$|[\\/]\+layout\.meeko$/.test(filename)
}

/** Meeko's own tags, in the order the completion offers them. */
export const builtinTags: readonly BuiltinTag[] = [
	{
		name: 'MeekoLink',
		propsType: 'MeekoLinkProps',
		typeArguments: (attributes) => {
			const to = attributes.get('to')
			return to === undefined ? undefined : `<${JSON.stringify(to)}>`
		},
		// The same rule as `meeko check` (`__MeekoLinkOptions` in compiler.ts) without hardening
		// `MeekoLinkProps.params`, which stays optional for `NonNullable<MeekoLinkProps<K>["params"]>`:
		// with generated routes a dynamic route requires its params and a static one forbids them; a union of
		// routes or no generated routes leave them optional.
		check: {
			parameters: `<K extends ${framework}.MeekoLinkProps["to"]>`,
			props: `${framework}.MeekoLinkProps<K> & __MeekoLinkCheckParams<K>`,
			declarations: [
				`type __MeekoLinkCheckRoutes = ${framework}.GeneratedRoutes;`,
				'type __MeekoLinkCheckValues<K extends string> = K extends keyof __MeekoLinkCheckRoutes ? __MeekoLinkCheckRoutes[K] : Record<string, string>;',
				'type __MeekoLinkCheckUnion<K extends string, A extends string = K> = K extends unknown ? ([A] extends [K] ? false : true) : never;',
				'type __MeekoLinkCheckParams<K extends string> = keyof __MeekoLinkCheckRoutes extends never ? unknown',
				'  : true extends __MeekoLinkCheckUnion<K> ? unknown',
				'  : keyof __MeekoLinkCheckValues<K> extends never ? { params?: undefined } : { params: __MeekoLinkCheckValues<K> };',
				'',
			].join('\n'),
		},
		props: [
			{
				name: 'to',
				attributes: ['to', 'bind:to'],
				type: 'string',
				optional: false,
				get documentation() {
					return t('Route ID of the target, like `to="/users/[id]"`: only routes that exist.')
				},
				insert: 'to="$1"',
				get detail() {
					return t('Page route, like /users/[id]: only existing ones')
				},
				suggest: true,
			},
			{
				name: 'params',
				attributes: ['bind:params'],
				type: 'Record<string, string>',
				optional: true,
				get documentation() {
					return t('Parameters of a dynamic route, like `bind:params="{ id: user.id }"`; required on dynamic routes.')
				},
				insert: 'bind:params="{ $1 }"',
				get detail() {
					return t('Parameters of a dynamic route, like { id: user.id }')
				},
			},
			{
				name: 'search',
				attributes: ['bind:search'],
				type: 'Readonly<Record<string, string | number | boolean | null | undefined>>',
				optional: true,
				get documentation() {
					return t('Query string, like `bind:search="{ tab: \'profile\' }"`. Omits `null` and `undefined`.')
				},
				insert: 'bind:search="{ $1 }"',
				get detail() {
					return t('Query string, like { tab: "profile" }')
				},
			},
			{
				name: 'hash',
				attributes: ['hash', 'bind:hash'],
				type: 'string',
				optional: true,
				get documentation() {
					return t('URL fragment without `#`, like `hash="billing"`. It goes after the query, and client navigation scrolls to the element with that id.')
				},
				insert: 'hash="$1"',
				get detail() {
					return t('URL fragment, like "billing"')
				},
			},
			{
				name: 'match',
				attributes: ['match', 'bind:match'],
				type: '"exact" | "prefix"',
				optional: true,
				get documentation() {
					return t('`"exact"` (default), active only on its own route, with `aria-current="page"`; `"prefix"`, also on the routes below it (`/dashboard` covers `/dashboard/stats`), with `aria-current="true"`. `to="/"` only matches exactly.')
				},
				insert: 'match="${1|exact,prefix|}"',
				get detail() {
					return t('"exact" (default), only its own route, or "prefix", also the routes below it')
				},
			},
			{
				name: 'resolve',
				attributes: ['bind:resolve'],
				type: 'boolean',
				optional: true,
				get documentation() {
					return t('Whether the `href` goes through the application link resolvers (`app.resolveLink`, like the language prefix of `@meekojs/i18n`). `true` by default; `bind:resolve="false"` leaves the `href` of `href()`.')
				},
				insert: 'bind:resolve="false"',
				get detail() {
					return t('false: the href without link resolvers, like the language prefix')
				},
			},
		],
		snippets: [
			{
				name: 'default',
				parameters: '',
				optional: true,
				get documentation() {
					return t('The content of the link, inside the `<a>`.')
				},
			},
		],
		element: 'a',
		rejected: ['href', 'bind:href', 'params', 'search', 'resolve'],
		get summary() {
			return t('Link to a page of the application: it renders an `<a>` whose `href` is built by `href()` from `to`, `bind:params` and `bind:search`, and adds `aria-current="page"` on the active route; with `match="prefix"`, also `aria-current="true"` on the routes below it. The `href` goes through the application link resolvers (like the language prefix of `@meekojs/i18n`), except with `bind:resolve="false"`. The remaining attributes (`class`, `target`, `hreflang`, `aria-*`, `on:click`…) and the content go to the `<a>`.')
		},
		guide,
		get completion() {
			return t('Link to a typed route: <MeekoLink to="/users/[id]" bind:params="{ id }">')
		},
	},
	{
		name: 'MeekoOutlet',
		propsType: 'MeekoOutletProps',
		props: [],
		snippets: [],
		get summary() {
			return t('Renders the layout or page that goes inside, from the `outlet` prop that Meeko passes. Only in `app/app.meeko` and in layouts, with no attributes or content (`MEEK104`).')
		},
		guide,
		get completion() {
			return t('The page or layout inside: <MeekoOutlet />')
		},
		allowedIn: isOutletHost,
	},
	{
		name: 'MeekoAwait',
		propsType: 'MeekoAwaitProps',
		props: [
			{
				name: 'for',
				attributes: ['for', 'bind:for'],
				type: 'AwaitResource | readonly AwaitResource[]',
				optional: false,
				get documentation() {
					return t('Resource to wait for, as an expression: the result of `useApi` or `useRpcQuery` without `await` (`for="items"`) or a list (`for="[items, stats]"`). Inside the content, `items.data.value` is no longer `null`.')
				},
				insert: 'for="$1"',
				get detail() {
					return t('Resource from useApi or useRpcQuery without await, or a list: for="items"')
				},
			},
			{
				name: 'reserve',
				attributes: ['reserve', 'bind:reserve'],
				type: 'boolean | string',
				optional: true,
				get documentation() {
					return t('While waiting, the zone takes the height it had with data last time (per route, request and instance, in `sessionStorage`). `reserve="320px"` also sets a minimum, even on the first visit.')
				},
				insert: 'reserve',
				get detail() {
					return t('Reserves the height it had with data; reserve="320px" adds a minimum')
				},
			},
			{
				name: 'messages',
				attributes: ['bind:messages'],
				type: 'AwaitMessages',
				optional: true,
				get documentation() {
					return t('Texts of the default error notice (`error` and `retry`), without the `error` snippet, so you can translate them.')
				},
				insert: 'bind:messages="{ $1 }"',
				get detail() {
					return t('Texts of the default error notice: error and retry')
				},
			},
			{
				name: 'class',
				attributes: ['class', 'bind:class'],
				type: 'string',
				optional: true,
				get documentation() {
					return t('Classes of the container, a `<div>`.')
				},
				insert: 'class="$1"',
				get detail() {
					return t('Classes of the container <div>')
				},
			},
			{
				name: 'id',
				attributes: ['id', 'bind:id'],
				type: 'string',
				optional: true,
				get documentation() {
					return t('`id` of the container.')
				},
				insert: 'id="$1"',
				get detail() {
					return t('id of the container <div>')
				},
			},
		],
		snippets: [
			{
				name: 'default',
				parameters: 'refreshing: boolean',
				optional: false,
				get documentation() {
					return t('The content with data; `refreshing` is `true` during a reload, which keeps it.')
				},
			},
			{
				name: 'pending',
				parameters: '',
				optional: true,
				get documentation() {
					return t('The first load: a skeleton with the height of the content.')
				},
			},
			{
				name: 'error',
				parameters: 'error: Error, retry: () => void',
				optional: true,
				get documentation() {
					return t('A failure with no data: `error` and `retry`, which requests it again. Without it, a notice with `role="alert"` and a button.')
				},
			},
		],
		component: true,
		module: builtinComponentModules.MeekoAwait!.specifier,
		get summary() {
			return t('Zone of data that arrives after the first paint (`useApi` or `useRpcQuery` without `await`), a component that Meeko compiles and ships: it renders `pending` on the first load, `error` (with `retry`) if it fails and its content when there is data, which it keeps during reloads. With `reserve`, while waiting it takes the height it had with data, so the card does not jump. It sets `aria-busy` while loading.')
		},
		guide: 'https://meekojs.com/docs/framework#meekoawait',
		get completion() {
			return t('Data that arrives after the first paint, without jumps: <MeekoAwait for="items" reserve>')
		},
	},
	{
		name: 'MeekoBoundary',
		propsType: 'MeekoBoundaryProps',
		props: [
			{
				name: 'delay',
				attributes: ['delay', 'bind:delay'],
				type: 'number',
				optional: true,
				get documentation() {
					return t('Milliseconds to wait before rendering `pending`, so a fast load does not flash; 0 by default.')
				},
				insert: 'bind:delay="$1"',
				get detail() {
					return t('Milliseconds before the pending snippet appears')
				},
			},
			{
				name: 'messages',
				attributes: ['bind:messages'],
				type: 'BoundaryMessages',
				optional: true,
				get documentation() {
					return t('Texts of the default error notice (`error` and `retry`), without the `error` snippet, so you can translate them.')
				},
				insert: 'bind:messages="{ $1 }"',
				get detail() {
					return t('Texts of the default error notice: error and retry')
				},
			},
			{
				name: 'class',
				attributes: ['class', 'bind:class'],
				type: 'string',
				optional: true,
				get documentation() {
					return t('Classes of the container, a `<div>`.')
				},
				insert: 'class="$1"',
				get detail() {
					return t('Classes of the container <div>')
				},
			},
			{
				name: 'id',
				attributes: ['id', 'bind:id'],
				type: 'string',
				optional: true,
				get documentation() {
					return t('`id` of the container.')
				},
				insert: 'id="$1"',
				get detail() {
					return t('id of the container <div>')
				},
			},
		],
		snippets: [
			{
				name: 'default',
				parameters: 'ready: boolean',
				optional: false,
				get documentation() {
					return t('The content; `ready` is `false` while something inside loads or reloads.')
				},
			},
			{
				name: 'pending',
				parameters: '',
				optional: true,
				get documentation() {
					return t('The first load: a skeleton with the height of the content.')
				},
			},
			{
				name: 'error',
				parameters: 'error: Error, retry: () => void',
				optional: true,
				get documentation() {
					return t('A component inside that could not load: `error` and `retry`, which loads it again. Without it, a notice with `role="alert"` and a button.')
				},
			},
		],
		component: true,
		module: builtinComponentModules.MeekoBoundary!.specifier,
		get summary() {
			return t('Zone that waits for what its content loads, without naming it: components with `await useApi()` that mount late, `useApi` and `useRpcQuery` without `await` and what `useBoundary()` registers. It renders `pending` on the first load and `error` (with `retry`) if a component fails.')
		},
		guide: 'https://meekojs.com/docs/reference/meekoboundary',
		get completion() {
			return t('Waits for whatever its content loads: <MeekoBoundary>')
		},
	},
	{
		name: 'MeekoTeleport',
		propsType: 'MeekoTeleportProps',
		props: [
			{
				name: 'to',
				attributes: ['to', 'bind:to'],
				type: 'MeekoTeleportTarget',
				optional: false,
				get documentation() {
					return t('Target: `"body"`, at the end of `<body>`, or `"#id"`, inside the element with that `id`, after what it already has.')
				},
				insert: 'to="$1"',
				get detail() {
					return t('Target: "body" or the "#id" of an element in the document')
				},
				suggest: true,
			},
			{
				name: 'disabled',
				attributes: ['disabled', 'bind:disabled'],
				type: 'boolean',
				optional: true,
				get documentation() {
					return t('With `true`, the content renders in place, without moving; changing it moves the same nodes.')
				},
				insert: 'disabled',
				get detail() {
					return t('Renders the content in place, without moving it')
				},
			},
		],
		snippets: [
			{
				name: 'default',
				parameters: '',
				optional: true,
				get documentation() {
					return t('The content that renders at the target.')
				},
			},
		],
		get summary() {
			return t('Renders its content elsewhere in the document (`to="body"` or `to="#id"`) without taking it out of the component, which keeps its reactive scope, events, snippets, `provide`/`inject`, error handlers and `scoped` CSS. The server HTML already carries it at its target. With `disabled` it renders in place. An attribute it does not admit is the error `MEEK114`.')
		},
		guide: 'https://meekojs.com/docs/framework#meekoteleport',
		get completion() {
			return t('Content elsewhere in the document: <MeekoTeleport to="#toolbar">')
		},
	},
]

const byName = new Map(builtinTags.map((tag) => [tag.name, tag]))

/** The built-in tag with this name, if there is one. */
export function builtinTag(name: string): BuiltinTag | undefined {
	return byName.get(name)
}

/** The prop of a built-in tag that an attribute sets (`bind:params` → `params`), if any. */
export function builtinTagProp(tag: BuiltinTag, attribute: string): BuiltinTagProp | undefined {
	return tag.props.find((prop) => prop.attributes.includes(attribute))
}
