import { rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const HELD = new Set(['EACCES', 'EBUSY', 'ENOTEMPTY', 'EPERM'])
const RETRY_DELAY = 200
const ATTEMPTS = 25

/**
 * Deletes `directory` if it exists. A server, watcher or browser that just closed can keep handles open for a
 * moment on Windows, and Bun ignores the `maxRetries` of `rm`, so the retries are made here.
 */
export async function removeDirectory(directory: string): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await rm(directory, { recursive: true, force: true })
			return
		} catch (error) {
			if (attempt === ATTEMPTS || !HELD.has((error as NodeJS.ErrnoException).code ?? '')) throw error
			await delay(RETRY_DELAY)
		}
	}
}
