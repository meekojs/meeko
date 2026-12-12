// `@meekojs/meeko/analytics`: analytics without cookies, the half of the browser and what both halves
// share. The collection and the tables live in `@meekojs/meeko/analytics/server`.
export { analyticsPlugin, sendFeedback, trackEvent } from './app/analytics/client'
export type { AnalyticsFeedback, AnalyticsPluginOptions } from './app/analytics/client'
export { isBotRequest, isSensitiveText, valueRange } from './shared/analytics'
export type { EventParams } from './shared/analytics'
