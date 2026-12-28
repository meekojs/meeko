import type { useKeydownCode as spanish } from './use-keydown'

export const englishUseKeydownCode = {
	bindings: `const writeTag = useKeydown([
	{ keys: ['Enter', ','], handler: addTag },
	// With a function, when it depends on more than the key.
	{ keys: ({ key }) => key === 'Backspace' && text.value === '', handler: removeLast },
	// The browser also does its own.
	{ keys: ['Tab'], handler: addTag, preventDefault: false },
])

<UIInput label="Tag" model="text" on:keydown="writeTag" />`,
} satisfies typeof spanish
