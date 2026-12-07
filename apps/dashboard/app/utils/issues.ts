import type { I18n } from '@meekojs/i18n'

import type { IssueDetail } from '../../shared/schemas/monitoring'

/**
 * The task for Claude Code to fix an issue: the error, where and how often it happened, its latest
 * stack and the steps to follow, in the language of the page. Pasted inside the repository of the
 * application, it gives the agent what it cannot see from the code.
 */
export function issuePrompt(issue: IssueDetail, i18n: I18n, formatDate: (iso: string) => string): string {
	const { t } = i18n
	const lines = [
		t('monitoring.prompt.intro', { project: issue.project, environment: issue.environment }),
		'',
		`${t('monitoring.prompt.error')}: ${issue.name}: ${issue.message}`,
		`${t('monitoring.prompt.kind')}: ${t(`monitoring.kind.${issue.kind}`)}`,
		t('monitoring.prompt.occurrences', { count: issue.occurrences, lastSeen: formatDate(issue.lastSeen) }),
		...(issue.lastRelease ? [t('monitoring.prompt.release', { release: issue.lastRelease })] : []),
		...(issue.lastPath ? [t('monitoring.prompt.path', { path: issue.lastPath })] : []),
		'',
		...(issue.stack ? [t('monitoring.prompt.stack'), '```', issue.stack, '```'] : [t('monitoring.prompt.noStack')]),
		'',
		t('monitoring.prompt.steps'),
	]
	return lines.join('\n')
}
