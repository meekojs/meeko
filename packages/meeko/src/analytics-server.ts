// `@meekojs/meeko/analytics/server`: the collection of the analytics without cookies, its PostgreSQL
// tables and their summary, for any client with a `query` like the one of `pg`.
export { analyticsInput } from './server/analytics/input'
export type { AnalyticsInput } from './server/analytics/input'
export { analyticsRateLimit, createAnalytics } from './server/analytics/collect'
export type { Analytics, AnalyticsDatabase, AnalyticsOptions } from './server/analytics/collect'
export { migrateAnalytics } from './server/analytics/tables'
export type { AnalyticsRange, AnalyticsSummary } from './server/analytics/summary'
