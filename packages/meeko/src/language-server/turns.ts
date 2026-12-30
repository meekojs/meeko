import type { CancellationToken } from 'vscode-languageserver/node'

import { LSPErrorCodes, ResponseError } from 'vscode-languageserver/node'

import { t } from './l10n'

/** Cede el turno a las demás peticiones si ya toca, y lanza un error si se canceló la que trabaja. */
export type Turn = () => Promise<void>

/** Cuánto puede trabajar seguida una petición larga, en milisegundos. */
const turnLength = 40

/** Los turnos de una petición. */
export function turnsOf(token: Pick<CancellationToken, 'isCancellationRequested'> | undefined): Turn {
	let start = performance.now()
	return async () => {
		if (performance.now() - start >= turnLength) {
			// A message that waits needs one step to be read and another to be handled.
			for (let step = 0; step < 2; step++) await new Promise((resolve) => setTimeout(resolve, 0))
			start = performance.now()
		}
		if (token?.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, t('The request was cancelled.'))
	}
}

/**
 * Lo que el editor espera con el archivo sin guardar, como el formato. Las comprobaciones, que
 * ocupan el hilo cientos de milisegundos seguidos, no empiezan ni siguen hasta que termina.
 */
export class Foreground {
	private readonly running = new Set<Promise<unknown>>()

	/** Da prioridad a un trabajo hasta que termina. */
	run<T>(work: Promise<T>): Promise<T> {
		this.running.add(work)
		const done = (): void => void this.running.delete(work)
		work.then(done, done)
		return work
	}

	/** Los turnos de una comprobación: además de cederlos, espera a lo que tiene prioridad. `token` la cancela si ya no hace falta. */
	turns(token?: Pick<CancellationToken, 'isCancellationRequested'>): Turn {
		const cede = turnsOf(token)
		return async () => {
			do {
				await Promise.allSettled(this.running)
				await cede()
			} while (this.running.size)
		}
	}
}
