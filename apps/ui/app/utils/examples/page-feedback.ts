const pageFeedback = `<UIPageFeedback />`

/** Ejemplos copiables de la página de page-feedback, en español. */
export const pageFeedbackExamples = {
	pageFeedback,
	send: `<UIPageFeedback title="¿Resolvió tu duda?" bind:comment="false"
  bind:send="async ({ helpful }) => (await rpc.answers.save({ helpful })).saved" />`,
}

/** The copyable examples of the page-feedback page, in English. */
export const pageFeedbackEnglishExamples = {
	pageFeedback,
	send: `<UIPageFeedback title="Did it solve your question?" bind:comment="false"
  bind:send="async ({ helpful }) => (await rpc.answers.save({ helpful })).saved" />`,
}
