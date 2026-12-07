import type { I18n } from '@meekojs/i18n'

import type { IssueDetail } from '../../shared/schemas/monitoring'

/**
 * A Markdown code block whose fence is longer than any run of backticks in `text`, so a reported
 * text cannot close it and write outside of it.
 */
export function fenced(text: string): string {
	const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length))
	const fence = '`'.repeat(Math.max(3, longest + 1))
	return `${fence}\n${text}\n${fence}`
}

/** A reported value on one line: a line break or a control character cannot start a line of the task. */
const oneLine = (text: string) => text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')

/**
 * The task for Claude Code to fix an issue: the error, where and how often it happened, its latest
 * stack and the steps to follow, in the language of the page. Pasted inside the repository of the
 * application, it gives the agent what it cannot see from the code. What the application reported
 * (and, for a browser error, any visitor could have sent) goes inside fences, marked as data.
 */
export function issuePrompt(issue: IssueDetail, i18n: I18n, formatDate: (iso: string) => string): string {
	const { t } = i18n
	const lines = [
		t('monitoring.prompt.intro', { project: issue.project, environment: issue.environment }),
		t('monitoring.prompt.untrusted'),
		...(issue.kind === 'client' ? [t('monitoring.prompt.untrustedClient')] : []),
		'',
		`${t('monitoring.prompt.kind')}: ${t(`monitoring.kind.${issue.kind}`)}`,
		t('monitoring.prompt.occurrences', { count: issue.occurrences, lastSeen: formatDate(issue.lastSeen) }),
		...(issue.lastRelease ? [t('monitoring.prompt.release', { release: issue.lastRelease })] : []),
		...(issue.lastPath ? [t('monitoring.prompt.path', { path: oneLine(issue.lastPath) })] : []),
		'',
		`${t('monitoring.prompt.error')}:`,
		fenced(`${issue.name}: ${issue.message}`),
		'',
		...(issue.stack ? [t('monitoring.prompt.stack'), fenced(issue.stack)] : [t('monitoring.prompt.noStack')]),
		'',
		t('monitoring.prompt.steps'),
	]
	return lines.join('\n')
}
