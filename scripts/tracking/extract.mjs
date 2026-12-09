import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const DATA_FILE = 'data.json'
const HASH_LENGTH = 8
const COMMIT_MARK = '@'
const FIELD_SEPARATOR = '|'
const UNKNOWN_KIND = 'otro'
const CONVENTIONAL_SUBJECT = /^([a-z]+)(?:\(([^)]*)\))?!?:\s*(.*)$/
const IDEAS_SECTION = /^## (\d{4}-\d{2}-\d{2}) — (.*)$/
const IDEAS_ENTRY = /^### (.*)$/
const IDEAS_WHAT = /\*\*Qué:\*\*\s*(.*)$/
const IDEAS_PRIORITY = /\*\*Prioridad:\*\*\s*(alta|media|baja)/i
const ROADMAP_FILE = 'docs/roadmap.md'
const ROADMAP_MILESTONE = /^## (\S+) — (.*)$/
const ROADMAP_DUE = /^- \*\*Fecha objetivo:\*\*\s*(\d{4}-\d{2}-\d{2})/
const ROADMAP_GOAL = /^- \*\*Meta:\*\*\s*(.*)$/
const ROADMAP_ITEM = /^- (?!\*\*)(.+)$/

function git(root, args) {
	return execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function lines(text) {
	return text.split('\n').filter(Boolean)
}

/** Lee las etiquetas de versión (`v1.2.3`) en orden ascendente. */
function readTags(root) {
	return lines(git(root, ['tag', '--list', 'v[0-9]*', '--sort=version:refname', `--format=%(refname:short)${FIELD_SEPARATOR}%(creatordate:unix)`])).map((line) => {
		const [name, ts] = line.split(FIELD_SEPARATOR)
		return { name, ts: Number(ts) }
	})
}

/** Asigna a cada commit la primera versión que lo contiene. */
function readVersions(root, tags) {
	const versions = new Map()
	let previous
	for (const tag of tags) {
		const range = previous ? `${previous}..${tag.name}` : tag.name
		for (const hash of lines(git(root, ['rev-list', '--no-merges', `--abbrev=${HASH_LENGTH}`, '--abbrev-commit', range]))) {
			if (!versions.has(hash)) versions.set(hash, tag.name)
		}
		previous = tag.name
	}
	return versions
}

/**
 * Convierte la salida de `git log --format=@%h|%at|%s --shortstat` en commits, del más antiguo al más reciente.
 * Cada commit lleva hash (`h`), fecha Unix (`t`), tipo (`k`), ámbito (`s`), mensaje (`m`), líneas añadidas (`a`) y eliminadas (`d`) y versión (`v`).
 */
export function parseLog(log, versions = new Map()) {
	const commits = []
	let current
	for (const line of log.split('\n')) {
		if (line.startsWith(COMMIT_MARK)) {
			const [h, ts, ...rest] = line.slice(COMMIT_MARK.length).split(FIELD_SEPARATOR)
			const subject = rest.join(FIELD_SEPARATOR)
			const [, k = UNKNOWN_KIND, s = '', m = subject] = CONVENTIONAL_SUBJECT.exec(subject) ?? []
			current = { a: 0, d: 0, h, k, m, s, t: Number(ts), v: versions.get(h) ?? '' }
			commits.push(current)
		} else if (current && line.includes('changed')) {
			current.a = Number(/(\d+) insertion/.exec(line)?.[1] ?? 0)
			current.d = Number(/(\d+) deletion/.exec(line)?.[1] ?? 0)
		}
	}
	return commits.reverse()
}

/** Extrae de `IDEAS.md` cada entrada con su fecha, sección, título, descripción y prioridad. */
export function parseIdeas(markdown) {
	const ideas = []
	let section
	let idea
	for (const line of markdown.split('\n')) {
		const sectionMatch = IDEAS_SECTION.exec(line)
		const entryMatch = IDEAS_ENTRY.exec(line)
		if (sectionMatch) {
			section = { date: sectionMatch[1], title: sectionMatch[2] }
			idea = undefined
		} else if (entryMatch && section) {
			idea = { date: section.date, group: section.title, p: '', title: entryMatch[1], what: '' }
			ideas.push(idea)
		} else if (idea) {
			idea.what ||= IDEAS_WHAT.exec(line)?.[1] ?? ''
			idea.p ||= IDEAS_PRIORITY.exec(line)?.[1].toLowerCase() ?? ''
		}
	}
	return ideas
}

/**
 * Extrae de `docs/roadmap.md` los hitos con su versión, título, fecha objetivo, meta y puntos.
 * Un punto cuyo título ya no está entre las ideas pendientes cuenta como hecho.
 */
export function parseRoadmap(markdown, ideas = []) {
	const pending = new Set(ideas.map((idea) => idea.title))
	const milestones = []
	let milestone
	for (const line of markdown.split('\n')) {
		const milestoneMatch = ROADMAP_MILESTONE.exec(line)
		if (milestoneMatch) {
			milestone = { due: '', goal: '', items: [], title: milestoneMatch[2], version: milestoneMatch[1] }
			milestones.push(milestone)
			continue
		}
		if (!milestone) continue
		const item = ROADMAP_ITEM.exec(line)?.[1].trim()
		if (item) milestone.items.push({ done: !pending.has(item), title: item })
		milestone.due ||= ROADMAP_DUE.exec(line)?.[1] ?? ''
		milestone.goal ||= ROADMAP_GOAL.exec(line)?.[1] ?? ''
	}
	return milestones
}

/** Reúne los datos de la página de seguimiento: etiquetas, commits, ideas pendientes y plan por versión. */
export function collect(root) {
	const tags = readTags(root)
	const log = git(root, ['log', '--no-merges', `--abbrev=${HASH_LENGTH}`, `--format=${COMMIT_MARK}%h${FIELD_SEPARATOR}%at${FIELD_SEPARATOR}%s`, '--shortstat'])
	const ideas = parseIdeas(readFileSync(join(root, 'IDEAS.md'), 'utf8'))
	const roadmap = join(root, ROADMAP_FILE)
	return {
		commits: parseLog(log, readVersions(root, tags)),
		generated: Math.floor(Date.now() / 1000),
		ideas,
		plan: existsSync(roadmap) ? parseRoadmap(readFileSync(roadmap, 'utf8'), ideas) : [],
		tags,
	}
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
	const outDir = process.argv[2]
	if (!outDir) {
		console.error('Uso: node scripts/tracking/extract.mjs <carpeta de salida>')
		process.exit(1)
	}
	const data = collect(resolve(dirname(fileURLToPath(import.meta.url)), '../..'))
	mkdirSync(outDir, { recursive: true })
	writeFileSync(join(outDir, DATA_FILE), JSON.stringify(data))
	const planned = data.plan.flatMap((milestone) => milestone.items)
	const done = planned.filter((item) => item.done)
	console.log(`${join(outDir, DATA_FILE)}: ${data.commits.length} commits, ${data.tags.length} versiones, ${data.ideas.length} ideas, ${planned.length} puntos planificados (${done.length} hechos)`)
	for (const item of done) console.log(`  hecho o renombrado: ${item.title}`)
}
