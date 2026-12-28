import type { UIStatus } from '@meekojs/ui/runtime'

import type { AgentAction, AgentRunRequestView, AgentRunRow, DivergenceState, DocsSite, Job, SourceKind, TranslationStatus } from '../../shared/schemas/dashboard'
import type { IssueStatus } from '../../shared/schemas/monitoring'

/** Names of the webs, as their headers call them: the same in every language. */
export const siteLabels: Readonly<Record<DocsSite, string>> = { site: 'Framework', ui: 'UI', i18n: 'i18n' }

/** The status of the badge of each state: attention for the ones that need a decision. Without one, plain. */
export const stateTones: Readonly<Record<DivergenceState, UIStatus | undefined>> = { git: undefined, same: undefined, edited: 'info', conflict: 'danger', missing: 'danger', database: undefined }

/** Badge tone of each status of a translation. */
export const translationTones: Readonly<Record<TranslationStatus, UIStatus | undefined>> = { translated: 'success', outdated: 'warning', missing: undefined }

/** Badge tone of each status of an issue: an open one needs attention. */
export const issueTones: Readonly<Record<IssueStatus, UIStatus | undefined>> = { open: 'danger', resolved: 'success', ignored: undefined }

/** Badge tone of each status of a job. */
export const jobTones: Readonly<Record<Job['status'], UIStatus>> = { running: 'info', succeeded: 'success', failed: 'danger' }

// Their names and descriptions are the catalog keys `labels.state.<state>`, `labels.stateHelp.<state>`,
// `labels.kind.<kind>` and `labels.job.<kind>` of app/locales/<locale>/common.json.
export const states: readonly DivergenceState[] = ['git', 'same', 'edited', 'conflict', 'missing', 'database']
export const sites: readonly DocsSite[] = ['site', 'ui', 'i18n']
export const kinds: readonly SourceKind[] = ['guide', 'reference', 'page', 'skill']

/** Badge tone of the status of a run of the agent. */
export const runTones: Readonly<Record<AgentRunRow['status'], UIStatus>> = { running: 'info', completed: 'success', failed: 'danger' }

/** Alert tone of the status of a run requested from the dashboard. */
export const requestTones: Readonly<Record<AgentRunRequestView['status'], UIStatus>> = { pending: 'info', running: 'info', completed: 'success', failed: 'danger' }

/** Badge tone of what the gate did with a proposal: the ones that need a person are not neutral. */
export const actionTones: Readonly<Record<AgentAction, UIStatus | undefined>> = { published: 'success', created: 'success', draft: 'warning', rejected: 'danger', unchanged: undefined }

/** The actions in the order the pages list them: what reached the site first, what needs a person last. */
export const agentActions: readonly AgentAction[] = ['published', 'created', 'draft', 'rejected', 'unchanged']
