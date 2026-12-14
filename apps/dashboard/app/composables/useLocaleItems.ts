import type { UILocaleItem } from '@meekojs/ui/runtime'

import { computed } from '@meekojs/meeko'

/** The page in each language, for the language switch and its suggestion. */
export function useLocaleItems() {
	const i18n = useI18n()
	return computed<readonly UILocaleItem[]>(() => i18n.pageLocales().map((code) => ({ code, label: i18n.localeName(code), href: i18n.switchLocalePath(code), current: code === i18n.locale })))
}
