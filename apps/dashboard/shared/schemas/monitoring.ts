// The public contract of the error monitoring: the batch that `MEEKO_MONITORING_URL` of
// @meekojs/meeko sends (`ErrorReportBatch`) and what the ingestion answers. Every limit is a bit
// above what the core sends, so a newer core that sends a little more is still accepted.
import { maxPerformanceBucket, monitoringKinds, monitoringStatuses, performanceMetrics } from 'meeko-docs-content/monitoring/shared'
import * as v from 'valibot'

/** Distinct errors one batch may carry; the core sends at most 50. */
export const maxReportsPerBatch = 100

/** Metrics and routes one batch may carry; the core sends at most 200. */
export const maxPerformanceReportsPerBatch = 400

const text = (max: number) => v.pipe(v.string(), v.maxLength(max))
const label = (max: number) => v.pipe(v.string(), v.regex(/^[\w.:@/+-]+$/), v.maxLength(max))

export const errorReportSchema = v.object({
	kind: v.picklist(monitoringKinds),
	name: v.pipe(text(200), v.minLength(1)),
	message: text(2000),
	stack: v.optional(text(16_000)),
	fingerprint: v.pipe(v.string(), v.regex(/^[0-9a-f]{8,64}$/)),
	requestId: label(100),
	path: v.optional(v.pipe(v.string(), v.startsWith('/'), v.maxLength(2000))),
	count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
	// The time of the dashboard counts; the batch's own times are accepted and ignored.
	firstSeen: v.optional(v.string()),
	lastSeen: v.optional(v.string()),
})

const measures = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000))
const performanceBucketSchema = v.tuple([v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(maxPerformanceBucket)), measures])

export const performanceReportSchema = v.object({
	metric: v.picklist(performanceMetrics),
	// A pattern: `/products/[id]`, `GET /api/users/[id]` or `rpc users.get`. One with a query is refused.
	route: v.pipe(v.string(), v.regex(/^(?:(?:[A-Z]+ )?\/|rpc )[^?#]*$/), v.maxLength(500)),
	buckets: v.pipe(v.array(performanceBucketSchema), v.minLength(1), v.maxLength(maxPerformanceBucket + 1)),
})

export const errorBatchSchema = v.object({
	version: v.literal(1),
	app: text(100),
	environment: label(32),
	release: v.optional(label(100)),
	platform: v.optional(label(32)),
	dropped: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	reports: v.pipe(v.array(errorReportSchema), v.maxLength(maxReportsPerBatch)),
	// Only with MEEKO_MONITORING_SAMPLE, from @meekojs/meeko 2.0.
	performance: v.optional(v.pipe(v.array(performanceReportSchema), v.maxLength(maxPerformanceReportsPerBatch))),
})

export type ErrorBatchInput = v.InferOutput<typeof errorBatchSchema>

export const ingestResult = v.object({ project: v.string(), issues: v.number() })

// The screens of the errors: the list of the issues with its filters, the detail of one issue and
// its status. Dates travel as ISO 8601 strings.

/** Issues per page of the list. */
export const issuePageSize = 25

const id = v.pipe(v.number(), v.integer(), v.minValue(1))
const isoDate = v.string()

export const issueStatusSchema = v.picklist(monitoringStatuses)
export const issueStatusFilterSchema = v.picklist([...monitoringStatuses, 'all'])

export const issueListInput = v.object({
	project: v.optional(v.pipe(v.string(), v.maxLength(64)), ''),
	status: v.optional(issueStatusFilterSchema, 'open'),
	q: v.optional(v.pipe(v.string(), v.maxLength(200)), ''),
	page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)), 1),
})

const issueFields = {
	id,
	project: v.string(),
	environment: v.string(),
	kind: v.picklist(monitoringKinds),
	name: v.string(),
	message: v.string(),
	status: issueStatusSchema,
	occurrences: v.number(),
	firstSeen: isoDate,
	lastSeen: isoDate,
	firstRelease: v.nullable(v.string()),
	lastRelease: v.nullable(v.string()),
	lastPath: v.nullable(v.string()),
}

export const issueRowSchema = v.object({ ...issueFields, trend: v.pipe(v.array(v.number()), v.readonly()) })

export const monitoringProjectRowSchema = v.object({ name: v.string(), open: v.number(), lastReportAt: v.nullable(isoDate) })

export const issueListSchema = v.object({
	items: v.array(issueRowSchema),
	total: v.number(),
	page: v.number(),
	pageSize: v.number(),
	projects: v.array(monitoringProjectRowSchema),
})

export const issueGetInput = v.object({ id })

export const issueDetailSchema = v.object({
	...issueFields,
	stack: v.nullable(v.string()),
	fingerprint: v.string(),
	lastPlatform: v.nullable(v.string()),
	lastRequestId: v.nullable(v.string()),
	resolvedAt: v.nullable(isoDate),
	/** Why its status last changed, if whoever changed it said so. */
	statusNote: v.nullable(v.string()),
	days: v.pipe(v.array(v.object({ day: v.string(), occurrences: v.number() })), v.readonly()),
})

/** Longest note of a status change, the same for the screen and the MCP server. */
export const maxStatusNoteLength = 1000

/** Why a status changed: plain text, which the change keeps and an empty one clears. */
export const statusNoteSchema = v.pipe(v.string(), v.trim(), v.maxLength(maxStatusNoteLength, 'validation.max1000'))

export const issueNoteInput = v.object({ note: statusNoteSchema })

export const issueStatusInput = v.object({ id, status: issueStatusSchema, note: v.optional(statusNoteSchema) })

export type IssueRow = v.InferOutput<typeof issueRowSchema>
export type IssueList = v.InferOutput<typeof issueListSchema>
export type IssueListInput = v.InferOutput<typeof issueListInput>
export type IssueDetail = v.InferOutput<typeof issueDetailSchema>
export type IssueStatus = v.InferOutput<typeof issueStatusSchema>

// The screen of the performance: what each route of a project took in the last days.

/** Ranges the screen offers, in days up to today; the histograms are kept for 90. */
export const performanceRanges = [7, 30, 90] as const

export const performanceInput = v.object({
	/** Without a project, or with one that does not exist, the first one by name. */
	project: v.optional(v.pipe(v.string(), v.maxLength(64)), ''),
	/** Without an environment, `production` if it has measures, or else the first one. */
	environment: v.optional(v.pipe(v.string(), v.maxLength(32)), ''),
	days: v.optional(v.picklist(performanceRanges), 7),
})

/** Milliseconds, or thousandths of CLS. */
export const performanceSummarySchema = v.object({ samples: v.number(), p50: v.number(), p75: v.number(), p95: v.number() })

export const routePerformanceSchema = v.object({
	route: v.string(),
	server: v.nullable(performanceSummarySchema),
	lcp: v.nullable(performanceSummarySchema),
	inp: v.nullable(performanceSummarySchema),
	cls: v.nullable(performanceSummarySchema),
})

export const performanceSchema = v.object({
	projects: v.array(v.string()),
	project: v.string(),
	environments: v.array(v.string()),
	environment: v.string(),
	days: v.picklist(performanceRanges),
	/** The routes of the pages, the most measured first. */
	pages: v.array(routePerformanceSchema),
	/** The endpoints of API and RPC, and the native forms. */
	endpoints: v.array(routePerformanceSchema),
})

export type PerformanceSummary = v.InferOutput<typeof performanceSummarySchema>
export type RoutePerformance = v.InferOutput<typeof routePerformanceSchema>
export type PerformanceView = v.InferOutput<typeof performanceSchema>
export type PerformanceInput = v.InferOutput<typeof performanceInput>
