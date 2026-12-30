// Deadlines of a server that closes. Without imports: `internal` reaches the browser too.

/** Waits for `promise` up to `timeout` milliseconds; a later rejection is ignored. */
export async function waitAtMost(promise: Promise<unknown>, timeout: number): Promise<void> {
	let deadline: ReturnType<typeof setTimeout> | undefined
	const expired = new Promise<void>((resolve) => (deadline = setTimeout(resolve, timeout)))
	try {
		await Promise.race([promise, expired])
	} finally {
		clearTimeout(deadline)
	}
}

/** Milliseconds for a whole close, with room to close the application after `shutdownTimeout`: 15 s at least. */
export function shutdownDeadline(shutdownTimeout: number): number {
	return Math.min(Math.max(shutdownTimeout + 5_000, 15_000), 2_147_483_647)
}
