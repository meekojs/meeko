import type { CancellationToken } from 'vscode-languageserver/node'

import { LSPErrorCodes, ResponseError } from 'vscode-languageserver/node'

import { t } from './l10n'

/** Cede el turno a las demás peticiones si ya toca, y lanza un error si se canceló la que trabaja. */
export type Turn = () => Promise<void>

/** Cuánto puede trabajar seguida una petición larga, en milisegundos. */
const turnLength = 40

/** Los turnos de una petición. */
export function turnsOf(token: CancellationToken | undefined): Turn {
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
