import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Package managers that can create a project and install it. */
const packageManagerNames = ['npm', 'pnpm', 'yarn', 'bun'] as const

/** Name of a package manager. */
export type PackageManagerName = (typeof packageManagerNames)[number]

/** A package manager, with its version when it is known. */
export interface PackageManager {
	readonly name: PackageManagerName
	readonly version?: string
}

/** What a new project assumes when nothing says otherwise: it comes with Node. */
export const defaultPackageManager: PackageManager = { name: 'npm' }

/** Reads `name@version` (`packageManager`, with its optional hash) or `name/version` (a user agent). */
export function parsePackageManager(value: unknown): PackageManager | undefined {
	const match = typeof value === 'string' ? /^([a-z]+)(?:[@/](\d+\.\d+\.\d+[\w.-]*))?/.exec(value) : null
	const name = packageManagerNames.find((candidate) => candidate === match?.[1])
	return name && { name, ...(match?.[2] ? { version: match[2] } : {}) }
}

/**
 * The package manager that launched this process, from its `npm_config_user_agent`
 * (`pnpm/12.14.0 npm/? node/v24…`); npm without one.
 */
export function launchingPackageManager(): PackageManager {
	// Set by the package manager that launched the command, never by a build task: Turborepo must not hash it.
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	return parsePackageManager(process.env.npm_config_user_agent) ?? defaultPackageManager
}

const lockfiles: Readonly<Record<string, PackageManagerName>> = { 'package-lock.json': 'npm', 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun' }

/** Names of the lockfiles of every package manager. */
export const lockfileNames: readonly string[] = Object.keys(lockfiles)

/**
 * The package manager of a folder: the one its `packageManager` field declares, the one of its
 * lockfile or, without either, `launched`.
 * @param entries Names of the files in the folder.
 * @param declared The `packageManager` field of its `package.json`.
 */
export function projectPackageManager(entries: readonly string[], declared: unknown, launched: PackageManager): PackageManager {
	const locked = entries.map((entry) => lockfiles[entry]).find((name) => name !== undefined)
	const fromProject = parsePackageManager(declared) ?? (locked && { name: locked })
	// The version of the launcher is only known to be right for its own manager.
	return fromProject && fromProject.name !== launched.name ? fromProject : { ...launched, ...fromProject }
}

/** The package manager of the project in `directory`, which has a `package.json`; see {@link projectPackageManager}. */
export async function directoryPackageManager(directory: string, launched: PackageManager): Promise<PackageManager> {
	const { packageManager } = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8')) as { packageManager?: unknown }
	return projectPackageManager(await readdir(directory), packageManager, launched)
}

/** The `packageManager` field for a new `package.json`; nothing for npm, which does not read it, or without a version. */
export function packageManagerField({ name, version }: PackageManager): { packageManager?: string } {
	return name === 'npm' || version === undefined ? {} : { packageManager: `${name}@${version}` }
}

/** Commands of a package manager, as a person or a workflow types them. */
export interface PackageManagerCommands {
	readonly lockfile: string
	readonly install: string
	/** Installs exactly what the lockfile says. */
	readonly frozenInstall: string
	/** Looks for known vulnerabilities in the production dependencies. */
	readonly audit: string
	/** Runs a script of `package.json`. */
	run(script: string): string
	/** Runs a binary of the dependencies. */
	exec(command: string): string
}

/** The commands of `manager`. Yarn changed two of them after its version 1. */
export function packageManagerCommands({ name, version }: PackageManager): PackageManagerCommands {
	const run = (script: string): string => `${name} run ${script}`
	switch (name) {
		case 'npm':
			return { lockfile: 'package-lock.json', install: 'npm install', frozenInstall: 'npm ci', audit: 'npm audit --omit=dev', run, exec: (command) => `npx ${command}` }
		case 'pnpm':
			return { lockfile: 'pnpm-lock.yaml', install: 'pnpm install', frozenInstall: 'pnpm install --frozen-lockfile', audit: 'pnpm audit --prod', run, exec: (command) => `pnpm exec ${command}` }
		case 'bun':
			return { lockfile: 'bun.lock', install: 'bun install', frozenInstall: 'bun install --frozen-lockfile', audit: 'bun audit --production', run, exec: (command) => `bunx ${command}` }
		case 'yarn': {
			const classic = version?.startsWith('1.') === true
			return { lockfile: 'yarn.lock', install: 'yarn install', frozenInstall: `yarn install ${classic ? '--frozen-lockfile' : '--immutable'}`, audit: classic ? 'yarn audit --groups dependencies' : 'yarn npm audit --recursive --environment production', run, exec: run }
		}
	}
}
