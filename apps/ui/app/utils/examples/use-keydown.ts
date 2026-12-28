/** Code of the page of `useKeydown`: what does not come from a <DocsExample>. */
export const useKeydownCode = {
	bindings: `const writeTag = useKeydown([
	{ keys: ['Enter', ','], handler: addTag },
	// Con una función, cuando depende de algo más que de la tecla.
	{ keys: ({ key }) => key === 'Backspace' && text.value === '', handler: removeLast },
	// El navegador también hace lo suyo.
	{ keys: ['Tab'], handler: addTag, preventDefault: false },
])

<UIInput label="Etiqueta" model="text" on:keydown="writeTag" />`,
}
