// The inputs of the MCP server of the errors, with the JSON Schema that its clients read.
import { monitoringStatuses } from 'meeko-docs-content/monitoring/shared'
import * as v from 'valibot'

import { jsonSchemaOf, objectSchema } from './mcp-json-schema'
import { issuePageSize } from './monitoring'

const maxProject = 64
const maxQuery = 200
const maxPage = 10_000
const statusFilters = [...monitoringStatuses, 'all'] as const
const id = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(Number.MAX_SAFE_INTEGER))

export const listErrorsInput = v.object({
	project: v.optional(v.pipe(v.string(), v.maxLength(maxProject))),
	status: v.optional(v.picklist(statusFilters), 'open'),
	query: v.optional(v.pipe(v.string(), v.maxLength(maxQuery))),
	page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(maxPage)), 1),
})
export const getErrorInput = v.object({ id })
export const setErrorStatusInput = v.object({ id, status: v.picklist(monitoringStatuses) })

const idProperty = { type: 'integer', minimum: 1, description: 'The id of the error, as list_errors gives it.' }

/** `toJsonSchema` of the MCP server. */
export const errorsMcpJsonSchema = jsonSchemaOf(
	new Map<unknown, object>([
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
		[setErrorStatusInput, objectSchema({ id: idProperty, status: { enum: monitoringStatuses } }, ['id', 'status'])],
	]),
)
