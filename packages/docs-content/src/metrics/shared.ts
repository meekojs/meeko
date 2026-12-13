// What the public sites and the dashboard share about the metrics of the documentation: the limits,
// the normalization of a query and of a path, the detection of evident bots and the schemas of the
// collection endpoints. The browser imports it too, so it depends only on Valibot and on the browser
// half of the core's analytics.
import { isSensitiveText } from '@meekojs/meeko/analytics'
import * as v from 'valibot'

import type { DocsLocale } from '../locale'

import { docsLocales, splitLocalePath } from '../locale'
import { routePath } from '../moderation/shared'

export { isBotRequest } from '@meekojs/meeko/analytics'

/** A public site whose metrics are collected. */
export type MetricsSite = 'i18n' | 'site' | 'ui'

/** The sites in display order. */
export const metricsSites: readonly MetricsSite[] = ['site', 'ui', 'i18n']

/**
 * Limits of what is stored, the same as the CHECK constraints of `docs_feedback`, `docs_searches` and
 * `docs_page_views`: a query is cut to `query` characters, a comment holds at most `comment`.
 */
export const metricsLimits = Object.freeze({ query: 120, comment: 2000, path: 512, results: 10_000 })

/**
 * A search query as it is stored and counted: trimmed, its whitespace collapsed, in lowercase and cut
 * to {@link metricsLimits}.query characters. `''` when nothing is left, which is never stored.
 *
 * @example
 * ```ts
 * normalizeQuery('  Define   Model ') // 'define model'
 * ```
 */
export function normalizeQuery(query: string): string {
	return query.replace(/\s+/g, ' ').trim().toLocaleLowerCase('es').slice(0, metricsLimits.query).trim()
}

/**
 * Whether a search query looks like personal data or a secret pasted by mistake, so it must not be
 * stored: an email, a phone number, a URL with credentials or with a secret in its query, a Bearer
 * or Basic token, an API key, a JWT, a private key or any long string of high entropy. It is checked
 * on the whole query, before {@link normalizeQuery} cuts it, and nothing about it is logged.
 *
 * @example
 * ```ts
 * isSensitiveQuery('define model') // false
 * isSensitiveQuery('ana@example.com') // true
 * isSensitiveQuery('Bearer abc123def456ghi789') // true
 * ```
 */
export const isSensitiveQuery: (query: string) => boolean = isSensitiveText

/**
 * The query to store for `query`, or `''` when nothing must be stored: empty, or personal data or a
 * secret ({@link isSensitiveQuery}, checked before the query is cut).
 *
 * @example
 * ```ts
 * storedQuery('  Define Model ') // 'define model'
 * storedQuery('ana@example.com') // ''
 * ```
 */
export function storedQuery(query: string): string {
	return isSensitiveQuery(query) ? '' : normalizeQuery(query)
}

/**
 * Whether the metrics are collected according to `env`: always, unless `DOCS_METRICS` is `off`,
 * `0`, `false` or `no`. Without `DATABASE_URL` nothing is stored anyway.
 *
 * @example
 * ```ts
 * metricsEnabled({ DOCS_METRICS: 'off' }) // false
 * ```
 */
export function metricsEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
	const value = env.DOCS_METRICS?.trim().toLowerCase()
	return !(value === 'off' || value === '0' || value === 'false' || value === 'no')
}

const pathPattern = /^\/[^?#\s]*$/

/**
 * The page that `href` reaches as the metrics name it: the path the router of Meeko matches, with
 * its normalization ({@link routePath} of the moderation), so `/docs/api/?x#y`, `/docs//api` and
 * `/docs/%61pi` are all `/docs/api`. `null` when it is not a path of the site (`https://…`, a
 * relative path), the router matches nothing with it, it has spaces or it is longer than
 * {@link metricsLimits}.path.
 *
 * @example
 * ```ts
 * metricPath('/docs/signal/#uso') // '/docs/signal'
 * metricPath('/en//playground') // '/en/playground'
 * metricPath('https://otro.example/') // null
 * ```
 */
export function metricPath(href: string): string | null {
	if (!href.startsWith('/') || href.length > metricsLimits.path * 2) return null
	const path = routePath(href)
	if (path === null || !pathPattern.test(path) || path.length > metricsLimits.path) return null
	return path
}

/**
 * The page that `href` reaches and its language: with `localized`, a public URL under `/en/` is
 * English and its path loses the prefix (`/en/docs/api` → `en`, `/docs/api`); otherwise, and for any
 * other URL, it is Spanish. The path is normalized as {@link metricPath} does; `null` when it is not
 * a path of the site.
 */
export function metricLocalePath(href: string, localized = false): { readonly locale: DocsLocale; readonly path: string } | null {
	const path = metricPath(href)
	if (path === null) return null
	if (!localized) return { locale: 'es', path }
	return splitLocalePath(path)
}

const path = v.pipe(v.string(), v.maxLength(metricsLimits.path * 2), v.startsWith('/'))

/** Body of `POST /api/docs/views`: the page shown. */
export const viewInput = v.object({ path })

/**
 * Body of `POST /api/docs/search`: the query, the language of the page (Spanish by default) and,
 * for the local filter of ui and i18n, how many pages it matched. The site counts the results of its own search and ignores `results`.
 */
export const searchInput = v.object({
	q: v.pipe(v.string(), v.maxLength(1000)),
	/** The language of the page that searched; Spanish when absent. */
	locale: v.optional(v.picklist(docsLocales)),
	results: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(metricsLimits.results))),
})

/**
 * Body of `POST /api/docs/feedback`, as JSON or as a native form (`helpful` arrives as `"true"`):
 * the page, whether it helped and an optional comment of up to 2000 characters.
 */
export const feedbackInput = v.object({
	path,
	helpful: v.boolean('Elige «Sí» o «No».'),
	comment: v.optional(v.pipe(v.string(), v.maxLength(metricsLimits.comment, `Usa como mucho ${metricsLimits.comment} caracteres.`)), ''),
})

/** Answer of `POST /api/docs/feedback`: whether it was stored (`false` without a database). */
export const feedbackSaved = v.object({ saved: v.boolean() })

export type ViewInput = v.InferOutput<typeof viewInput>
export type SearchInput = v.InferOutput<typeof searchInput>
export type FeedbackInput = v.InferOutput<typeof feedbackInput>
export type FeedbackSaved = v.InferOutput<typeof feedbackSaved>
