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
