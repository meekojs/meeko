/** Code of the page of `useUIMessages`: what does not come from a <DocsExample>. */
export const useUiMessagesCode = {
	config: `export default defineMeekoConfig({
	i18n: { catalogs: { en: './i18n/en.json', es: './i18n/es.json', pt: './i18n/pt.json' }, defaultLocale: 'es' },
	modules: ['@meekojs/meeko/i18n/module', '@meekojs/ui'],
	ui: {
		messages: {
			// Uno de los que ya vienen, dicho a tu manera.
			es: { form: { submit: 'Guardar cambios' } },
			// Otro idioma: lo que falte se lee en español, o en el de \`locale\`.
			pt: { loadMore: { more: 'Carregar mais' }, select: { chosen: { one: '{count} escolhido', other: '{count} escolhidos' } } },
		},
	},
})`,
	own: `const { locale, messages, number, plural } = useUIMessages()

messages.common.close // «Cerrar» o «Close»
number(1234.5, 2) // «1234,50» o «1,234.50»
plural(messages.select.chosen, 2) // «2 elegidos» o «2 chosen»`,
}
