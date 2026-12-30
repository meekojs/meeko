import { type PackageManager, packageManagerCommands } from '../package-managers'

/** What the texts of the template depend on. */
export interface StarterOptions {
	/** Name of the project, as in its `package.json`. */
	readonly name: string
	readonly manager: PackageManager
}

/** The sentence of the README about the wait of the managers that `writeSupplyChainFiles` configures. */
const delayNotes: Partial<Record<PackageManager['name'], string>> = {
	pnpm: '`pnpm-workspace.yaml` makes pnpm wait 3 days before it installs a new version. ',
	bun: '`bunfig.toml` makes Bun wait 3 days before it installs a new version. ',
}

/**
 * Files of the project that `meeko init-framework` and `create-meeko` write, by path. They are text and not a
 * folder because `create-meeko` ships as one file. `package.json` and the supply-chain files are written apart.
 */
export function starterFiles({ name, manager }: StarterOptions): Readonly<Record<string, string>> {
	const { install, lockfile, run } = packageManagerCommands(manager)
	return {
		'.env.example': `# Copy to .env (ignored by git). meeko dev, build, start, preview and check read .env;
# a variable already set in the environment wins. Every variable Meeko reads starts with MEEKO_.

# Port and address of dev, start and preview (default 127.0.0.1:4173). PORT also works.
# MEEKO_PORT=4173
# MEEKO_HOST=127.0.0.1

# Production: the exact public HTTPS origin behind your proxy, for the Origin checks.
# MEEKO_PUBLIC_ORIGIN=https://example.com

# Production sessions, once server/runtime.ts turns them on: Redis (add the redis package).
# Development uses memory.
# MEEKO_REDIS_URL=rediss://user:password@redis.example.com:6380
# MEEKO_SESSION_TTL=7d
# MEEKO_SESSION_IDLE=30m
# MEEKO_SESSION_SAMESITE=Lax

# Number of proxies in front of the server whose X-Forwarded-For can be trusted, for rateLimit.
# MEEKO_TRUST_PROXY=1
# Behind Cloudflare Tunnel, cloudflare reads CF-Connecting-IP when the proxies are in these networks.
# MEEKO_TRUST_PROXY=cloudflare
# MEEKO_TRUSTED_PROXIES=127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, ::1/128, fc00::/7
`,
		'.gitignore': `node_modules/
.meeko/
.env
`,
		'AGENTS.md': `# Agent guide

A full-stack app made with Meeko (\`@meekojs/meeko\`): \`.meeko\` components, file routes, SSR and signals. The structure is in [README.md](README.md).

## Before you write code

- Meeko is not Vue, Svelte or React: their syntax can compile without an error into the wrong output. Look its API up; do not write it from memory.
- The guides are in the MCP server \`https://meekojs.com/api/mcp\`: start with \`read_guide({ name: 'SKILL' })\`. Without it, read https://meekojs.com/en/docs and the \`.d.ts\` files of \`node_modules/@meekojs/meeko/dist\`.
- \`node_modules/@meekojs/meeko/catalog.json\` lists what the package already solves. Look there before you write something generic or add a dependency.

## Rules

- \`server/\` never reaches the browser; \`shared/\` does. Secrets come from \`process.env\`, in \`server/\` only.
- Every API route declares \`auth\` and validates its input with a schema from \`shared/schemas\`.
- Do not edit \`.meeko/\`: it is generated.

## Commands

- \`${run('dev')}\`: development server.
- \`${run('check')}\`: components and types. Run it after every change.
- \`${run('test')}\`: builds the app and runs \`tests/\`.
`,
		'README.md': `# ${name}

A full-stack app made with [Meeko](https://meekojs.com). It needs Node 24 or later.

\`\`\`sh
${install}
${run('dev')}
\`\`\`

| Command | What it does |
| --- | --- |
| \`${run('dev')}\` | Starts the development server at http://localhost:4173 |
| \`${run('check')}\` | Checks the components and the types |
| \`${run('test')}\` | Builds the app and runs \`tests/\` against it |
| \`${run('build')}\` | Builds the app for production |
| \`${run('preview')}\` | Runs the build on this computer |
| \`${run('start')}\` | Runs the build in production |

## Structure

\`\`\`text
app/
  app.meeko            the shell of every page: title, description and icon
  error.meeko          the page for a 404 or an error
  components/          components, available everywhere without importing them
  layouts/             what surrounds a page; default.meeko is the usual one
  pages/               one file per route: pages/about.meeko is /about
  styles/main.css      global styles
server/
  api/                 API routes: api/hello.get.ts answers GET /api/hello
  runtime.ts           sessions and services
shared/                types and schemas that the app and the server use
tests/                 tests, run with node --test
public/                files served as they are
meeko.config.ts        configuration
\`\`\`

\`.meeko/\` is generated: do not edit it or commit it.

## Production

The build in \`.meeko/output/node\` runs without the sources. \`.env.example\` lists the variables that configure it. The app starts without sessions; \`server/runtime.ts\` explains how to turn them on.

## Dependencies

${delayNotes[manager.name] ?? ''}\`.github/dependabot.yml\` groups the updates of \`@meekojs/*\`, and \`.github/workflows/supply-chain.yml\` looks for known vulnerabilities. Commit \`${lockfile}\`: the workflow needs it.
`,
		'app/app.meeko': `<script lang="ts">
	// Every page starts from this head; a page replaces what it declares in its own.
	useSeoMeta({ title: 'Meeko app', description: 'A full-stack app made with Meeko.' })
	useHead({ link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }] })
</script>

<template>
	<MeekoOutlet />
</template>
`,
		'app/components/Counter.meeko': `<script lang="ts">
	const count = signal(0)
</script>

<template>
	<button
		type="button"
		on:click="() => count.value++"
	>
		Count: {count.value}
	</button>
</template>
`,
		'app/error.meeko': `<script lang="ts">
	const props = defineProps<{ status: number; message: string }>()

	const title = computed(() => (props.status === 404 ? 'Page not found' : 'Something went wrong'))

	useHead(() => ({ title: title.value }))
</script>

<template>
	<section>
		<p class="status">Error {props.status}</p>
		<h1>{title.value}</h1>
		<p if="props.status === 404">The address may be wrong, or the page may have moved.</p>
		<p else>Try again in a moment.</p>
		<p><MeekoLink to="/">Back to the home page</MeekoLink></p>
	</section>
</template>

<style scoped>
	.status {
		margin: 0;
		color: var(--muted);
	}
</style>
`,
		'app/layouts/default.meeko': `<template>
	<div class="layout">
		<header><MeekoLink to="/">Meeko app</MeekoLink></header>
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
</style>
`,
		'app/pages/index.meeko': `<script server lang="ts">
	// Rendered to HTML once, by the build. Without this option, the server renders it on every request.
	export const route = definePage({ render: 'prerender' })
</script>

<script lang="ts">
	const reply = signal('')
	const pending = signal(false)

	async function askServer() {
		pending.value = true
		try {
			const response = await api.hello.get()
			const hello = (await response.json()) as Hello
			reply.value = \`\${hello.message} at \${new Date(hello.time).toLocaleTimeString()}\`
		} catch {
			reply.value = 'The server did not answer. Try again.'
		} finally {
			pending.value = false
		}
	}
</script>

<template>
	<h1>Your app is running</h1>
	<p class="lead">Edit <code>app/pages/index.meeko</code> and save to see the change here.</p>

	<section class="example">
		<div>
			<h2>State in the browser</h2>
			<p>Only the text that reads the signal changes.</p>
			<code>app/components/Counter.meeko</code>
		</div>
		<Counter />
	</section>

	<section class="example">
		<div>
			<h2>Code on the server</h2>
			<p>The button calls an API route. Its code never reaches the browser.</p>
			<code>server/api/hello.get.ts</code>
		</div>
		<div class="action">
			<button
				type="button"
				bind:disabled="pending.value"
				on:click="askServer"
			>
				Ask the server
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
		Next: <a href="https://meekojs.com/en/docs">read the documentation</a> or <a href="https://ui.meekojs.com/en">add ready-made components</a>.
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
`,
		'app/styles/main.css': `/* Global styles, loaded on every page. The styles of a component go in its own <style scoped>. */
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
`,
		'meeko.config.ts': `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	document: { lang: 'en' },
	// CSP, nosniff, Referrer-Policy and the other security headers in production.
	server: { adapter: 'node', secureDefaults: true },
})
`,
		'public/favicon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5b3df5"/><path d="M8 23V10l8 8 8-8v13" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
`,
		'server/api/hello.get.ts': `// GET /api/hello. In the app, call it with api.hello.get().
export default defineApiRoute({
	// Anyone can call it. Use 'required' to ask for a session.
	auth: 'public',
	contentType: 'response',
	handler: () => {
		const hello: Hello = { message: 'Hello from the server', time: new Date().toISOString() }
		return Response.json(hello)
	},
})
`,
		'server/runtime.ts': `// The app has no accounts yet, so it starts without a session store. When you add them, remove
// \`sessions: false\`: development keeps sessions in memory and production needs MEEKO_REDIS_URL.
export default defineServerRuntime(() => ({ sessions: false }))
`,
		'shared/types/hello.ts': `/** What GET /api/hello answers. The server writes it and the page reads it. */
export interface Hello {
	message: string
	/** When the server answered, in ISO 8601. */
	time: string
}
`,
		'tests/hello.test.ts': `import { startApp } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Hello } from '#shared/types/hello'

test('GET /api/hello greets', async () => {
	await using app = await startApp()

	const response = await fetch(new URL('/api/hello', app.origin))
	const hello = (await response.json()) as Hello

	assert.equal(response.status, 200)
	assert.equal(hello.message, 'Hello from the server')
})
`,
		'tsconfig.json': `{
	"compilerOptions": {
		"target": "ES2022",
		"module": "ESNext",
		"moduleResolution": "Bundler",
		"lib": ["ES2024", "DOM"],
		"types": ["node", "vite/client"],
		"strict": true,
		"noEmit": true,
		"allowArbitraryExtensions": true,
		"skipLibCheck": true
	},
	"files": [],
	"references": [
		{ "path": "./.meeko/tsconfig.app.json" },
		{ "path": "./.meeko/tsconfig.server.json" },
		{ "path": "./.meeko/tsconfig.shared.json" },
		{ "path": "./.meeko/tsconfig.config.json" },
		{ "path": "./.meeko/tsconfig.tests.json" }
	]
}
`,
	}
}
