/** Reconnections in a row that fail before an outage counts as one: some 15 seconds with the default delays. */
const OUTAGE_FAILURES = 5

/** A connection of a Socket client that failed, with the reconnections that failed right before it. */
export class SocketTransportError extends Error {
	constructor(private readonly previousFailures: number) {
		super('Socket transport error')
	}

	/** Whether the channel is down with this failure. True once per outage: neither before, when the client may still recover, nor on every retry after. */
	get startsOutage(): boolean {
		return this.previousFailures === OUTAGE_FAILURES
	}
}
