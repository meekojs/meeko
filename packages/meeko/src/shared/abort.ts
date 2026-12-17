/** Whether `error` is the cancellation of `signal`, and not a failure of the work that it stopped. */
export function isAbortOf(error: unknown, signal: AbortSignal | undefined): boolean {
	return signal?.aborted === true && (error === signal.reason || (error instanceof Error && error.name === 'AbortError'))
}
