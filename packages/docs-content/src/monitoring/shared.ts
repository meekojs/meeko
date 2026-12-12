// What the error monitoring shares with the browser: plain constants, without the database.

/** The kinds of failure an issue can be. */
export const monitoringKinds = ['request', 'unhandledRejection', 'uncaughtException', 'client'] as const
export type MonitoringKind = (typeof monitoringKinds)[number]

/** What the dashboard decided about an issue. */
export const monitoringStatuses = ['open', 'resolved', 'ignored'] as const
export type MonitoringStatus = (typeof monitoringStatuses)[number]

/** Days of the trend of a listed issue, today included. */
export const issueTrendDays = 14
/** Days of the trend of an issue's detail, today included. */
export const issueDetailDays = 30

/** What the applications measure per route: the server's latency and the Web Vitals of its pages. */
export const performanceMetrics = ['server', 'lcp', 'inp', 'cls'] as const
export type PerformanceMetric = (typeof performanceMetrics)[number]
/** Days a histogram is kept, today included. */
export const performanceRetentionDays = 90
/** Metrics and routes a project may add in a day; the patterns of its routes are far fewer. */
export const maxPerformanceRoutes = 2000
/** Buckets of a histogram of @meekojs/meeko: from 0 to 120. */
export const maxPerformanceBucket = 120
