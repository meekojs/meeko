import ts from '@typescript/typescript6'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { parseEnv } from 'node:util'

import type { StaticConfigField } from './config'

import { clientOutput } from './build-outputs'
import { readStaticConfigFieldSync } from './config'
import { missingAuthDiagnostic, publicEndpointsWithoutRateLimit, routesWithoutAuth } from './route-auth-check'

/** Gravedad de un hallazgo de `meeko doctor --security`: `high` y `medium` dan salida 1; `low` sólo informa. */
export type SecuritySeverity = 'high' | 'medium' | 'low'

/** Un problema de seguridad encontrado sin ejecutar el proyecto, con su arreglo. */
export interface SecurityFinding {
	/** Comprobación que lo encontró, estable para filtrar en la CI: `route-auth`, `csp`, `secret-bundle`… */
	readonly id: string
	readonly severity: SecuritySeverity
	/** Qué pasa, sin el valor de ningún secreto. */
	readonly message: string
	/** Cómo arreglarlo. */
	readonly fix: string
	/** Archivo, relativo al proyecto y con `/`, cuando lo hay. */
	readonly file?: string
	/** Línea, desde 1, cuando la hay. */
	readonly line?: number
	/** Código del diagnóstico de `meeko check` que dice lo mismo (`MEEK157`). */
	readonly code?: string
}

/** Informe de `meeko doctor --security`, el mismo que emite `--json`. */
export interface SecurityReport {
	readonly schemaVersion: 1
	readonly root: string
	/** Hallazgos, de más a menos graves. */
	readonly findings: readonly SecurityFinding[]
	/** Comprobaciones que no se pudieron hacer y por qué (sin Git, sin build). */
	readonly skipped: readonly string[]
	/** `false` si algún hallazgo es de gravedad `high` o `medium`. */
	readonly ok: boolean
}

const severityRank: Readonly<Record<SecuritySeverity, number>> = { high: 0, medium: 1, low: 2 }
const severityLabel: Readonly<Record<SecuritySeverity, string>> = { high: 'ALTA', medium: 'MEDIA', low: 'BAJA' }

/** Text files above this size (a vendored bundle, a dataset) are not read. */
const maxScannedBytes = 8 * 1024 * 1024
const sourceExtensions = /\.(?:[cm]?[jt]sx?|meeko)$/
const bundleExtensions = /\.(?:[cm]?js|css|html?|json|map|txt|xml|webmanifest)$/
/** Names of environment variables whose value is a secret. */
const secretVariable = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|API_?KEY|ACCESS_?KEY|CREDENTIAL|DSN|DATABASE_URL|REDIS_URL/i
/** Placeholders of example connection URLs, which are not credentials. */
const placeholderPassword = /^(?:password|pass|secret|changeme|example|x+|\*+)$|[$*{}<>]/i

/** Formats of credentials that never belong in sources or in what the browser downloads. */
const secretPatterns: readonly { readonly name: string; readonly pattern: RegExp; readonly accept?: (match: RegExpExecArray) => boolean }[] = [
	{ name: 'una clave privada', pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g },
	{ name: 'una clave de acceso de AWS', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
	{ name: 'un token de GitHub', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/g },
	{ name: 'una clave secreta de Stripe', pattern: /\b[rs]k_live_[A-Za-z0-9]{20,}/g },
	{ name: 'un token de Slack', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
	{ name: 'una clave de API de OpenAI o Anthropic', pattern: /\bsk-(?:ant-|proj-)?[\w-]{40,}/g },
	{ name: 'una URL de conexión con contraseña', pattern: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:/@'"`]+:([^\s@/'"`]+)@/g, accept: (match) => !placeholderPassword.test(match[1]!) },
]

/** Path of `file` from `root`, with `/`. */
function relativePath(root: string, file: string): string {
	return relative(root, file).split(sep).join('/')
}

/** Line, from 1, of `offset` in `text`. */
function lineAt(text: string, offset: number): number {
	let line = 1
	for (let index = text.indexOf('\n'); index !== -1 && index < offset; index = text.indexOf('\n', index + 1)) line++
	return line
}

/** Files under `directory` whose name passes `accept`, without `node_modules` nor hidden folders. */
async function listFiles(directory: string, accept: (name: string) => boolean): Promise<string[]> {
	const files: string[] = []
	async function walk(current: string): Promise<void> {
		const entries = await readdir(current, { withFileTypes: true }).catch(() => [])
		for (const entry of entries) {
			const path = join(current, entry.name)
			if (entry.isDirectory()) {
				if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) await walk(path)
			} else if (entry.isFile() && accept(entry.name)) files.push(path)
		}
	}
	await walk(directory)
	return files
}

/** The text of a file, or `undefined` when it is too large or cannot be read. */
async function readText(file: string): Promise<string | undefined> {
	const info = await stat(file).catch(() => undefined)
	if (!info || info.size > maxScannedBytes) return undefined
	return readFile(file, 'utf8').catch(() => undefined)
}

/** `<script server>` blocks of a component, as written. */
const serverScript = /<script\b[^>]*\bserver\b[^>]*>[\s\S]*?<\/script>/g
/** Replaces every character but line breaks with a space, so offsets and lines are kept. */
const blank = (text: string): string => text.replace(/[^\n]/g, ' ')

/** What the browser runs of a component: everything but its `<script server>` blocks. */
function clientPart(text: string): string {
	return text.replace(serverScript, blank)
}

/** What only the server runs of a component: its `<script server>` blocks, at their offsets. */
function serverPart(text: string): string {
	let result = ''
	let last = 0
	for (const match of text.matchAll(serverScript)) {
		result += blank(text.slice(last, match.index)) + match[0].replace(/^<script\b[^>]*>/, blank).replace(/<\/script>$/, blank)
		last = match.index + match[0].length
	}
	return result + blank(text.slice(last))
}

/** Runs git in `root`; `undefined` when git is missing or fails to start. */
function git(root: string, args: readonly string[]): Promise<{ readonly code: number; readonly stdout: string } | undefined> {
	return new Promise((done) => {
		execFile('git', ['--no-optional-locks', ...args], { cwd: root, timeout: 15_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
			if (!error) return done({ code: 0, stdout })
			const code = (error as { code?: unknown }).code
			done(typeof code === 'number' ? { code, stdout } : undefined)
		})
	})
}

/** `.env` files that are templates, meant to be versioned. */
const envTemplate = /\.(?:example|sample|template|dist|defaults?)$/i
/** `.env` files that usually hold real values. */
const envFiles = ['.env', '.env.local', '.env.production', '.env.production.local', '.env.development.local']

/** `.env` files tracked by Git or not ignored by it. */
async function versionedEnvFiles(root: string, findings: SecurityFinding[], skipped: string[]): Promise<void> {
	const inside = await git(root, ['rev-parse', '--is-inside-work-tree'])
	if (inside?.code !== 0) {
		skipped.push('Sin repositorio Git: no se comprobó si los archivos .env están versionados o ignorados.')
		return
	}
	const listed = await git(root, ['ls-files', '-z', '--', '.env', '.env.*', '*/.env', '*/.env.*'])
	const tracked = new Set((listed?.stdout ?? '').split('\0').filter((file) => file && !envTemplate.test(file) && !file.split('/').includes('node_modules')))
	for (const file of [...tracked].sort()) {
		findings.push({ id: 'env-versioned', severity: 'high', file, message: `${file} está en Git: cualquiera con acceso al repositorio, y a su historial, ve sus valores.`, fix: `Ejecuta git rm --cached ${file}, añádelo a .gitignore y rota los secretos que tenía: siguen en el historial.` })
	}
	for (const file of envFiles) {
		if (tracked.has(file) || !existsSync(join(root, file))) continue
		const ignored = await git(root, ['check-ignore', '--quiet', '--', file])
		if (ignored?.code === 1) findings.push({ id: 'env-not-ignored', severity: 'medium', file, message: `${file} no está en .gitignore: un git add . lo subiría con sus secretos.`, fix: 'Añade .env y .env.* (salvo .env.example) a .gitignore.' })
	}
}

/** Credentials written in the sources of the application. */
async function secretsInSources(root: string, findings: SecurityFinding[]): Promise<void> {
	const configs = ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs'].map((name) => join(root, name)).filter(existsSync)
	const sources = (await Promise.all(['app', 'server', 'shared'].map((folder) => listFiles(join(root, folder), (name) => sourceExtensions.test(name))))).flat()
	for (const file of [...configs, ...sources]) {
		const text = await readText(file)
		if (text === undefined) continue
		for (const { name, pattern, accept } of secretPatterns) {
			for (const match of text.matchAll(pattern)) {
				if (accept && !accept(match as RegExpExecArray)) continue
				findings.push({ id: 'secret-source', severity: 'high', file: relativePath(root, file), line: lineAt(text, match.index), message: `Hay ${name} escrita en el código.`, fix: 'Muévela a una variable de entorno (.env en local, el entorno del despliegue en producción), léela en el servidor y rótala: ya está en el historial de Git.' })
				break
			}
		}
	}
}

/** Secret values of the `.env` files, by variable name: never printed, only searched for. */
async function envSecrets(root: string): Promise<{ readonly name: string; readonly source: string; readonly value: string }[]> {
	const secrets: { name: string; source: string; value: string }[] = []
	for (const source of envFiles) {
		const text = await readText(join(root, source))
		if (text === undefined) continue
		for (const [name, value] of Object.entries(parseEnv(text))) if (value !== undefined && secretVariable.test(name) && value.length >= 12) secrets.push({ name, source, value })
	}
	return secrets
}

/** Credentials and source maps in what `meeko build` publishes for the browser. */
async function clientBundle(root: string, findings: SecurityFinding[], skipped: string[]): Promise<void> {
	const output = join(root, clientOutput)
	if (!existsSync(output)) {
		skipped.push(`Sin build en ${clientOutput}: ejecuta meeko build antes para revisar el bundle de cliente y sus source maps.`)
		return
	}
	const secrets = await envSecrets(root)
	const files = await listFiles(output, (name) => bundleExtensions.test(name))
	const maps = files.filter((file) => file.endsWith('.map'))
	if (maps.length) findings.push({ id: 'source-map', severity: 'medium', file: relativePath(root, maps[0]!), message: `El build publica ${maps.length} source map${maps.length > 1 ? 's' : ''}: cualquiera lee el código original, sus comentarios y sus rutas internas.`, fix: 'Desactiva build.sourcemap en la configuración de Vite (un módulo o hook vite:extend), o súbelos a tu servicio de errores y bórralos del directorio publicado.' })
	for (const file of files) {
		const text = await readText(file)
		if (text === undefined) continue
		const path = relativePath(root, file)
		if (!file.endsWith('.map') && /[#@] sourceMappingURL=data:/.test(text)) findings.push({ id: 'source-map', severity: 'medium', file: path, message: 'El bundle lleva su source map incrustado: cualquiera lee el código original.', fix: 'Desactiva build.sourcemap ("inline") en la configuración de Vite.' })
		for (const { name, pattern, accept } of secretPatterns) {
			for (const match of text.matchAll(pattern)) {
				if (accept && !accept(match as RegExpExecArray)) continue
				findings.push({ id: 'secret-bundle', severity: 'high', file: path, line: lineAt(text, match.index), message: `El bundle de cliente contiene ${name}: cualquier visitante la descarga.`, fix: 'Usa ese valor sólo en el servidor (server/, <script server>) y rótalo: ya se publicó.' })
				break
			}
		}
		for (const { name, source, value } of secrets) {
			const index = text.indexOf(value)
			if (index !== -1) findings.push({ id: 'secret-bundle', severity: 'high', file: path, line: lineAt(text, index), message: `El valor de ${name} (de ${source}) aparece en el bundle de cliente: cualquier visitante lo descarga.`, fix: `Lee ${name} sólo en el servidor (server/, <script server>) y rótalo: ya se publicó.` })
		}
	}
}

/** Private environment variables read by code that the browser runs. */
async function clientEnvironment(root: string, findings: SecurityFinding[]): Promise<void> {
	const files = (await Promise.all(['app', 'shared'].map((folder) => listFiles(join(root, folder), (name) => sourceExtensions.test(name) && !/\.server\.[cm]?[jt]sx?$/.test(name))))).flat()
	for (const file of files) {
		const source = await readText(file)
		if (source === undefined) continue
		const text = file.endsWith('.meeko') ? clientPart(source) : source
		const path = relativePath(root, file)
		for (const match of text.matchAll(/\bimport\.meta\.env\.(VITE_\w+)/g)) {
			if (!secretVariable.test(match[1]!)) continue
			findings.push({ id: 'client-env', severity: 'high', file: path, line: lineAt(text, match.index), message: `${match[1]} parece un secreto y Vite lo publica en el bundle de cliente por su prefijo VITE_.`, fix: `Quítale el prefijo VITE_ y léela sólo en el servidor (server/, <script server>); rota el valor si ya se publicó.` })
		}
		// Vite replaces process.env.NODE_ENV when it builds, as most libraries expect.
		const environment = /\bprocess\.env\b(?!\.NODE_ENV\b)/.exec(text)
		if (environment) findings.push({ id: 'client-env', severity: 'medium', file: path, line: lineAt(text, environment.index), message: 'Código de cliente lee process.env: en el navegador no existe, y lo que se sustituya al construir queda publicado.', fix: 'Lee la variable en el servidor (server/, <script server>, un RPC) y pasa al cliente sólo el dato que necesita.' })
	}
}

/** Whether the expression of `html="…"` is a constant: a string, a `const` with a string, or a sanitizer call. */
function constantHtml(expression: string, component: string): boolean {
	const statement = ts.createSourceFile('html.ts', `(${expression})`, ts.ScriptTarget.Latest, true).statements[0]
	if (!statement || !ts.isExpressionStatement(statement)) return false
	let node = statement.expression
	while (ts.isParenthesizedExpression(node)) node = node.expression
	if (ts.isStringLiteralLike(node)) return true
	if (ts.isCallExpression(node)) return /saniti[sz]e|purify|escape/i.test(node.expression.getText())
	if (!ts.isIdentifier(node)) return false
	const name = node.text.replace(/\$/g, '\\$')
	return new RegExp(`\\bconst\\s+${name}\\s*(?::\\s*string\\s*)?=\\s*(?:"[^"\\n]*"|'[^'\\n]*'|\`[^\`$]*\`)`).test(component)
}

/** `html="…"` bindings whose HTML does not come from a constant. */
async function htmlBindings(root: string, findings: SecurityFinding[]): Promise<void> {
	for (const file of await listFiles(join(root, 'app'), (name) => name.endsWith('.meeko'))) {
		const source = await readText(file)
		if (source === undefined) continue
		const text = clientPart(source)
		for (const match of text.matchAll(/\shtml=(?:"([^"]*)"|'([^']*)')/g)) {
			const expression = (match[1] ?? match[2] ?? '').trim()
			if (!expression || constantHtml(expression, text)) continue
			findings.push({ id: 'html-binding', severity: 'medium', file: relativePath(root, file), line: lineAt(text, match.index), message: `html="${expression}" inserta HTML que no sale de una constante: si lleva datos de un usuario, es un XSS.`, fix: 'Muestra el texto con {…}, que se escapa, o sanea el HTML en el servidor con una lista de etiquetas permitidas antes de insertarlo.' })
		}
	}
}

/** Cookie attributes that a `Set-Cookie` value lacks. */
function missingCookieAttributes(value: ts.Expression): string[] | undefined {
	let text: string
	if (ts.isStringLiteralLike(value)) text = value.text
	else if (ts.isTemplateExpression(value)) text = [value.head.text, ...value.templateSpans.map((span) => span.literal.text)].join('')
	else return undefined
	return [/;\s*secure\b/i.test(text) ? '' : 'Secure', /;\s*httponly\b/i.test(text) ? '' : 'HttpOnly', /;\s*samesite=/i.test(text) ? '' : 'SameSite'].filter(Boolean)
}

/** Attributes that `context.cookies.set` options turn off. */
function weakenedCookieOptions(options: ts.ObjectLiteralExpression): string[] {
	const weakened: string[] = []
	for (const property of options.properties) {
		if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) continue
		const off = property.initializer.kind === ts.SyntaxKind.FalseKeyword
		if (property.name.text === 'secure' && off) weakened.push('Secure')
		else if (property.name.text === 'httpOnly' && off) weakened.push('HttpOnly')
		else if (property.name.text === 'sameSite' && (off || (ts.isStringLiteralLike(property.initializer) && property.initializer.text.toLowerCase() === 'none'))) weakened.push('SameSite')
	}
	return weakened
}

/** Own cookies written without `Secure`, `HttpOnly` or `SameSite`. */
async function insecureCookies(root: string, findings: SecurityFinding[]): Promise<void> {
	const files = [...(await listFiles(join(root, 'server'), (name) => /\.[cm]?[jt]sx?$/.test(name))), ...(await listFiles(join(root, 'app'), (name) => name.endsWith('.meeko')))]
	for (const file of files) {
		const source = await readText(file)
		if (source === undefined || !/cookie/i.test(source)) continue
		const text = file.endsWith('.meeko') ? serverPart(source) : source
		const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
		const report = (node: ts.Node, missing: readonly string[], raw: boolean) => {
			if (!missing.length) return
			findings.push({
				id: 'cookie',
				severity: missing.includes('Secure') ? 'medium' : 'low',
				file: relativePath(root, file),
				line: parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1,
				message: raw ? `Un Set-Cookie escrito a mano no lleva ${missing.join(', ')}.` : `La cookie se escribe sin ${missing.join(', ')}.`,
				fix: raw ? 'Escríbela con context.cookies.set, que pone Secure, HttpOnly y SameSite=Lax por defecto.' : 'Quita esas opciones para usar los valores seguros por defecto; HttpOnly sólo sobra si el navegador debe leerla, y entonces no guardes en ella nada que sirva para autenticar.',
			})
		}
		const visit = (node: ts.Node): void => {
			if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
				const method = node.expression.name.text
				const [name, value, options] = node.arguments
				if (method === 'set' && /(?:^|\.)cookies$/.test(node.expression.expression.getText(parsed)) && options && ts.isObjectLiteralExpression(options)) report(node, weakenedCookieOptions(options), false)
				else if ((method === 'set' || method === 'append') && name && ts.isStringLiteralLike(name) && name.text.toLowerCase() === 'set-cookie' && value) report(node, missingCookieAttributes(value) ?? [], true)
			} else if (ts.isPropertyAssignment(node) && (ts.isStringLiteral(node.name) || ts.isIdentifier(node.name)) && node.name.text.toLowerCase() === 'set-cookie') {
				report(node, missingCookieAttributes(node.initializer) ?? [], true)
			}
			ts.forEachChild(node, visit)
		}
		visit(parsed)
	}
}

/** Files that describe how the application is deployed. */
const deploymentFiles = ['Dockerfile', 'Containerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', 'Caddyfile', 'nginx.conf', 'fly.toml', 'render.yaml', 'Procfile', ...envFiles]
/** A reverse proxy in front of the server. */
const proxySignal = /\b(?:reverse_proxy|proxy_pass)\b|\bimage:\s*["']?(?:[\w.-]+\/)?(?:caddy|nginx|traefik|haproxy|cloudflared)\b/

/** `MEEKO_TRUST_PROXY` that does not match the proxies the deployment files show. */
async function trustProxy(root: string, findings: SecurityFinding[]): Promise<void> {
	const files = [...deploymentFiles.map((name) => join(root, name)).filter(existsSync), ...(await listFiles(join(root, 'deploy'), () => true))]
	let proxy: string | undefined
	let trust: string | undefined
	for (const file of files) {
		const text = await readText(file)
		if (text === undefined) continue
		const lines = text.split('\n').filter((line) => !/^\s*#/.test(line))
		const name = basename(file)
		proxy ??= name === 'Caddyfile' || name === 'fly.toml' || name === 'render.yaml' || /\.conf$/.test(name) || lines.some((line) => proxySignal.test(line)) ? relativePath(root, file) : undefined
		trust ??= lines.some((line) => /(?:^|[\s"'-])MEEKO_TRUST_PROXY(?:\s*[=:]|\s+\S)/.test(line)) ? relativePath(root, file) : undefined
	}
	if (proxy && !trust) findings.push({ id: 'trust-proxy', severity: 'low', file: proxy, message: `${proxy} pone un proxy delante del servidor y MEEKO_TRUST_PROXY no está fijado: rateLimit y context.ip ven la IP del proxy, y todos los clientes comparten su límite.`, fix: 'Fija en producción MEEKO_TRUST_PROXY con el número de proxies (1), o cloudflare tras Cloudflare Tunnel.' })
	if (trust && !proxy) findings.push({ id: 'trust-proxy', severity: 'low', file: trust, message: `${trust} fija MEEKO_TRUST_PROXY y no se ve ningún proxy en el proyecto: si el servidor recibe tráfico directo, cualquier cliente elige su IP con X-Forwarded-For.`, fix: 'Quítalo si nada hace de proxy; si el proxy vive fuera del repositorio, ignora este aviso.' })
}

/** Content-Security-Policy and basic headers of the production configuration, read without running it. */
function responseHeaders(root: string, findings: SecurityFinding[], skipped: string[]): { readonly adapter?: string } {
	const configFile = ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs'].find((name) => existsSync(join(root, name)))
	// Without meeko.config the project does not use the server of Meeko Framework (`meeko init`): `server.secureDefaults` does not exist there, so its checks do not apply.
	if (configFile === undefined) {
		skipped.push('Sin meeko.config: no se comprobaron la CSP ni las cabeceras de producción, que son de server.secureDefaults en Meeko Framework.')
		return {}
	}
	const read = (path: readonly string[]): StaticConfigField => {
		try {
			return readStaticConfigFieldSync(root, path)
		} catch {
			return { kind: 'dynamic' }
		}
	}
	const [adapter, secureDefaults, policy, headers] = [['adapter'], ['secureDefaults'], ['contentSecurityPolicy'], ['headers']].map((path) => read(['server', ...path])) as [StaticConfigField, StaticConfigField, StaticConfigField, StaticConfigField]
	const location = { file: configFile }
	if ([adapter, secureDefaults, policy, headers].some((field) => field.kind === 'dynamic')) {
		findings.push({ id: 'config', severity: 'low', ...location, message: 'server de meeko.config no se puede leer sin ejecutarlo: no se comprobaron la CSP ni las cabeceras de producción.', fix: 'Escribe server.secureDefaults, contentSecurityPolicy y headers como literales, o comprueba a mano las cabeceras de una respuesta de producción.' })
		return {}
	}
	const adapterName = adapter.kind === 'literal' && typeof adapter.value === 'string' ? adapter.value : 'node'
	const literal = (field: StaticConfigField): unknown => (field.kind === 'literal' ? field.value : undefined)
	const isStatic = adapterName === 'static'
	if (!isStatic && literal(secureDefaults) === true) {
		if (literal(policy) === false) findings.push({ id: 'csp', severity: 'medium', ...location, message: 'server.contentSecurityPolicy: false quita la CSP de secureDefaults: un XSS puede cargar y ejecutar scripts de cualquier origen.', fix: 'Quita contentSecurityPolicy: false; si una directiva no encaja, sustitúyela en contentSecurityPolicy.' })
		return { adapter: adapterName }
	}
	const fix = isStatic ? 'Declara server.contentSecurityPolicy y server.headers: el adaptador static los escribe en _headers o en la configuración de nginx.' : 'Activa server.secureDefaults: true en meeko.config.ts: CSP con nonce y las cabeceras básicas en producción.'
	const policyValue = literal(policy)
	if (!policyValue || typeof policyValue !== 'object') {
		const reason = literal(secureDefaults) === false ? 'server.secureDefaults está desactivado y no hay server.contentSecurityPolicy' : isStatic ? 'el adaptador static no tiene server.contentSecurityPolicy' : 'no hay server.secureDefaults ni server.contentSecurityPolicy'
		findings.push({ id: 'csp', severity: 'medium', ...location, message: `Las páginas se sirven sin CSP en producción: ${reason}. Un XSS podría ejecutar cualquier script.`, fix })
	}
	const headerValue = literal(headers)
	const declared = new Set(headerValue && typeof headerValue === 'object' ? Object.keys(headerValue).map((name) => name.toLowerCase()) : [])
	const missing = ['X-Content-Type-Options', 'Referrer-Policy'].filter((name) => !declared.has(name.toLowerCase()))
	if (missing.length) findings.push({ id: 'headers', severity: 'medium', ...location, message: `Faltan cabeceras básicas en producción: ${missing.join(', ')}.`, fix })
	return { adapter: adapterName }
}

/** Public endpoints: without `auth` (`MEEK157`), and mutations without `rateLimit`. */
async function publicEndpoints(root: string, findings: SecurityFinding[]): Promise<void> {
	for (const diagnostic of await routesWithoutAuth(root)) {
		findings.push({
			id: 'route-auth',
			severity: 'medium',
			code: missingAuthDiagnostic,
			file: relativePath(root, diagnostic.filename),
			...(diagnostic.location ? { line: diagnostic.location.line } : {}),
			message: diagnostic.message.replace(/\. Si es público a propósito.*$/, '.'),
			fix: 'Escribe auth: "required", auth: { can } o authorize; si es público a propósito, auth: "public".',
		})
	}
	for (const endpoint of await publicEndpointsWithoutRateLimit(root)) {
		findings.push({ id: 'route-rate-limit', severity: 'low', file: relativePath(root, endpoint.file), line: endpoint.line, message: `${endpoint.label[0]!.toUpperCase()}${endpoint.label.slice(1)} es pública y no declara rateLimit: cualquiera puede llamarla sin límite (fuerza bruta, spam, coste).`, fix: 'Añade rateLimit: { limit, window } a su definición.' })
	}
}

/**
 * Revisa la seguridad de un proyecto antes de desplegarlo, sin ejecutarlo: no carga `meeko.config`
 * ni módulos, no hace peticiones de red y no modifica archivos. Lee los valores de `.env` sólo para
 * buscarlos en el bundle de cliente y nunca los incluye en el informe. Comprueba las rutas públicas
 * (`MEEK157` y `rateLimit`), la CSP y las cabeceras de producción, los `.env` versionados, los
 * secretos en el código y en el bundle, las variables privadas en código de cliente, los source maps
 * publicados, `html="…"` con datos, las cookies propias y `MEEKO_TRUST_PROXY`.
 *
 * @param directory Carpeta del proyecto.
 * @returns El informe, con `ok: false` si algún hallazgo es de gravedad `high` o `medium`.
 * @throws {TypeError} Si la carpeta no existe.
 * @example
 * ```ts
 * const report = await auditProjectSecurity(".");
 * if (!report.ok) process.exitCode = 1;
 * ```
 */
export async function auditProjectSecurity(directory: string): Promise<SecurityReport> {
	const root = resolve(directory)
	if (!(await stat(root).catch(() => undefined))?.isDirectory()) throw new TypeError(`No existe el directorio ${root}`)
	const findings: SecurityFinding[] = []
	const skipped: string[] = []
	const { adapter } = responseHeaders(root, findings, skipped)
	await publicEndpoints(root, findings)
	await versionedEnvFiles(root, findings, skipped)
	await secretsInSources(root, findings)
	await clientBundle(root, findings, skipped)
	await clientEnvironment(root, findings)
	await htmlBindings(root, findings)
	await insecureCookies(root, findings)
	// Workers read CF-Connecting-IP and a static site has no server: MEEKO_TRUST_PROXY does not apply.
	if (adapter !== 'cloudflare' && adapter !== 'static') await trustProxy(root, findings)
	findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0))
	return { schemaVersion: 1, root, findings, skipped, ok: !findings.some((finding) => finding.severity !== 'low') }
}

/** Presentación legible del mismo informe que emite `meeko doctor --security --json`. */
export function formatSecurityReport(report: SecurityReport): string {
	const lines = [`Meeko doctor --security — ${report.root}`, '']
	for (const finding of report.findings) {
		const where = finding.file ? `${finding.file}${finding.line ? `:${finding.line}` : ''}` : '(sin archivo)'
		lines.push(`${severityLabel[finding.severity].padEnd(6)}${where}${finding.code ? ` (${finding.code})` : ''}`, `      ${finding.message}`, `      Arreglo: ${finding.fix}`, '')
	}
	for (const reason of report.skipped) lines.push(`Omitido: ${reason}`)
	if (report.skipped.length) lines.push('')
	const count = (severity: SecuritySeverity) => report.findings.filter((finding) => finding.severity === severity).length
	lines.push(report.findings.length ? `${report.findings.length} hallazgo${report.findings.length > 1 ? 's' : ''}: ${count('high')} de gravedad alta, ${count('medium')} media y ${count('low')} baja. Los de gravedad alta o media dan salida 1.` : 'Sin hallazgos.')
	lines.push('Revisión estática: no se ejecutaron la configuración ni el código, no se hicieron peticiones de red y no se modificó ningún archivo.')
	return lines.join('\n') + '\n'
}
