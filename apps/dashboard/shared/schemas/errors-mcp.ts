// The inputs of the tools of the errors of the MCP server, with the JSON Schema that its clients read.
import { monitoringStatuses } from 'meeko-docs-content/monitoring/shared'
import * as v from 'valibot'

import { objectSchema } from './mcp-json-schema'
import { issuePageSize, performanceRanges } from './monitoring'

const maxProject = 64
const maxQuery = 200
const maxPage = 10_000
/** Errors one call of set_error_status may change: four pages of list_errors. */
export const maxStatusIds = 100
const maxNote = 1000
const maxEnvironment = 32
const statusFilters = [...monitoringStatuses, 'all'] as const
const id = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(Number.MAX_SAFE_INTEGER))

export const listErrorsInput = v.object({
	project: v.optional(v.pipe(v.string(), v.maxLength(maxProject))),
	status: v.optional(v.picklist(statusFilters), 'open'),
	query: v.optional(v.pipe(v.string(), v.maxLength(maxQuery))),
	page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxPage)), 1),
})
export const getErrorInput = v.object({ id })
export const setErrorStatusInput = v.object({
	ids: v.pipe(v.array(id), v.minLength(1), v.maxLength(maxStatusIds)),
	status: v.picklist(monitoringStatuses),
	note: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maxNote))),
})
export const getPerformanceInput = v.object({
	project: v.optional(v.pipe(v.string(), v.maxLength(maxProject))),
	environment: v.optional(v.pipe(v.string(), v.maxLength(maxEnvironment))),
	days: v.optional(v.picklist(performanceRanges), 7),
})

const idProperty = { type: 'integer', minimum: 1, description: 'The id of the error, as list_errors gives it.' }

/** The JSON Schema of each input, for `toJsonSchema` of the MCP server (`jsonSchemaOf`). */
export const errorsJsonSchemas = new Map<unknown, object>([
	[
		listErrorsInput,
		objectSchema({
			project: { type: 'string', maxLength: maxProject, description: 'Project name; all projects when omitted.' },
			status: { enum: statusFilters, default: 'open', description: 'Open by default.' },
			query: { type: 'string', maxLength: maxQuery, description: 'Text that the error name or message contains.' },
			page: { type: 'integer', minimum: 1, maximum: maxPage, default: 1, description: `Page of ${issuePageSize} errors.` },
		}),
	],
	[getErrorInput, objectSchema({ id: idProperty }, ['id'])],
	[
		setErrorStatusInput,
		objectSchema(
			{
				ids: { type: 'array', items: idProperty, minItems: 1, maxItems: maxStatusIds, description: 'The ids of the errors, as list_errors gives them.' },
				status: { enum: monitoringStatuses },
				note: { type: 'string', maxLength: maxNote, description: 'Why: the commit or the change that fixes them, or why they are ignored. Saved in each error; without it, the previous note is cleared.' },
			},
			['ids', 'status'],
		),
	],
	[
		getPerformanceInput,
		objectSchema({
			project: { type: 'string', maxLength: maxProject, description: 'Project name; the first one by name when omitted.' },
			environment: { type: 'string', maxLength: maxEnvironment, description: 'production when omitted and it has measures, or else the first one.' },
			days: { enum: performanceRanges, default: 7, description: 'Days up to today.' },
		}),
	],
])
