// The public contract of the error monitoring: the batch that `MEEKO_MONITORING_URL` of
// @meekojs/meeko sends (`ErrorReportBatch`) and what the ingestion answers. Every limit is a bit
// above what the core sends, so a newer core that sends a little more is still accepted.
import { monitoringKinds, monitoringStatuses } from 'meeko-docs-content/monitoring/shared'
import * as v from 'valibot'

/** Distinct errors one batch may carry; the core sends at most 50. */
export const maxReportsPerBatch = 100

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

export const errorBatchSchema = v.object({
	version: v.literal(1),
	app: text(100),
	environment: label(32),
	release: v.optional(label(100)),
	platform: v.optional(label(32)),
	dropped: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	reports: v.pipe(v.array(errorReportSchema), v.maxLength(maxReportsPerBatch)),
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
	days: v.pipe(v.array(v.object({ day: v.string(), occurrences: v.number() })), v.readonly()),
})

export const issueStatusInput = v.object({ id, status: issueStatusSchema })

export type IssueRow = v.InferOutput<typeof issueRowSchema>
export type IssueList = v.InferOutput<typeof issueListSchema>
export type IssueListInput = v.InferOutput<typeof issueListInput>
export type IssueDetail = v.InferOutput<typeof issueDetailSchema>
export type IssueStatus = v.InferOutput<typeof issueStatusSchema>
