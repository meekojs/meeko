import { computed, effect, onCleanup, onMounted, signal } from '@meekojs/meeko'

import type { Failure } from '../utils/errors'

import { encodedBytes, maxMarkdownBytes } from '../../shared/schemas/dashboard'
import { describeError } from '../utils/errors'
import { setUnsaved } from '../utils/unsaved'

/** Options of {@link useNewDocument}. */
export interface UseNewDocumentOptions {
	/** The Markdown the form starts with: creating asks for a different text. */
	readonly start: string
	/** The starting text may be created as it is, such as a draft that somebody reviewed. */
	readonly acceptStart?: boolean
	/** The question before leaving with a text that has not been created. */
	readonly leave: string
	/** Stores the document and says which source it is. */
	create(markdown: string): Promise<{ readonly id: number }>
	/** The address of the editor of the new source. */
	editorPath(id: number): string
}

/**
 * The form that writes a document that does not exist yet, such as a translation, a pending guide or a draft of the agent:
 * its text, its size, the creation and the question before leaving with it unsaved. Once created it
 * opens the editor of the new source.
 */
export function useNewDocument(options: UseNewDocumentOptions) {
	const text = signal(options.start)
	const creating = signal(false)
	const created = signal(false)
	const failure = signal<Failure | null>(null)

	// The text still being the one it started with is the usual mistake of pressing the button too soon.
	const changed = computed(() => text.value !== options.start)
	const dirty = computed(() => changed.value && !created.value)
	const bytes = computed(() => encodedBytes(text.value))
	const tooLarge = computed(() => bytes.value > maxMarkdownBytes)
	const canCreate = computed(() => (changed.value || options.acceptStart === true) && !tooLarge.value && !creating.value)

	// A reload or a closed tab asks here; a navigation of the app, in the plugin.
	const leave = (event: BeforeUnloadEvent) => {
		if (!dirty.value) return
		event.preventDefault()
		event.returnValue = ''
	}
	effect(() => setUnsaved(dirty.value ? options.leave : null))
	onMounted(() => window.addEventListener('beforeunload', leave))
	onCleanup(() => {
		setUnsaved(null)
		if (typeof window !== 'undefined') window.removeEventListener('beforeunload', leave)
	})

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault()
		if (!canCreate.value) return
		creating.value = true
		failure.value = null
		try {
			const source = await options.create(text.value)
			created.value = true
			setUnsaved(null)
			// The new source is edited like any other: a full load, as after the login.
			window.location.assign(options.editorPath(source.id))
		} catch (error) {
			failure.value = describeError(error)
			creating.value = false
		}
	}

	return { text, creating, failure, changed, bytes, tooLarge, canCreate, submit }
}
