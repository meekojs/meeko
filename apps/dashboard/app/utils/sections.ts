/** The icons of the sections, strokes on the grid of 16 by 16 of `<UISidebar>`. */
const icons = {
	overview: 'M2.75 2.75h4v4h-4zM9.25 2.75h4v4h-4zM2.75 9.25h4v4h-4zM9.25 9.25h4v4h-4z',
	sources: 'M9 1.75H4.5a1 1 0 0 0-1 1v10.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-8zM9 1.75v3.5h3.5M6 8.5h4M6 11h4',
	translations: 'M2 3.75h7M5.5 2v1.75M7.75 3.75c-.6 2.6-2.4 4.6-5 5.75M3.5 5.5c.7 1.6 2 2.9 3.75 3.75M7.75 14l3-6.75 3 6.75M8.75 11.75h4',
	moderation: 'M8 1.75l5.25 2v3.75c0 3.1-2.1 5.5-5.25 6.75-3.15-1.25-5.25-3.65-5.25-6.75V3.75zM5.75 8l1.6 1.6 3-3.2',
	snapshots: 'M8 2l6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3',
	metrics: 'M2.25 13.75h11.5M4 11.25v-3.5M8 11.25v-8.5M12 11.25v-5.5',
	monitoring: 'M8 2.25l6.25 11H1.75zM8 6.5v3M8 11.4v.01',
	health: 'M1.75 8.25h3l1.75-4.5 3 8.5 1.75-4h3',
	agent: 'M4 5.25h8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM8 5.25v-2.5M6 8.5v1M10 8.5v1M1.25 8.25v2M14.75 8.25v2',
} as const

export type SectionKey = keyof typeof icons

export interface Section {
	readonly key: SectionKey
	readonly href: string
	readonly icon: string
	/** Paths of other screens of the section, besides those under its `href`. */
	readonly also?: readonly string[]
}

const section = (key: SectionKey, href: string, also?: readonly string[]): Section => ({ key, href, icon: icons[key], ...(also ? { also } : {}) })

/** The sections of the dashboard, in the groups of its sidebar: what is published, and how it is doing. */
export const sectionGroups: readonly { readonly key?: 'content' | 'operations'; readonly sections: readonly Section[] }[] = [
	{ sections: [section('overview', '/')] },
	{ key: 'content', sections: [section('sources', '/sources'), section('translations', '/translations'), section('moderation', '/moderation'), section('snapshots', '/snapshots')] },
	// The performance is a screen of the errors' section.
	{ key: 'operations', sections: [section('metrics', '/metrics'), section('monitoring', '/errors', ['/performance']), section('health', '/health'), section('agent', '/agent')] },
]

/** Whether a path, without its language prefix, belongs to a section. */
export function inSection(path: string, { href, also = [] }: Section): boolean {
	return [href, ...also].some((base) => path === base || (base !== '/' && path.startsWith(`${base}/`)))
}
