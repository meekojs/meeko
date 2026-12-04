// The rules of <UIQuestionnaire>, apart from the DOM so that they can be tested: what an answer is, when a question is
// answered, which one a submit stops at, and what the summary shows for each question.
import type { UIQuestionnaireAnswers, UIQuestionnaireItem, UIQuestionnaireOption } from '../components/Questionnaire/types'

/** An option as the form draws it: always with a `label`. */
export interface QuestionnaireChoice {
	readonly value: string
	readonly label: string
	readonly description?: string
	readonly disabled?: boolean
}

/** The options of a question, each a text or an object, all as objects with their `label`. */
export function questionnaireOptions(item: Pick<UIQuestionnaireItem, 'options'>): readonly QuestionnaireChoice[] {
	return (item.options ?? []).map((option: string | UIQuestionnaireOption) => (typeof option === 'string' ? { value: option, label: option } : { ...option, label: option.label ?? option.value }))
}

/** Whether an answer says something: text that is not blank, or at least one option chosen. */
export function questionnaireAnswered(value: string | readonly string[] | undefined): boolean {
	if (value === undefined) return false
	return typeof value === 'string' ? value.trim() !== '' : value.length > 0
}

/** The error of a question with its answer: `required` if it is mandatory and unanswered; `undefined` if it is fine. */
export function questionnaireError(item: Pick<UIQuestionnaireItem, 'required'>, value: string | readonly string[] | undefined): 'required' | undefined {
	return item.required === true && !questionnaireAnswered(value) ? 'required' : undefined
}

/** The position of the first question whose answer is not valid, or `-1` if every one is. */
export function questionnaireFirstInvalid(items: readonly UIQuestionnaireItem[], answers: UIQuestionnaireAnswers): number {
	return items.findIndex((item) => questionnaireError(item, answers[item.name]) !== undefined)
}

/** The answers of the questions that were answered, in the order of the questions: what the form sends. */
export function questionnaireClean(items: readonly UIQuestionnaireItem[], answers: UIQuestionnaireAnswers): UIQuestionnaireAnswers {
	const clean: Record<string, string | readonly string[]> = {}
	for (const item of items) {
		const value = answers[item.name]
		if (value !== undefined && questionnaireAnswered(value)) clean[item.name] = typeof value === 'string' ? value : [...value]
	}
	return clean
}

/** The options of a `multiple` question after choosing or clearing one, in the order of the options. */
export function questionnaireToggle(item: Pick<UIQuestionnaireItem, 'options'>, current: string | readonly string[] | undefined, value: string, on: boolean): readonly string[] {
	const chosen = new Set(Array.isArray(current) ? current : [])
	if (on) chosen.add(value)
	else chosen.delete(value)
	const order = questionnaireOptions(item).map((option) => option.value)
	return [...chosen].sort((a, b) => order.indexOf(a) - order.indexOf(b))
}

/** What the summary shows for an answer: the labels of the options chosen, the text written, or nothing. */
export function questionnaireSummary(item: UIQuestionnaireItem, value: string | readonly string[] | undefined): readonly string[] {
	if (!questionnaireAnswered(value)) return []
	const labels = new Map(questionnaireOptions(item).map((option) => [option.value, option.label]))
	const values = typeof value === 'string' ? [value] : (value ?? [])
	return item.type === 'text' ? values : values.map((entry) => labels.get(entry) ?? entry)
}

/** The text of a single answer as a string: an option, or the text. A list is not one. */
export function questionnaireText(value: string | readonly string[] | undefined): string {
	return typeof value === 'string' ? value : ''
}
