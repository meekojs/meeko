import { type PackageManager, packageManagerCommands } from '../package-managers'
import { starterAppFiles, type StarterFeatures } from './starter-app'

/** Optional packages of the starter, at the version published in npm that the project pins. */
export const starterPackages = {
	ui: { name: '@meekojs/ui', version: '5.7.0' },
	i18n: { name: '@meekojs/i18n', version: '2.7.1' },
} as const

/** `meeko.config.ts`: the modules of what the project asked for. */
function configFile({ ui, i18n }: StarterFeatures): string {
	const modules = [ui ? starterPackages.ui.name : '', i18n ? starterPackages.i18n.name : ''].filter(Boolean)
	const lines = [
		// With i18n, each language sets its own.
		...(i18n ? [] : ["\tdocument: { lang: 'en' },"]),
		...(modules.length ? [`\tmodules: [${modules.map((name) => `'${name}'`).join(', ')}],`] : []),
		...(ui ? ['\t// Light and dark, which UITheme changes.', '\ttheme: true,', ...(i18n ? [] : ['\t// The texts of the components: Spanish without it.', "\tui: { locale: 'en' },"])] : []),
		...(i18n
			? [
					'\t// English without a prefix and Spanish under /es, from the same pages. Every text is in app/locales.',
					'\ti18n: {',
					"\t\tdefaultLocale: 'en',",
					"\t\tcatalogs: { en: { common: 'app/locales/en/common.json' }, es: { common: 'app/locales/es/common.json' } },",
					'\t},',
				]
			: []),
		'\t// CSP, nosniff, Referrer-Policy and the other security headers in production.',
		"\tserver: { adapter: 'node', secureDefaults: true },",
	]
	return `import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
${lines.join('\n')}
})
`
}

/** The rules of the agent guide for what the project asked for. */
function featureRules({ ui, i18n }: StarterFeatures): string {
	const rules = [
		ui ? '- Build the screens with the `UI*` components of `@meekojs/ui`, which need no import. Look for one in `node_modules/@meekojs/ui/catalog.json` before you write your own.\n' : '',
		i18n ? "- Every visible text is a message of `app/locales/`, with the same keys in every language: `t('key')` of `useI18n()`.\n" : '',
	]
	return rules.join('')
}

/** A test of the Spanish pages, for a project with i18n. */
const spanishTest = `
test('the home page is also served in Spanish', async () => {
	await using app = await startApp()

	const response = await fetch(new URL('/es', app.origin))

	assert.match(await response.text(), /<html[^>]* lang="es"[^]*Tu aplicación está funcionando/)
})
`

/** What the texts of the template depend on. */
export interface StarterOptions extends StarterFeatures {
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
export function starterFiles({ name, manager, ...features }: StarterOptions): Readonly<Record<string, string>> {
	const { install, lockfile, run } = packageManagerCommands(manager)
	const { i18n } = features
	return {
		'.env.example': `# Copy to .env (ignored by git). meeko dev, build, start, preview and check read .env;
# a variable already set in the environment wins. Every variable Meeko reads starts with MEEKO_.

# Port and address of dev, start and preview (default 127.0.0.1:4173). PORT also works.
# MEEKO_PORT=4173
# MEEKO_HOST=127.0.0.1

# Production: the exact public HTTPS origin behind your proxy, for the Origin checks.
# MEEKO_PUBLIC_ORIGIN=https://example.com
# Several at once, such as a subdomain per customer: any other host is refused with 421.
# MEEKO_PUBLIC_ORIGINS=https://example.com,https://*.example.com

# Production sessions, once server/runtime.ts turns them on: Redis (add the redis package).
# Development uses memory.
# MEEKO_REDIS_URL=rediss://user:password@redis.example.com:6380
# MEEKO_SESSION_TTL=7d
# MEEKO_SESSION_IDLE=30m
# MEEKO_SESSION_SAMESITE=Lax

# Number of proxies in front of the server whose X-Forwarded-* can be trusted: the client's address for
# rateLimit and, with MEEKO_PUBLIC_ORIGINS, the public scheme and, if the proxy replaces Host, the host.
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
${featureRules(features)}- Every API route declares \`auth\` and validates its input with a schema from \`shared/schemas\`.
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
${i18n ? '  locales/             the texts, one folder per language: English at / and Spanish at /es\n' : ''}  pages/               one file per route: pages/about.meeko is /about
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
		...starterAppFiles(features),
		'meeko.config.ts': configFile(features),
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
${i18n ? spanishTest : ''}`,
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
