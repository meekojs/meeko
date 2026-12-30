import { type StarterMessage, starterMessages } from './starter-messages'

/** What the project asked for besides the base. */
export interface StarterFeatures {
	/** Builds the screens with `@meekojs/ui`. */
	readonly ui?: boolean | undefined
	/** Serves the app in English and, under `/es`, in Spanish, with `@meekojs/i18n`. */
	readonly i18n?: boolean | undefined
}

/** How a visible text is written: as it is, or as a message of the catalogs with i18n. */
function texts(i18n: boolean) {
	const literal = (key: StarterMessage): string => starterMessages.en[key]
	return {
		/** In a template. `values` are the expressions of the parameters of the message. */
		say(key: StarterMessage, values: Readonly<Record<string, string>> = {}): string {
			const params = Object.entries(values)
			if (i18n) return `{t('${key}'${params.length ? `, { ${params.map(([name, value]) => `${name}: ${value}`).join(', ')} }` : ''})}`
			return params.reduce((text, [name, value]) => text.replace(`{${name}}`, `{${value}}`), literal(key))
		},
		/** An attribute of a template. */
		attribute: (name: string, key: StarterMessage): string => (i18n ? `bind:${name}="t('${key}')"` : `${name}="${literal(key)}"`),
		/** An expression of a script. */
		code: (key: StarterMessage): string => (i18n ? `t('${key}')` : `'${literal(key)}'`),
	}
}

type Texts = ReturnType<typeof texts>

/** The languages of this page, for a layout with i18n. */
const languagesScript = `<script lang="ts">
	const i18n = useI18n()
	const languages = computed(() => i18n.pageLocales().map((code) => ({ code, label: i18n.localeName(code), href: i18n.switchLocalePath(code) })))
</script>

`

function appShell({ code }: Texts, { ui, i18n }: StarterFeatures): string {
	const outlet = ui ? `<UIApp>\n\t\t<MeekoOutlet />\n\t</UIApp>` : '<MeekoOutlet />'
	return `<script lang="ts">
${i18n ? '\tconst { t } = useI18n()\n\n' : ''}	// Every page starts from this head; a page replaces what it declares in its own.
	useSeoMeta({ title: ${code('appName')}, description: ${code('appDescription')} })
	useHead({ link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }] })
</script>

<template>
	${outlet}
</template>
`
}

function counter({ say }: Texts, { ui, i18n }: StarterFeatures): string {
	const open = ui
		? '<UIButton on:click="() => count.value++">'
		: `<button
		type="button"
		on:click="() => count.value++"
	>`
	return `<script lang="ts">
${i18n ? '\tconst { t } = useI18n()\n' : ''}	const count = signal(0)
</script>

<template>
	${open}
		${say('count', { count: 'count.value' })}
	</${ui ? 'UIButton' : 'button'}>
</template>
`
}

function errorPage({ say, code }: Texts, { ui, i18n }: StarterFeatures): string {
	const script = `<script lang="ts">
${i18n ? '\tconst { localePath, t } = useI18n()\n' : ''}	const props = defineProps<{ status: number; message: string }>()

	const title = computed(() => (props.status === 404 ? ${code('notFound')} : ${code('wentWrong')}))

	useHead(() => ({ title: title.value }))
</script>
`
	if (ui) {
		const help = `props.status === 404 ? ${code('notFoundHelp')} : ${code('retryHelp')}`
		return `${script}
<template>
	<UIPage width="narrow">
		<UIPageHeader
			bind:title="title.value"
			bind:description="${help}"
		>
			<snippet name="mark">
				<UIBadge>${say('errorStatus', { status: 'props.status' })}</UIBadge>
			</snippet>
		</UIPageHeader>
		<div>
			<UIButton ${i18n ? `bind:href="localePath('/')"` : 'href="/"'}>${say('home')}</UIButton>
		</div>
	</UIPage>
</template>
`
	}
	return `${script}
<template>
	<section>
		<p class="status">${say('errorStatus', { status: 'props.status' })}</p>
		<h1>{title.value}</h1>
		<p if="props.status === 404">${say('notFoundHelp')}</p>
		<p else>${say('retryHelp')}</p>
		<p><MeekoLink to="/">${say('home')}</MeekoLink></p>
	</section>
</template>

<style scoped>
	.status {
		margin: 0;
		color: var(--muted);
	}
</style>
`
}

function layout({ say, attribute }: Texts, { ui, i18n }: StarterFeatures): string {
	if (ui) {
		const switcher = i18n
			? `			<UILocaleSwitcher
				bind:current="i18n.locale"
				bind:label="i18n.t('language')"
				bind:locales="languages.value"
			/>
`
			: ''
		return `${i18n ? languagesScript : ''}<template>
	<UINavbar ${i18n ? `bind:title="i18n.t('appName')"` : attribute('title', 'appName')}>
		<snippet name="actions">
${switcher}			<UITheme />
		</snippet>
	</UINavbar>
	<MeekoOutlet />
</template>
`
	}
	const brand = `<MeekoLink to="/">${i18n ? "{i18n.t('appName')}" : say('appName')}</MeekoLink>`
	const header = i18n
		? `<header>
			${brand}
			<nav
				if="languages.value.length > 1"
				bind:aria-label="i18n.t('language')"
			>
				<a
					each:of="languages.value"
					each:as="language"
					each:key="language.code"
					bind:href="language.href"
					bind:hreflang="language.code"
					bind:lang="language.code"
					bind:aria-current="language.code === i18n.locale ? 'true' : undefined"
				>
					{language.label}
				</a>
			</nav>
		</header>`
		: `<header>${brand}</header>`
	const languageStyles = i18n
		? `
	header,
	nav {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}

	nav a[aria-current] {
		text-decoration: underline;
	}
`
		: ''
	return `${i18n ? languagesScript : ''}<template>
	<div class="layout">
		${header}
		<main><MeekoOutlet /></main>
	</div>
</template>

<style scoped>
	.layout {
		max-width: 44rem;
		margin-inline: auto;
		padding: 1.5rem 1.25rem 4rem;
	}

	header {
		margin-bottom: clamp(3rem, 10vh, 6rem);
	}

	header a {
		color: inherit;
		font-weight: 600;
		text-decoration: none;
	}
${languageStyles}</style>
`
}

/** The home page: what it does is the same with and without UI. */
function homeScript({ code }: Texts, { i18n }: StarterFeatures): string {
	const replied = i18n ? "t('repliedAt', { time: date(new Date(hello.time), { timeStyle: 'medium' }) })" : '`${hello.message} at ${new Date(hello.time).toLocaleTimeString()}`'
	return `<script server lang="ts">
	// Rendered to HTML once, by the build. Without this option, the server renders it on every request.
	export const route = definePage({ render: 'prerender' })
</script>

<script lang="ts">
${i18n ? '\tconst { date, t } = useI18n()\n' : ''}	const reply = signal('')
	const pending = signal(false)

	async function askServer() {
		pending.value = true
		try {
			const response = await api.hello.get()
			const hello = (await response.json()) as Hello
			reply.value = ${replied}
		} catch {
			reply.value = ${code('noReply')}
		} finally {
			pending.value = false
		}
	}
</script>
`
}

function plainHome(text: Texts, features: StarterFeatures): string {
	const { say, attribute } = text
	return `${homeScript(text, features)}
<template>
	<h1>${say('runningTitle')}</h1>
	<p class="lead">${features.i18n ? say('editPage') : 'Edit <code>app/pages/index.meeko</code> and save to see the change here.'}</p>

	<section class="example">
		<div>
			<h2>${say('stateTitle')}</h2>
			<p>${say('stateText')}</p>
			<code>app/components/Counter.meeko</code>
		</div>
		<Counter />
	</section>

	<section class="example">
		<div>
			<h2>${say('serverTitle')}</h2>
			<p>${say('serverText')}</p>
			<code>server/api/hello.get.ts</code>
		</div>
		<div class="action">
			<button
				type="button"
				bind:disabled="pending.value"
				on:click="askServer"
			>
				${say('ask')}
			</button>
			<p
				class="reply"
				role="status"
			>
				{reply.value}
			</p>
		</div>
	</section>

	<p class="next">
		${say('next')} <a ${attribute('href', 'docsUrl')}>${say('readDocs')}</a> ${say('or')} <a ${attribute('href', 'uiUrl')}>${say('addComponents')}</a>.
	</p>
</template>

<style scoped>
	.lead {
		margin-bottom: 3rem;
		color: var(--muted);
		font-size: 1.125rem;
	}

	.example {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 11rem;
		align-items: start;
		gap: 1rem 2rem;
		border-top: 1px solid var(--line);
		padding-block: 1.5rem;
	}

	.example p {
		margin-block: 0.25rem 0.5rem;
		color: var(--muted);
	}

	.action {
		display: grid;
	}

	/* The reply has its place from the start, so nothing moves when it arrives. */
	.example .reply {
		min-height: 3em;
		margin-block: 0.5rem 0;
		font-size: 0.875rem;
	}

	.next {
		margin: 0;
		border-top: 1px solid var(--line);
		padding-top: 1.5rem;
	}

	@media (max-width: 36rem) {
		.example {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
`
}

function uiHome(text: Texts, features: StarterFeatures): string {
	const { say, attribute } = text
	return `${homeScript(text, features)}
<template>
	<UIPage width="narrow">
		<UIPageHeader
			${attribute('title', 'runningTitle')}
			${attribute('description', 'editPage')}
		/>

		<UICard
			${attribute('title', 'stateTitle')}
			${attribute('description', 'stateText')}
		>
			<div class="example">
				<Counter />
				<code>app/components/Counter.meeko</code>
			</div>
		</UICard>

		<UICard
			${attribute('title', 'serverTitle')}
			${attribute('description', 'serverText')}
		>
			<div class="example">
				<UIButton
					variant="inverted"
					bind:loading="pending.value"
					on:click="askServer"
				>
					${say('ask')}
				</UIButton>
				<p
					class="reply"
					role="status"
				>
					{reply.value}
				</p>
				<code>server/api/hello.get.ts</code>
			</div>
		</UICard>

		<p>
			${say('next')} <a ${attribute('href', 'docsUrl')}>${say('readDocs')}</a> ${say('or')} <a ${attribute('href', 'uiUrl')}>${say('seeComponents')}</a>.
		</p>
	</UIPage>
</template>

<style scoped>
	.example {
		display: grid;
		justify-items: start;
		gap: calc(var(--spacing) * 3);
	}

	/* The reply has its place from the start, so nothing moves when it arrives. */
	.reply {
		min-height: 1.5em;
		margin: 0;
	}

	code {
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}
</style>
`
}

const plainStyles = `/* Global styles, loaded on every page. The styles of a component go in its own <style scoped>. */
:root {
	color-scheme: light dark;
	--background: light-dark(#ffffff, #131316);
	--text: light-dark(#1b1b1f, #ededf0);
	--muted: light-dark(#5c5c66, #a5a5b0);
	--line: light-dark(#e3e3e8, #2c2c33);
	--accent: light-dark(#5b3df5, #a897ff);
	--on-accent: light-dark(#ffffff, #131316);
	background: var(--background);
	color: var(--text);
	font: 100%/1.6 system-ui, sans-serif;
}

*,
::before,
::after {
	box-sizing: border-box;
}

body {
	margin: 0;
}

h1 {
	margin: 0 0 0.5rem;
	font-size: clamp(2rem, 6vw, 2.75rem);
	line-height: 1.15;
	letter-spacing: -0.02em;
	text-wrap: balance;
}

h2 {
	margin: 0;
	font-size: 1.125rem;
}

a {
	color: var(--accent);
	text-underline-offset: 0.2em;
}

code {
	font-family: ui-monospace, monospace;
	font-size: 0.875em;
	overflow-wrap: anywhere;
}

button {
	min-height: 2.75rem;
	cursor: pointer;
	border: 0;
	border-radius: 0.5rem;
	background: var(--accent);
	padding: 0.5rem 1rem;
	color: var(--on-accent);
	font: inherit;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}

button:hover {
	background: color-mix(in oklab, var(--accent), var(--text) 15%);
}

button:disabled {
	cursor: progress;
	opacity: 0.6;
}

:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: 3px;
}
`

/** With UI, its sheet styles the elements: a rule here would win over every component. */
const uiStyles = `/* Global styles, loaded on every page. The styles of a component go in its own <style scoped>.
 * A rule here wins over the ones of @meekojs/ui. Its look is changed with its CSS variables, listed
 * in node_modules/@meekojs/ui/DESIGN.md:
 * :root { --color-border: light-dark(#e3e3e8, #2c2c33); } */
`

/** The files of `app/` of the starter, by path. */
export function starterAppFiles(features: StarterFeatures): Readonly<Record<string, string>> {
	const text = texts(features.i18n === true)
	const catalogs = features.i18n ? Object.entries(starterMessages).map(([locale, messages]) => [`app/locales/${locale}/common.json`, `${JSON.stringify(messages, null, '\t')}\n`]) : []
	return {
		'app/app.meeko': appShell(text, features),
		'app/components/Counter.meeko': counter(text, features),
		'app/error.meeko': errorPage(text, features),
		'app/layouts/default.meeko': layout(text, features),
		'app/pages/index.meeko': (features.ui ? uiHome : plainHome)(text, features),
		'app/styles/main.css': features.ui ? uiStyles : plainStyles,
		...Object.fromEntries(catalogs),
	}
}
