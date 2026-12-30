import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

const require = createRequire(import.meta.url)
// TypeScript 7, the compiler that `meeko check` runs on applications.
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc')
// TypeScript 6, the one of the language server in the editor.
const tsc6 = join(dirname(require.resolve('@typescript/typescript6/package.json')), 'bin', 'tsc6')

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
async function check(files: Record<string, string>, compiler = tsc): Promise<{ status: number | null; output: string }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	// Inside the package, so `@meekojs/meeko/server` resolves to its own exports.
	const root = await mkdtemp(resolve('.meeko/auth-types-'))
	try {
		await writeFile(join(root, 'tsconfig.json'), tsconfig)
		for (const [name, source] of Object.entries(files)) await writeFile(join(root, name), source)
		const result = spawnSync(process.execPath, [compiler, '-p', join(root, 'tsconfig.json')], { encoding: 'utf8', windowsHide: true, timeout: 300_000 })
		return { status: result.status, output: `${result.stdout}${result.stderr}` }
	} finally {
		await rm(root, { recursive: true, force: true })
	}
}

const declared = `import { defineServerRuntime } from "@meekojs/meeko/server";
import type { AuthUser as ServerAuthUser, SessionInfo } from "@meekojs/meeko/server";
import { getAuth, requireUser, useAuth } from "@meekojs/meeko/framework";
import type { AuthSession, AuthState, AuthUser } from "@meekojs/meeko/framework";

declare module "@meekojs/meeko/server" {
  interface MeekoSession { user: string; role: "owner" | "staff"; passwordHash: string }
  interface MeekoUser { name: string; role: "owner" | "staff" }
}

// The projection receives the typed session and must return the declared user, or null.
export const runtime = defineServerRuntime(() => ({
  auth: {
    user: ({ session }) => (session.current ? { name: session.current.data.user, role: session.current.data.role } : null),
    // A hook of one parameter still types: it only closes the current session.
    logout: async ({ cookies }) => { cookies.delete("provider"); },
    loginPath: "/entrar",
  },
}));
export const scoped = defineServerRuntime(() => ({
  sessions: false,
  auth: {
    // The hook receives what to close, and declares the scopes it applies besides the current one.
    logout: async ({ cookies }, { scope }) => { if (scope !== "current") cookies.delete("provider-" + scope); },
    logoutScopes: ["others", "all"],
  },
}));
export const unknownScope = defineServerRuntime(() => ({
  auth: {
    // @ts-expect-error "current" is always closed; only "others" and "all" are declared
    logoutScopes: ["current"],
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
void auth.logout({ everywhere: true, redirect: "/bye" });
// @ts-expect-error everywhere is a boolean
void auth.logout({ everywhere: "yes" });
const revoked: Promise<number | undefined> = auth.logoutOthers();
const devices: Promise<readonly AuthSession[]> = auth.sessions();
const done: Promise<boolean> = auth.revokeSession("id", { redirect: "/login" });
// @ts-expect-error the id is the text of AuthSession.id
void auth.revokeSession(42);
// @ts-expect-error the sessions are read-only
void auth.sessions().then((list) => { list[0]!.current = false; });
// What the server lists and what the browser reads are the same shape.
export const sameShape = (info: SessionInfo, session: AuthSession): [AuthSession, SessionInfo] => [info, session];
void revoked; void devices; void done;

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

/** The fields a projection may carry, with a nested object and two kinds of arrays. */
const exactHeader = `import { defineServerRuntime } from "@meekojs/meeko/server";
import type { ExactAuthUser, ServerRuntimeContext } from "@meekojs/meeko/server";

declare module "@meekojs/meeko/server" {
  interface MeekoSession { user: string; role: "owner" | "staff"; passwordHash: string; prefs: { theme: string; token: string } }
  interface MeekoUser { name: string; role: "owner" | "staff"; prefs?: { theme: string }; tags?: string[]; teams?: { id: string }[] }
}

interface Row { name: string; role: "owner" | "staff"; passwordHash: string }
declare const row: Row;
declare const full: { name: string; role: "owner" | "staff" };
declare function find(): Promise<Row | null>;
`

/** Projections that stay inside `MeekoUser`, however they are written. */
const exactAccepted = `${exactHeader}
export const literal = defineServerRuntime(() => ({
  auth: { user: ({ session }) => (session.current ? { name: session.current.data.user, role: session.current.data.role } : null) },
}));
export const inferredLiterals = defineServerRuntime(() => ({ auth: { user: () => ({ name: "Ada", role: "staff", tags: ["a"], teams: [{ id: "t1" }], prefs: { theme: "dark" } }) } }));
export const nothing = defineServerRuntime(() => ({ auth: { user: () => null } }));
export const absent = defineServerRuntime(() => ({ auth: { user: () => undefined } }));
export const asynchronous = defineServerRuntime(() => ({ auth: { user: async ({ session }) => (session.current ? { name: session.current.data.user, role: session.current.data.role } : null) } }));
export const promised = defineServerRuntime(() => ({ auth: { user: () => Promise.resolve(null) } }));
export const declaredVariable = defineServerRuntime(() => ({ auth: { user: () => full } }));
export const pickedFromRow = defineServerRuntime(() => ({ auth: { user: () => ({ name: row.name, role: row.role }) } }));
export const fromFunction = defineServerRuntime(() => ({
  auth: { user: async () => { const found = await find(); return found ? { name: found.name, role: found.role } : null; } },
}));
export const withServices = defineServerRuntime(() => ({
  services: { db: { find: (): { name: string; role: "owner" | "staff" } => ({ name: "Ada", role: "owner" }) } },
  auth: { user: ({ services }) => services.db.find() },
}));
export const noAuth = defineServerRuntime(() => ({ sessions: false }));
export const asyncFactory = defineServerRuntime(async () => ({ auth: { user: () => ({ name: "Ada", role: "owner" }) } }));

// The helper itself, for code that wraps the projection.
type Projected = ExactAuthUser<{ name: string; role: "owner" }>;
export const projected: Projected = { name: "Ada", role: "owner" };
`

/** Each projection carries something that MeekoUser does not declare. */
const exactRejected = `${exactHeader}
export const literalWithExtra = defineServerRuntime(() => ({
  // @ts-expect-error passwordHash is not a field of MeekoUser
  auth: { user: () => ({ name: "Ada", role: "owner", passwordHash: "x" }) },
}));
export const variableWithExtra = defineServerRuntime(() => ({
  // @ts-expect-error a variable with passwordHash is not a literal, and still rejected
  auth: { user: () => row },
}));
export const wholeSession = defineServerRuntime(() => ({
  // @ts-expect-error the session data is not the public user
  auth: { user: ({ session }) => session.current?.data },
}));
// @ts-expect-error a factory with typed bindings is checked too; its error is on the factory
export const typedBindings = defineServerRuntime(({ env }: ServerRuntimeContext<{ readonly DB?: { readonly owner: Row } }>) => ({
  auth: { user: () => env.DB?.owner ?? null },
}));
export const spread = defineServerRuntime(() => ({
  // @ts-expect-error a spread of the row brings its fields
  auth: { user: () => ({ ...row }) },
}));
export const conditional = defineServerRuntime(() => ({
  // @ts-expect-error the branch with the row is rejected as the literal is
  auth: { user: ({ session }) => (session.current ? row : null) },
}));
export const asyncLiteral = defineServerRuntime(() => ({
  // @ts-expect-error an asynchronous projection is checked as a synchronous one
  auth: { user: async () => ({ name: "Ada", role: "owner", passwordHash: "x" }) },
}));
export const asyncVariable = defineServerRuntime(() => ({
  // @ts-expect-error the resolved row is not the public user
  auth: { user: async () => (await find()) ?? null },
}));
export const promiseOfRow = defineServerRuntime(() => ({
  // @ts-expect-error a promise of the row is the same
  auth: { user: () => Promise.resolve(row) },
}));
export const nestedExtra = defineServerRuntime(() => ({
  // @ts-expect-error token is not a field of MeekoUser's prefs
  auth: { user: ({ session }) => (session.current ? { name: "Ada", role: "owner", prefs: session.current.data.prefs } : null) },
}));
export const arrayItemExtra = defineServerRuntime(() => ({
  // @ts-expect-error the items of an array are checked too
  auth: { user: () => ({ name: "Ada", role: "owner", teams: [{ id: "t1", secret: "x" }] }) },
}));
export const missingField = defineServerRuntime(() => ({
  // @ts-expect-error role is required
  auth: { user: () => ({ name: "Ada" }) },
}));
export const notAnObject = defineServerRuntime(() => ({
  // @ts-expect-error a string is not the public user
  auth: { user: () => "ada" },
}));
`

/** The editor shows which field is the problem, in words. */
const exactMessages = `${exactHeader}
export const literalWithExtra = defineServerRuntime(() => ({
  auth: { user: () => ({ name: "Ada", role: "owner", passwordHash: "x" }) },
}));
export const variableWithExtra = defineServerRuntime(() => ({
  auth: { user: () => row },
}));
export const nestedExtra = defineServerRuntime(() => ({
  auth: { user: () => ({ name: "Ada", role: "owner", prefs: { theme: "dark", token: "x" } }) },
}));
`

/** Without `MeekoUser` there is no public user to describe: only null passes. */
const exactUndeclared = `import { defineServerRuntime } from "@meekojs/meeko/server";

declare const row: { name: string };

export const nothing = defineServerRuntime(() => ({ auth: { user: () => null, loginPath: "/entrar" } }));
export const asyncNothing = defineServerRuntime(() => ({ auth: { user: async () => undefined } }));
export const onlyLoggedIn = defineServerRuntime(() => ({ auth: { logout: async () => {} } }));
export const withObject = defineServerRuntime(() => ({
  // @ts-expect-error without MeekoUser nothing may be returned but null
  auth: { user: () => ({ name: "Ada" }) },
}));
export const withRow = defineServerRuntime(() => ({
  // @ts-expect-error a row is not a user until MeekoUser says which fields
  auth: { user: () => row },
}));
`

for (const [name, compiler] of [
	['TypeScript 7', tsc],
	['TypeScript 6, the editor', tsc6],
] as const) {
	test(`${name}: auth.user accepts what stays inside MeekoUser, as a literal, a variable, a promise or null`, { timeout: 300_000 }, async () => {
		const result = await check({ 'app.ts': exactAccepted }, compiler)
		assert.equal(result.status, 0, result.output)
	})

	test(`${name}: auth.user rejects fields outside MeekoUser, also in variables, spreads, session data and promises`, { timeout: 300_000 }, async () => {
		const result = await check({ 'app.ts': exactRejected }, compiler)
		assert.equal(result.status, 0, result.output)
	})

	test(`${name}: without a MeekoUser declaration auth.user may only return null or undefined`, { timeout: 300_000 }, async () => {
		const result = await check({ 'app.ts': exactUndeclared }, compiler)
		assert.equal(result.status, 0, result.output)
	})
}

test('the error of an auth.user that returns more than MeekoUser names the field', { timeout: 300_000 }, async () => {
	const result = await check({ 'app.ts': exactMessages })
	assert.notEqual(result.status, 0, 'the projections leak and must not compile')
	assert.match(result.output, /'passwordHash' is not declared in MeekoUser/)
	assert.match(result.output, /'token' is not declared in MeekoUser/)
	assert.equal(result.output.match(/error TS/g)?.length, 3, result.output)
})

test('the error without a MeekoUser declaration asks to declare it', { timeout: 300_000 }, async () => {
	const result = await check({ 'app.ts': 'import { defineServerRuntime } from "@meekojs/meeko/server";\nexport const runtime = defineServerRuntime(() => ({ auth: { user: () => ({ name: "Ada" }) } }));\n' })
	assert.notEqual(result.status, 0)
	assert.match(result.output, /declare MeekoUser in server\/types\/user\.d\.ts before returning 'name'/)
})

/** A `SqlSessionStore` counts attempts for `LoginGuard` when the type of its driver says it can. */
const sqlCounter = `import { SessionManager, SqlSessionStore } from "@meekojs/meeko/server";
import type { SessionStore, SqlDrivers, SqlSessionDriver } from "@meekojs/meeko/server";
import { LoginGuard } from "@meekojs/meeko/auth";
import type { LoginGuardCounter } from "@meekojs/meeko/auth";

declare const driver: SqlSessionDriver;
declare const counting: SqlSessionDriver & Required<Pick<SqlSessionDriver, "rateLimit">>;
declare const uncounting: Omit<SqlSessionDriver, "rateLimit">;
declare const sql: SqlDrivers;

export const guard = new LoginGuard({ counter: new SqlSessionStore(counting) });
export const builtIn = new LoginGuard({ counter: new SqlSessionStore(sql.sessions) });
export const literal = new LoginGuard({
  counter: new SqlSessionStore({ ...uncounting, rateLimit: async (_key, windowMs, now) => ({ count: 1, windowEndsAt: now + windowMs }) }),
});
// @ts-expect-error this driver may not count
export const optional = new LoginGuard({ counter: new SqlSessionStore(driver) });
// @ts-expect-error and this one cannot
export const without: LoginGuardCounter = new SqlSessionStore(uncounting);

// SqlSessionStore<Data> keeps working: as a type, with its argument, extended and as a SessionStore.
interface Data { user: string }
export const typed: SqlSessionStore<Data> = new SqlSessionStore<Data>(driver);
export const narrowed: SqlSessionStore<Data> = new SqlSessionStore(counting);
export const stores: SessionStore<Data>[] = [typed, narrowed, new SqlSessionStore(uncounting), new SqlSessionStore(counting)];
export const sessions = new SessionManager<Data>({ store: new SqlSessionStore(counting) });
class AppStore extends SqlSessionStore<Data> {}
export const extended: SessionStore<Data> = new AppStore(driver);
void typed.rateLimit?.("key", 1000);

// A driver without types, such as one written in JavaScript, still gives a store with an optional rateLimit.
declare const untyped: any;
export const loose = new SessionManager<Data>({ store: new SqlSessionStore(untyped) });
void new SqlSessionStore(untyped).rateLimit?.("key", 1000);
`

for (const [name, compiler] of [
	['TypeScript 7', tsc],
	['TypeScript 6, the editor', tsc6],
] as const) {
	test(`${name}: a SqlSessionStore is a LoginGuardCounter only when its driver has rateLimit`, { timeout: 300_000 }, async () => {
		const result = await check({ 'app.ts': sqlCounter }, compiler)
		assert.equal(result.status, 0, result.output)
	})
}
