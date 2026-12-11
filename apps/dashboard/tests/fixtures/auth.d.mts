import type { Page } from 'playwright-core'

/** The types of `auth.mjs`, for the tests that type-check (`meeko check`). */
export interface TestAdmin {
	username: string
	password: string
	hash: string
}

export interface RunningDashboard {
	origin: string
	logs: () => string
	stop: () => Promise<void>
}

export function testAdmin(username?: string): Promise<TestAdmin>
export function adminEnv(admin: TestAdmin): { ADMIN_USERNAME: string; ADMIN_PASSWORD_HASH: string }
export function freePort(): Promise<number>
export function startDashboard(env: Record<string, string | undefined>): Promise<RunningDashboard>
export function sessionHeaders(page: Page, origin: string): Promise<{ origin: string; cookie: string; 'x-meeko-csrf': string }>
export function login(page: Page, origin: string, admin: TestAdmin, next?: string): Promise<void>
