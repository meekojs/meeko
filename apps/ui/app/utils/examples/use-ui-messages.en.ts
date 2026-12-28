import type { useUiMessagesCode as spanish } from './use-ui-messages'

export const englishUseUiMessagesCode = {
	config: `export default defineMeekoConfig({
	i18n: { catalogs: { en: './i18n/en.json', es: './i18n/es.json', pt: './i18n/pt.json' }, defaultLocale: 'es' },
	modules: ['@meekojs/meeko/i18n/module', '@meekojs/ui'],
	ui: {
		messages: {
			// One of the ones that come with it, said your way.
			es: { form: { submit: 'Save changes' } },
			// Another language: what is missing is read in Spanish, or in that of \`locale\`.
			pt: { loadMore: { more: 'Carregar mais' }, select: { chosen: { one: '{count} escolhido', other: '{count} escolhidos' } } },
		},
	},
})`,
	own: `const { locale, messages, number, plural } = useUIMessages()

messages.common.close // “Close”, or what it is in the language of the page
number(1234.5, 2) // “1234,50” or “1,234.50”
plural(messages.select.chosen, 2) // “2 elegidos” or “2 chosen”`,
} satisfies typeof spanish
