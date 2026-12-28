import { defineServerMiddleware } from '@meekojs/meeko/server'

/**
 * The pages of pieces that UI 5 no longer has, and the one that explains what to use now. What has no replacement goes to
 * the index of components.
 */
export const retiredPages: Readonly<Record<string, string>> = {
	'/components/aspect-ratio': '/theming',
	'/components/attachment': '/components/file-input',
	'/components/bar-list': '/components/chart',
	'/components/blog-article': '/components/prose',
	'/components/bubble': '/components/message',
	'/components/code': '/components/prose',
	'/components/container': '/components/page',
	'/components/data-table': '/components/table',
	'/components/date-field': '/components/date-input',
	'/components/date-picker': '/components/date-input',
	'/components/date-range': '/components/date-input',
	'/components/disclosure': '/components/accordion',
	'/components/field-group': '/components/checkbox-group',
	'/components/header': '/components/navbar',
	'/components/icon-button': '/components/button',
	'/components/input-group': '/components/input',
	'/components/kbd': '/components/prose',
	'/components/layout-auth': '/components/form',
	'/components/layout-chat': '/components/message-list',
	'/components/layout-dashboard': '/components/sidebar',
	'/components/layout-default': '/components/navbar',
	'/components/layout-docs': '/components/sidebar',
	'/components/layout-landing': '/components/navbar',
	'/components/link': '/components/button',
	'/components/link-card': '/components/item',
	'/components/message-scroller': '/components/message-list',
	'/components/navigation-menu': '/components/navbar',
	'/components/navigation-tabs': '/components/nav-tabs',
	'/components/navigation-tree': '/components/sidebar',
	'/components/questionnaire': '/components/steps',
	'/components/resizable': '/components/split-view',
	'/components/scroll-area': '/theming',
	'/components/section-header': '/components/section',
	'/components/separator': '/components/prose',
	'/components/status-dot': '/components/badge',
	'/components/switch': '/components/checkbox',
	'/components/text': '/components/prose',
	'/components/text-link': '/components/button',
	'/components/theme-toggle': '/components/theme',
	'/components/toast': '/composables/use-toast',
	'/components/toggle': '/components/button',
	'/components/toggle-group': '/components/segmented-control',
	'/native-elements': '/components',
	...Object.fromEntries(['account-switcher', 'blog-posts', 'button-group', 'carousel', 'color-input', 'context-menu', 'conversations', 'hint', 'hover-card', 'layout-blog', 'locale-suggestion', 'marker', 'menubar', 'page-feedback', 'page-navigation', 'post-meta', 'settings-modal', 'tour', 'trace'].map((name) => [`/components/${name}`, '/components'])),
}

/** The permanent redirect of a retired page, in the language of its address, or `undefined` for any other one. */
export function retiredPageRedirect(request: Request): Response | undefined {
	if (request.method !== 'GET' && request.method !== 'HEAD') return undefined
	const { pathname, search } = new URL(request.url)
	const [, prefix = '', path = ''] = /^(\/en)?(\/.*?)\/?$/.exec(pathname) ?? []
	if (!Object.hasOwn(retiredPages, path)) return undefined
	return new Response(null, { status: 308, headers: { location: `${prefix}${retiredPages[path]}${search}` } })
}

export default defineServerMiddleware((request, next) => retiredPageRedirect(request) ?? next(request))
