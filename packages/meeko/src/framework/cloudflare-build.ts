import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

import type { MeekoServerConfig } from '../modules/define-meeko-config'

import { loadTaskDefinition, taskInterval } from '../server/tasks/scheduler'
import { importNodeOutput } from './prerender'

type CloudflareConfig = Extract<MeekoServerConfig, { adapter: 'cloudflare' }>

/** Workers compatibility date that Meeko's workerd conformance suite runs with. */
export const cloudflareCompatibilityDate = '2026-10-19'
/** Durable Object binding of Socket rooms, read by the generated Worker. */
export const cloudflareSocketBinding = 'MEEKO_SOCKET'
/** Static assets directory inside the Cloudflare output. */
export const cloudflareAssetsDirectory = 'assets'
/** Prerendered pages live with the assets, under a prefix the Worker never serves publicly. */
export const cloudflarePrerenderDirectory = 'assets/_meeko/prerender'

const ownedFields = ['main', 'assets', 'no_bundle', 'find_additional_modules'] as const

/** The Cron Trigger that runs the tasks of `server/tasks`, and its period in milliseconds. */
export interface CloudflareTaskTrigger {
	readonly cron: string
	readonly every: number
}

const minute = 60_000
/**
 * Periods, in minutes, that divide the hour or the day: each event then falls on a multiple of its
 * period since the epoch, the boundary the turns of the tasks are counted from.
 */
const cronPeriods = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60, 120, 180, 240, 360, 480, 720, 1440]

function cronOf(minutes: number): string {
	if (minutes === 1) return '* * * * *'
	if (minutes < 60) return `*/${minutes} * * * *`
	if (minutes === 60) return '0 * * * *'
	if (minutes < 1440) return `0 */${minutes / 60} * * *`
	return '0 0 * * *'
}

/**
 * One Cron Trigger for every task: the longest period of {@link cronPeriods} that is not longer than
 * the shortest `every`, so no task misses a turn. None without tasks.
 */
export function taskTrigger(intervals: readonly number[]): CloudflareTaskTrigger | undefined {
	if (!intervals.length) return undefined
	const shortest = Math.min(...intervals)
	const minutes = cronPeriods.filter((period) => period * minute <= shortest).at(-1) ?? 1
	return { cron: cronOf(minutes), every: minutes * minute }
}

/**
 * Reads the `every` of the tasks from the built Node server, which the build already loads to
 * prerender, and returns their Cron Trigger; none without tasks. A task more frequent than a minute
 * is reported through `warn`: Cron Triggers run at most once a minute.
 */
export async function cloudflareTaskTrigger(root: string, server: string, warn: (text: string) => void = (text) => process.stderr.write(text)): Promise<CloudflareTaskTrigger | undefined> {
	const output = await importNodeOutput(root, server)
	const tasks = output.manifest?.server.tasks ?? []
	if (!tasks.length) return undefined
	const intervals = await Promise.all(tasks.map(async (task) => ({ name: task.name, every: taskInterval(await loadTaskDefinition(output.load, task), task.file) })))
	const frequent = intervals.filter(({ every }) => every < minute).map(({ name }) => name)
	if (frequent.length) warn(`[meeko] Aviso: en Cloudflare Workers las tareas se ejecutan desde un Cron Trigger, como mucho una vez por minuto, y estas tienen un every menor: ${frequent.join(', ')}.\n`)
	return taskTrigger(intervals.map(({ every }) => every))
}

/** Adds the Cron Trigger of the tasks to those of `server.wrangler.triggers`. */
function withTaskTrigger(triggers: unknown, trigger: CloudflareTaskTrigger): Record<string, unknown> {
	if (triggers === undefined) return { crons: [trigger.cron] }
	if (!isRecord(triggers)) throw new TypeError('server.wrangler.triggers must be an object')
	const crons = list(triggers.crons, 'triggers.crons').map(String)
	return { ...triggers, crons: [...new Set([...crons, trigger.cron])] }
}

function workerName(value: string | undefined): string {
	const name = (value ?? '')
		.toLowerCase()
		.replace(/^@[^/]+\//, '')
		.replace(/[^a-z0-9-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 63)
		.replace(/-+$/, '')
	return name || 'meeko-app'
}

async function packageName(root: string): Promise<string | undefined> {
	try {
		return (JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { name?: unknown }).name as string | undefined
	} catch {
		return undefined
	}
}

function list(value: unknown, label: string): unknown[] {
	if (value === undefined) return []
	if (!Array.isArray(value)) throw new TypeError(`server.wrangler.${label} must be an array`)
	return value
}

/**
 * The generated `wrangler.jsonc`: the bundled Worker, static assets read only
 * through the Worker, `nodejs_als`, the Socket room Durable Object with its
 * SQLite migration and, with tasks, their Cron Trigger, combined with the
 * application's extra fields.
 */
export async function wranglerConfig(root: string, config: CloudflareConfig | undefined, tasks?: CloudflareTaskTrigger): Promise<Record<string, unknown>> {
	const extra: Record<string, unknown> = { ...(config?.wrangler ?? {}) }
	for (const field of ownedFields) {
		if (field in extra) throw new TypeError(`server.wrangler.${field} is generated by Meeko and cannot be overridden`)
	}
	const className = config?.socketClassName ?? 'MeekoSocketRoom'
	const flags = [...new Set(['nodejs_als', ...list(extra.compatibility_flags, 'compatibility_flags').map(String)])]
	const durableObjects = (extra.durable_objects ?? {}) as { bindings?: unknown }
	if (typeof durableObjects !== 'object' || durableObjects === null) throw new TypeError('server.wrangler.durable_objects must be an object')
	const bindings = list(durableObjects.bindings, 'durable_objects.bindings') as Array<{ name?: unknown }>
	if (bindings.some((binding) => binding?.name === cloudflareSocketBinding)) {
		throw new TypeError(`server.wrangler.durable_objects.bindings cannot redefine ${cloudflareSocketBinding}`)
	}
	const classes = durableObjectClasses(extra, className)
	delete extra.compatibility_flags
	delete extra.durable_objects
	delete extra.migrations
	delete extra.exports
	return {
		name: config?.name ?? workerName(await packageName(root)),
		main: './worker.js',
		// worker.js is already bundled; Wrangler uploads exactly what was tested,
		// without attaching the asset files next to it as extra modules.
		no_bundle: true,
		find_additional_modules: false,
		compatibility_date: config?.compatibilityDate ?? cloudflareCompatibilityDate,
		compatibility_flags: flags,
		assets: {
			directory: `./${cloudflareAssetsDirectory}`,
			binding: 'ASSETS',
			// Every request reaches the Worker, which serves only manifest-listed files.
			run_worker_first: true,
			html_handling: 'none',
			not_found_handling: 'none',
		},
		...extra,
		...(tasks ? { triggers: withTaskTrigger(extra.triggers, tasks) } : {}),
		durable_objects: { ...durableObjects, bindings: [{ name: cloudflareSocketBinding, class_name: className }, ...bindings] },
		...classes,
	}
}

const socketMigrationTag = 'meeko-socket-v1'

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Whether a legacy migration creates the class, or renames or transfers another class into it. */
function createsClass(migration: Record<string, unknown>, className: string): boolean {
	const named = (key: string) => Array.isArray(migration[key]) && (migration[key] as unknown[]).includes(className)
	const target = (key: string) => Array.isArray(migration[key]) && (migration[key] as unknown[]).some((entry) => isRecord(entry) && entry.to === className)
	return named('new_sqlite_classes') || named('new_classes') || target('renamed_classes') || target('transferred_classes')
}

/**
 * Declares the Socket room class without touching a deployed history. Workers
 * use either the declarative `exports` map or the legacy `migrations` array.
 * `exports` entries are reconciled by name, so a missing one is added. Legacy
 * migrations are an ordered history recorded by tag: Meeko's own migration is
 * only generated for a Worker without one, and an existing history must
 * declare the class itself, appended at its end.
 */
function durableObjectClasses(extra: Record<string, unknown>, className: string): { migrations: unknown[] } | { exports: Record<string, unknown> } {
	const migrations = list(extra.migrations, 'migrations')
	if (extra.exports !== undefined && !isRecord(extra.exports)) throw new TypeError('server.wrangler.exports must be an object')
	const exportsMap = (extra.exports ?? {}) as Record<string, unknown>
	const exportedObjects = Object.values(exportsMap).some((entry) => isRecord(entry) && entry.type === 'durable-object')
	if (exportedObjects || exportsMap[className] !== undefined) {
		if (migrations.length) {
			throw new TypeError('server.wrangler cannot combine Durable Object exports with migrations; Cloudflare accepts only one of them per Worker')
		}
		const own = exportsMap[className]
		if (own === undefined) return { exports: { ...exportsMap, [className]: { type: 'durable-object', storage: 'sqlite' } } }
		if (!isRecord(own) || own.type !== 'durable-object' || (own.state !== undefined && own.state !== 'created')) {
			throw new TypeError(`server.wrangler.exports.${className} must be a live Durable Object entry, such as { "type": "durable-object", "storage": "sqlite" }`)
		}
		return { exports: exportsMap }
	}
	if (!migrations.length) return { ...(extra.exports === undefined ? {} : { exports: exportsMap }), migrations: [{ tag: socketMigrationTag, new_sqlite_classes: [className] }] }
	if (migrations.some((migration) => isRecord(migration) && createsClass(migration, className))) {
		return { ...(extra.exports === undefined ? {} : { exports: exportsMap }), migrations }
	}
	const tags = new Set(migrations.map((migration) => (isRecord(migration) ? migration.tag : undefined)))
	const tag = tags.has(socketMigrationTag) ? `${socketMigrationTag}-${migrations.length + 1}` : socketMigrationTag
	throw new TypeError(`server.wrangler.migrations does not create the Socket room class ${className}. Durable Object migrations are an ordered history ` + `that Meeko does not rewrite; append { "tag": "${tag}", "new_sqlite_classes": ["${className}"] } at the end of server.wrangler.migrations.`)
}

/** Serializes the generated configuration with a provenance comment. */
export function wranglerSource(config: Record<string, unknown>): string {
	return `// Generated by meeko build --adapter cloudflare; configure it in meeko.config.ts (server.wrangler).\n${JSON.stringify(config, null, 2)}\n`
}

/** Locates Wrangler's CLI from the project, then from Meeko's own installation. */
export function resolveWrangler(root: string): string | undefined {
	for (const base of [join(resolve(root), 'package.json'), import.meta.url]) {
		try {
			const manifest = createRequire(base).resolve('wrangler/package.json')
			const bin = join(dirname(manifest), 'bin', 'wrangler.js')
			if (existsSync(bin)) return bin
		} catch {
			/* Not installed from this location. */
		}
	}
	return undefined
}
