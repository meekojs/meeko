// What the runs of the agent that start by themselves may spend in a day. A variable gives each kind
// of run its budget, in tokens weighted by their price; without it that kind never runs.
import type { Queryable } from '../db/pool'
import type { DocsAgentOptions } from './run'

import { usageSince } from '../db/agent-runs'
import { defaultMaxTokens } from './client'
import { maxRunInputTokens, maxRunOutputTokens, weightedInputTokens } from './run'

/** What an output token costs next to an uncached input token: 5 times as much in every current Claude model. */
export const outputWeight = 5

/** The window of a budget, in hours. */
const budgetHours = 24

/** What a run may spend past its limits: the turn that reaches one and the turn that finishes, each with a full response and its input. */
const overrunTokens = 2 * (defaultMaxTokens * outputWeight + 50_000)

/** A budget smaller than this is not worth a run: it would end before it proposed anything. */
export const minRunBudget = overrunTokens + 200_000

/** The environment a budget is read from. */
export type Env = Readonly<Record<string, string | undefined>>

/**
 * The daily budget in the variable `name`, or `null` when it is not set.
 * @throws {TypeError} When it is not an integer of at least {@link minRunBudget}.
 */
export function dailyBudget(env: Env, name: string): number | null {
	const value = env[name]?.trim()
	if (!value) return null
	const tokens = /^\d+$/.test(value) ? Number(value) : Number.NaN
	if (!(tokens >= minRunBudget && tokens <= 2 ** 31 - 1)) throw new TypeError(`${name} must be a whole number of tokens, at least ${minRunBudget}`)
	return tokens
}

/** What the runs started by `trigger` in the last {@link budgetHours} hours leave of `dailyTokens`, or `null` when it is less than {@link minRunBudget}. */
export async function budgetLeft(db: Queryable, trigger: string, dailyTokens: number): Promise<number | null> {
	const runs = await usageSince(db, trigger, budgetHours)
	// A run that died did not say what it spent, so it counts as the whole budget.
	const spent = runs.reduce((total, usage) => total + (usage ? weightedInputTokens(usage) + usage.outputTokens * outputWeight : dailyTokens), 0)
	const left = Math.floor(dailyTokens - spent)
	return left < minRunBudget ? null : left
}

/** The limits of a run that may spend `budget` tokens, weighted by their price: those of any run, scaled down. */
export function limitsWithin(budget: number): Required<Pick<DocsAgentOptions, 'maxInputTokens' | 'maxOutputTokens'>> {
	const share = Math.min(1, Math.max(0, budget - overrunTokens) / (maxRunInputTokens + maxRunOutputTokens * outputWeight))
	return { maxInputTokens: Math.floor(maxRunInputTokens * share), maxOutputTokens: Math.floor(maxRunOutputTokens * share) }
}
