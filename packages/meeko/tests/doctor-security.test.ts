import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'

import type { SecurityFinding } from '../src/framework/doctor-security.ts'

import { auditProjectSecurity, formatSecurityReport } from '../src/framework/doctor-security.ts'
import { writeProjectFiles } from './helpers/temp-project.ts'

// Fake credentials are assembled at run time, so the repository holds no string that a secret
// scanner (or GitHub push protection) would take for a real one.
const githubToken = 'gh' + 'p_' + 'A1b2C3d4'.repeat(5)
const stripeKey = 'sk' + '_live_' + 'x9Y8z7W6'.repeat(4)
const envSecret = 'env-value-' + 'q7'.repeat(10)

/** A project with every check passing: each case adds or replaces files to break one. */
const hardened: Readonly<Record<string, string>> = {
	'package.json': '{"type":"module"}',
	'.gitignore': 'node_modules/\n.meeko/\n.env\n',
	'.env': `SESSION_SECRET=${envSecret}\nMEEKO_PORT=4173\n`,
	'meeko.config.ts': 'import { writeFileSync } from "node:fs"\nwriteFileSync("executed", "bad")\nexport default defineMeekoConfig({ server: { adapter: "node", secureDefaults: true } })\n',
	'server/api/notes.get.ts': 'export default defineApiRoute({ auth: "required", handler: () => [] })\n',
	'server/api/contact.post.ts': 'export default defineApiRoute({ auth: "public", rateLimit: { limit: 5, window: "1m" }, handler: () => ({}) })\n',
	'server/api/health.get.ts': 'export default defineApiRoute({ auth: "public", handler: () => "ok" })\n',
	'server/rpc/theme.ts': 'export default defineRpc({ auth: "required", handler: ({ context }) => context.cookies.set("theme", "dark", { maxAge: 60 }) })\n',
	'app/pages/index.meeko': '<script server>\nconst key = process.env.SESSION_SECRET\n</script>\n<script lang="ts">\nconst intro = "<b>Hola</b>"\n</script>\n<template><p html="intro"></p><div html="sanitizeHtml(props.body)"></div></template>\n',
	'app/lib/flags.ts': 'export const debug = import.meta.env.DEV\nexport const production = process.env.NODE_ENV === "production"\n',
	'.meeko/output/client/assets/app.js': 'console.log("hola")\n',
}

/** Writes `files` over the hardened project in a fresh Git repository and audits it. */
async function audit(t: TestContext, files: Readonly<Record<string, string>> = {}, options: { readonly git?: boolean; readonly track?: readonly string[] } = {}) {
	const root = await mkdtemp(join(tmpdir(), 'meeko-doctor-security-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	await writeProjectFiles(root, { ...hardened, ...files })
	if (options.git !== false) {
		execFileSync('git', ['init', '--quiet'], { cwd: root })
		if (options.track?.length) execFileSync('git', ['add', '--force', ...options.track], { cwd: root })
	}
	return { root, report: await auditProjectSecurity(root) }
}

const summary = (findings: readonly SecurityFinding[]) => findings.map((finding) => `${finding.id}:${finding.severity}`).sort()

test('a hardened project passes without running its configuration', async (t) => {
	const { root, report } = await audit(t)
	assert.deepEqual(report.findings, [])
	assert.equal(report.ok, true)
	assert.equal(report.schemaVersion, 1)
	assert.equal(existsSync(join(root, 'executed')), false)
})

test('each insecure setting is reported with its severity', async (t) => {
	const cases: readonly { name: string; files?: Record<string, string>; track?: string[]; expected: string[] }[] = [
		{ name: 'route without auth', files: { 'server/api/notes.get.ts': 'export default defineApiRoute({ handler: () => [] })\n' }, expected: ['route-auth:medium'] },
		{ name: 'public mutation without rateLimit', files: { 'server/api/contact.post.ts': 'export default defineApiRoute({ auth: "public", handler: () => ({}) })\n' }, expected: ['route-rate-limit:low'] },
		{ name: 'public mutation with publicRateLimit on', files: { 'server/api/contact.post.ts': 'export default defineApiRoute({ auth: "public", handler: () => ({}) })\n', 'server/runtime.ts': 'export default defineServerRuntime(() => ({ publicRateLimit: true }))\n' }, expected: [] },
		{ name: 'public mutation with publicRateLimit with a limit', files: { 'server/api/contact.post.ts': 'export default defineApiRoute({ auth: "public", handler: () => ({}) })\n', 'server/runtime.ts': 'export default defineServerRuntime(() => ({ publicRateLimit: { limit: 30, window: "1m" } }))\n' }, expected: [] },
		{ name: 'public mutation with publicRateLimit off', files: { 'server/api/contact.post.ts': 'export default defineApiRoute({ auth: "public", handler: () => ({}) })\n', 'server/runtime.ts': 'export default defineServerRuntime(() => ({ publicRateLimit: false }))\n' }, expected: ['route-rate-limit:low'] },
		{ name: 'public mutation with rateLimit: false on purpose', files: { 'server/api/contact.post.ts': 'export default defineApiRoute({ auth: "public", rateLimit: false, handler: () => ({}) })\n' }, expected: [] },
		{ name: 'secureDefaults off and no policy', files: { 'meeko.config.ts': 'export default defineMeekoConfig({ server: { secureDefaults: false } })\n' }, expected: ['csp:medium', 'headers:medium'] },
		{ name: 'no configuration at all', files: { 'meeko.config.ts': '' }, expected: ['csp:medium', 'headers:medium'] },
		{ name: 'secureDefaults without its policy', files: { 'meeko.config.ts': 'export default defineMeekoConfig({ server: { secureDefaults: true, contentSecurityPolicy: false } })\n' }, expected: ['csp:medium'] },
		{ name: 'own policy and headers without secureDefaults', files: { 'meeko.config.ts': 'export default defineMeekoConfig({ server: { contentSecurityPolicy: { "default-src": ["\'self\'"] }, headers: { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } } })\n' }, expected: [] },
		{ name: 'configuration that only running it tells', files: { 'meeko.config.ts': 'export default defineMeekoConfig({ server: serverOptions() })\n' }, expected: ['config:low'] },
		{ name: 'versioned .env', track: ['.env'], expected: ['env-versioned:high'] },
		{ name: '.env outside .gitignore', files: { '.gitignore': 'node_modules/\n' }, expected: ['env-not-ignored:medium'] },
		{ name: 'secret in the sources', files: { 'server/lib/billing.ts': `export const stripe = "${stripeKey}"\n` }, expected: ['secret-source:high'] },
		{ name: 'token in the client bundle', files: { '.meeko/output/client/assets/app.js': `const t="${githubToken}"\n` }, expected: ['secret-bundle:high'] },
		{ name: '.env secret in the client bundle', files: { '.meeko/output/client/assets/app.js': `const s="${envSecret}"\n` }, expected: ['secret-bundle:high'] },
		{ name: 'published source map', files: { '.meeko/output/client/assets/app.js.map': '{"version":3}' }, expected: ['source-map:medium'] },
		{ name: 'secret-looking VITE_ variable in client code', files: { 'app/lib/pay.ts': 'export const key = import.meta.env.VITE_STRIPE_SECRET\n' }, expected: ['client-env:high'] },
		{ name: 'process.env in client code', files: { 'app/lib/api.ts': 'export const token = process.env.API_TOKEN\n' }, expected: ['client-env:medium'] },
		{ name: 'html with data', files: { 'app/pages/post.meeko': '<template><article html="props.data.body"></article></template>\n' }, expected: ['html-binding:medium'] },
		{ name: 'cookie without Secure', files: { 'server/rpc/theme.ts': 'export default defineRpc({ auth: "required", handler: ({ context }) => context.cookies.set("t", "v", { secure: false }) })\n' }, expected: ['cookie:medium'] },
		{ name: 'cookie readable by scripts', files: { 'server/rpc/theme.ts': 'export default defineRpc({ auth: "required", handler: ({ context }) => context.cookies.set("t", "v", { httpOnly: false }) })\n' }, expected: ['cookie:low'] },
		{ name: 'raw Set-Cookie without attributes', files: { 'server/middleware/legacy.ts': 'export default defineServerMiddleware(async (request, next) => { const response = await next(request); response.headers.append("Set-Cookie", "sid=1; Path=/"); return response })\n' }, expected: ['cookie:medium'] },
		{ name: 'proxy without MEEKO_TRUST_PROXY', files: { Caddyfile: 'example.com {\n\treverse_proxy app:4173\n}\n' }, expected: ['trust-proxy:low'] },
		{ name: 'MEEKO_TRUST_PROXY without a proxy', files: { Dockerfile: 'FROM node:24\nENV MEEKO_TRUST_PROXY=1\n' }, expected: ['trust-proxy:low'] },
		{ name: 'proxy with MEEKO_TRUST_PROXY', files: { Caddyfile: 'example.com {\n\treverse_proxy app:4173\n}\n', Dockerfile: 'FROM node:24\nENV MEEKO_TRUST_PROXY=1\n' }, expected: [] },
	]
	for (const { name, files, track, expected } of cases) {
		const { report } = await audit(t, files, { ...(track ? { track } : {}) })
		assert.deepEqual(summary(report.findings), expected, name)
		assert.equal(report.ok, !expected.some((item) => /:(?:high|medium)$/.test(item)), name)
		for (const finding of report.findings) assert.ok(finding.message && finding.fix, name)
	}
})

test('a finding names the file and line, and never the secret it found', async (t) => {
	const { report } = await audit(t, {
		'server/api/notes.get.ts': '// notes\nexport default defineApiRoute({ handler: () => [] })\n',
		'server/lib/billing.ts': `\n\nexport const stripe = "${stripeKey}"\n`,
		'.meeko/output/client/assets/app.js': `const s="${envSecret}"\n`,
	})
	const byId = (id: string) => report.findings.find((finding) => finding.id === id)!
	assert.deepEqual([byId('route-auth').file, byId('route-auth').line, byId('route-auth').code], ['server/api/notes.get.ts', 2, 'MEEK157'])
	assert.deepEqual([byId('secret-source').file, byId('secret-source').line], ['server/lib/billing.ts', 3])
	assert.equal(byId('secret-bundle').file, '.meeko/output/client/assets/app.js')
	assert.match(byId('secret-bundle').message, /SESSION_SECRET/)
	const output = JSON.stringify(report) + formatSecurityReport(report)
	for (const secret of [stripeKey, envSecret]) assert.equal(output.includes(secret), false)
})

test('without Git or a build, the checks that need them are skipped and said so', async (t) => {
	const { report } = await audit(t, { '.meeko/output/client/assets/app.js': '' }, { git: false })
	const root = await mkdtemp(join(tmpdir(), 'meeko-doctor-security-empty-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	const empty = await auditProjectSecurity(root)
	assert.ok(report.skipped.some((reason) => /Git/.test(reason)))
	assert.ok(empty.skipped.some((reason) => /meeko build/.test(reason)))
})

test('without meeko.config the server checks of Meeko Framework are skipped and said so', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-doctor-security-noconfig-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	const { 'meeko.config.ts': _config, ...withoutConfig } = hardened
	await writeProjectFiles(root, withoutConfig)
	execFileSync('git', ['init', '--quiet'], { cwd: root })
	const report = await auditProjectSecurity(root)
	assert.deepEqual(summary(report.findings), [])
	assert.equal(report.ok, true)
	assert.ok(report.skipped.some((reason) => /meeko\.config/.test(reason) && /CSP/.test(reason)))
})

test('doctor --security prints the fix of each finding and exits with 1 when one is high or medium', async (t) => {
	const run = (...args: string[]) => promisify(execFile)(process.execPath, ['--import', 'tsx', join(process.cwd(), 'src/cli.ts'), 'doctor', ...args], { windowsHide: true, timeout: 60_000 })
	const { root: clean } = await audit(t)
	const passed = await run(clean, '--security')
	assert.match(passed.stdout, /Sin hallazgos/)
	const { root } = await audit(t, { 'server/api/notes.get.ts': 'export default defineApiRoute({ handler: () => [] })\n' })
	await assert.rejects(run('--security', root), (error: { code: number; stdout: string }) => {
		assert.equal(error.code, 1)
		assert.match(error.stdout, /MEDIA\s+server\/api\/notes\.get\.ts:1/)
		assert.match(error.stdout, /Arreglo: /)
		return true
	})
	await assert.rejects(run(root, '--json', '--security'), (error: { code: number; stdout: string }) => {
		const report = JSON.parse(error.stdout)
		assert.equal(report.ok, false)
		assert.equal(report.findings[0].id, 'route-auth')
		return true
	})
	await assert.rejects(run(root, '--security', '--security'), /aparece más de una vez/)
})
