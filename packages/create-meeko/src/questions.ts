import { createInterface } from 'node:readline/promises'

/** Directory created when none is given. */
export const defaultDirectory = 'meeko-app'

/** What `create-meeko` creates. */
export interface ProjectChoices {
	readonly directory: string
	readonly ui: boolean
	readonly i18n: boolean
	readonly docker: boolean
}

/** What the arguments already chose; the rest is asked. */
export type GivenChoices = { readonly [Choice in keyof ProjectChoices]?: ProjectChoices[Choice] | undefined }

/** Where the questions are written and the answers read from. */
export interface Terminal {
	readonly input: NodeJS.ReadableStream
	readonly output: NodeJS.WritableStream
}

const affirmative = new Set(['s', 'si', 'sí', 'y', 'yes'])
const negative = new Set(['', 'n', 'no'])

/**
 * Asks what `given` does not say: `undefined` if the user cancels with Ctrl+C or closes the input.
 * @param checkDirectory Rejects a directory that cannot hold the project, before the other questions.
 */
export async function askChoices(given: GivenChoices, { input, output }: Terminal, checkDirectory: (directory: string) => Promise<unknown>): Promise<ProjectChoices | undefined> {
	const prompt = createInterface({ input, output })
	// Closing the interface leaves a pending question unsettled: only its signal rejects it.
	const cancel = new AbortController()
	prompt.on('SIGINT', () => cancel.abort())
	prompt.on('close', () => cancel.abort())
	const ask = async (question: string): Promise<string> => (await prompt.question(question, { signal: cancel.signal })).trim()
	/** A yes or no question whose default is no. */
	const confirm = async (question: string): Promise<boolean> => {
		for (;;) {
			const answer = (await ask(`${question} (s/N): `)).toLowerCase()
			if (affirmative.has(answer)) return true
			if (negative.has(answer)) return false
			output.write('Responde s o n.\n')
		}
	}
	try {
		const directory = given.directory ?? ((await ask(`Nombre del proyecto (${defaultDirectory}): `)) || defaultDirectory)
		await checkDirectory(directory)
		return {
			directory,
			ui: given.ui ?? (await confirm('¿Añadir componentes de interfaz (@meekojs/ui)?')),
			i18n: given.i18n ?? (await confirm('¿Añadir idiomas, inglés y español (@meekojs/i18n)?')),
			docker: given.docker ?? (await confirm('¿Añadir el despliegue con Docker?')),
		}
	} catch (error) {
		if (!cancel.signal.aborted) throw error
		output.write('\n')
		return undefined
	} finally {
		prompt.close()
	}
}
