import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { checkSource } from '../src/check.ts'
import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

const page = 'app/pages/index.meeko'

/** An app whose `server/utils` use autoimports that only exist in server code. */
async function appWithServerUtils(context: TestContext, files: Readonly<Record<string, string>>): Promise<string> {
	const root = await tempProject(context, 'check-server-modules')
	await linkRepositoryPackages(root)
	await writeProjectFiles(root, {
		'package.json': '{"private":true,"type":"module"}\n',
		[page]: '<template><main>home</main></template>\n',
		'server/utils/db.ts': 'export function useDb() { return { total: 1 } }\n',
		'server/utils/report.ts': "export function readReport(ok: boolean) {\n\tif (!ok) throw new ApiError('FORBIDDEN', 403, { message: 'no' })\n\treturn useDb()\n}\n",
		...files,
	})
	return root
}

const failure = (root: string): Promise<string> =>
	checkFrameworkProject(root).then(
		() => '',
		(error: Error) => error.message,
	)

const checkPage = async (root: string): Promise<Array<readonly [code: string, line: number]>> => (await checkSource(await readFile(join(root, page), 'utf8'), join(root, page))).map(({ code, location }) => [code, location.line])

const exportsReport = (template: string): string => `<script server lang="ts">\n\texport const report = readReport(true)\n</script>\n\n<template>\n\t<p>{${template}}</p>\n</template>\n`

const reached: ReadonlyArray<{ readonly name: string; readonly files: Readonly<Record<string, string>> }> = [
	{ name: 'the exports of a <script server>', files: { [page]: exportsReport('report.total') } },
	{ name: 'server/runtime.ts', files: { 'server/runtime.ts': "import { readReport } from './utils/report'\nexport default defineServerRuntime(() => ({ services: { readReport } }))\n" } },
]

for (const { name, files } of reached) {
	test(`server modules reached from ${name} keep their autoimports in meeko check`, { timeout: 240_000 }, async (context) => {
		const root = await appWithServerUtils(context, files)
		assert.deepEqual(await checkFrameworkProject(root), [])
		// The page checked alone reads the declarations that the project check left.
		assert.deepEqual(await checkPage(root), [])
	})
}

test('the page gets the real type of what a server module returns through its autoimports', { timeout: 240_000 }, async (context) => {
	const root = await appWithServerUtils(context, { [page]: exportsReport('report.total.missing') })
	const message = await failure(root)
	assert.match(message, /index\.meeko:6:\d+ TS2339/)
	assert.doesNotMatch(message, /server\/utils/)
	assert.deepEqual(await checkPage(root), [['TS2339', 6]])
})

test('a type error of a server module is reported once, by the server project', { timeout: 240_000 }, async (context) => {
	const root = await appWithServerUtils(context, { [page]: exportsReport('report'), 'server/utils/report.ts': 'export const readReport = (ok: boolean): string => (ok ? 1 : "no")\n' })
	const message = await failure(root)
	assert.match(message, /tsconfig\.server\.json/)
	assert.equal(message.match(/TS2322/g)?.length, 1, message)
})

test('a MeekoUser declared in server/types types every project: app, shared and tests', { timeout: 240_000 }, async (context) => {
	const root = await appWithServerUtils(context, {
		// The declaration reaches a server module, whose autoimports the other projects do not have.
		'server/types/user.d.ts': 'import type {} from "@meekojs/meeko/server"\nimport type { Plan } from "../utils/plan"\ndeclare module "@meekojs/meeko/server" { interface MeekoUser { readonly brand: string; readonly plan: Plan } }\n',
		'server/utils/plan.ts': "export interface Plan { name: string }\nexport function readPlan(): Plan { throw new ApiError('NO_PLAN', 404, { message: 'x' }) }\n",
		'app/composables/useBrand.ts': 'export function useBrand(): string | undefined { useHead({ title: "x" }); return useAuth().user.value?.plan.name }\n',
		'shared/utils/can.ts': 'import type { MeekoUser } from "@meekojs/meeko/server"\nexport const can = (user: MeekoUser): boolean => user.brand === user.plan.name\n',
		'tests/can.test.ts': 'import { can } from "#shared/utils/can.ts"\nexport const allowed: boolean = can({ brand: "x", plan: { name: "x" } })\n',
		[page]: '<template><p>{useBrand()}</p></template>\n',
	})
	assert.deepEqual(await checkFrameworkProject(root), [])
	await writeProjectFiles(root, { 'app/composables/useBrand.ts': 'export function useBrand(): number | undefined { return useAuth().user.value?.brand }\n' })
	assert.match(await failure(root), /useBrand\.ts.*TS2322/s)
})

test('a MeekoAccess declared in shared/types only admits the permissions and roles of defineAccess', { timeout: 240_000 }, async (context) => {
	const menu = (permission: string): string => `export function useCanRefund(): boolean { return useAuth().can('${permission}') }\n`
	const root = await appWithServerUtils(context, {
		'shared/utils/access.ts': "export const access = defineAccess({ permissions: ['orders.read', 'orders.refund'], roles: { admin: '*', client: ['orders.read'] } })\n",
		'shared/types/access.d.ts': 'import type { access } from "../utils/access"\ndeclare module "@meekojs/meeko/framework" { interface MeekoAccess { definition: typeof access } }\n',
		'server/types/session.d.ts': 'import type { Role } from "@meekojs/meeko/framework"\ndeclare module "@meekojs/meeko/server" { interface MeekoSession { role: Role } }\n',
		'server/runtime.ts': 'export default defineServerRuntime(() => ({ auth: { access, roles: ({ session }) => session.current?.data.role } }))\n',
		'server/api/refund.post.ts': "export default defineApiRoute({ auth: { can: ['orders.read', 'orders.refund'] }, status: 204, handler: async () => {} })\n",
		'app/composables/useCanRefund.ts': menu('orders.refund'),
		[page]: `<script server lang="ts">\n\tawait requirePermission('orders.read')\n\texport const refunds = await hasPermission('orders.refund')\n</script>\n\n<template>\n\t<p if="refunds">{String(useCanRefund())}</p>\n</template>\n`,
	})
	assert.deepEqual(await checkFrameworkProject(root), [])
	await writeProjectFiles(root, { 'app/composables/useCanRefund.ts': menu('orders.refun') })
	assert.match(await failure(root), /useCanRefund\.ts.*TS2345/s)
})
