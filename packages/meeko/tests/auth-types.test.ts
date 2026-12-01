import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

const require = createRequire(import.meta.url)
// TypeScript 7, the compiler that `meeko check` runs on applications.
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc')

const tsconfig = JSON.stringify({
	compilerOptions: {
		target: 'ES2022',
		module: 'NodeNext',
		moduleResolution: 'NodeNext',
		lib: ['ES2022', 'DOM'],
		types: [],
		strict: true,
		exactOptionalPropertyTypes: true,
		noEmit: true,
		skipLibCheck: true,
	},
	include: ['*.ts'],
})

/** Type-checks `files` against the built declarations, as an application that imports the package. */
async function check(files: Record<string, string>): Promise<{ status: number | null; output: string }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	// Inside the package, so `@meekojs/meeko/server` resolves to its own exports.
	const root = await mkdtemp(resolve('.meeko/auth-types-'))
	try {
		await writeFile(join(root, 'tsconfig.json'), tsconfig)
		for (const [name, source] of Object.entries(files)) await writeFile(join(root, name), source)
		const result = spawnSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.json')], { encoding: 'utf8', windowsHide: true, timeout: 300_000 })
		return { status: result.status, output: `${result.stdout}${result.stderr}` }
	} finally {
		await rm(root, { recursive: true, force: true })
	}
}

const declared = `import { defineServerRuntime } from "@meekojs/meeko/server";
import type { AuthUser as ServerAuthUser } from "@meekojs/meeko/server";
import { getAuth, requireUser, useAuth } from "@meekojs/meeko/framework";
import type { AuthState, AuthUser } from "@meekojs/meeko/framework";

declare module "@meekojs/meeko/server" {
  interface MeekoSession { user: string; role: "owner" | "staff"; passwordHash: string }
  interface MeekoUser { name: string; role: "owner" | "staff" }
}

// The projection receives the typed session and must return the declared user, or null.
export const runtime = defineServerRuntime(() => ({
  auth: {
    user: ({ session }) => (session.current ? { name: session.current.data.user, role: session.current.data.role } : null),
    logout: async ({ cookies }) => { cookies.delete("provider"); },
    loginPath: "/entrar",
  },
}));
export const wrong = defineServerRuntime(() => ({
  auth: {
    // @ts-expect-error role is missing from the projection
    user: ({ session }) => (session.current ? { name: session.current.data.user } : null),
  },
}));

// Components read the declared user.
const auth: AuthState = useAuth();
const name: string | undefined = auth.user.value?.name;
const role: "owner" | "staff" | undefined = auth.user.value?.role;
// @ts-expect-error the browser never sees the session's fields
void auth.user.value?.passwordHash;
const loggedIn: boolean = auth.loggedIn.value;
const pending: boolean = auth.pending.value;
const token: string | undefined = auth.csrfToken.value;
// @ts-expect-error the state is read-only
auth.loggedIn.value = true;
void auth.logout({ redirect: "/" });
// @ts-expect-error redirect is a path
void auth.logout({ redirect: new URL("https://example.com") });
void auth.refresh();

// The server helpers give the same user.
export async function server(): Promise<string> {
  const state = await getAuth();
  const user: AuthUser = await requireUser({ login: "/login" });
  const same: ServerAuthUser = user;
  return (state.user?.name ?? "") + same.name;
}

void name; void role; void loggedIn; void pending; void token;
`

const undeclared = `import { useAuth } from "@meekojs/meeko/framework";

const auth = useAuth();
const user: unknown = auth.user.value;
// @ts-expect-error without a MeekoUser declaration the user is unknown
void auth.user.value.name;
void user;
`

test('declaring MeekoUser types useAuth(), getAuth(), requireUser() and auth.user of server/runtime.ts', { timeout: 300_000 }, async () => {
	const result = await check({ 'app.ts': declared })
	assert.equal(result.status, 0, result.output)
})

test('without a MeekoUser declaration the user is unknown', { timeout: 300_000 }, async () => {
	const result = await check({ 'app.ts': undeclared })
	assert.equal(result.status, 0, result.output)
})
