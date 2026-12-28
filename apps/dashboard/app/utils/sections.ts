import type { IconName } from '@meekojs/icon'
import type { StaticRouteId } from '@meekojs/meeko/framework'

export type SectionKey = 'agent' | 'health' | 'metrics' | 'moderation' | 'monitoring' | 'overview' | 'performance' | 'snapshots' | 'sources' | 'translations'

export interface Section {
	readonly key: SectionKey
	readonly href: StaticRouteId
	/** Its name goes also in `icon.include` of meeko.config.ts. */
	readonly icon: IconName
}

const section = (key: SectionKey, href: StaticRouteId, icon: IconName): Section => ({ key, href, icon })

/** The sections of the dashboard, in the groups of its sidebar: what is published, and how it is doing. */
export const sectionGroups: readonly { readonly key?: 'content' | 'operations'; readonly sections: readonly Section[] }[] = [
	{ sections: [section('overview', '/', 'lucide:layout-dashboard')] },
	{ key: 'content', sections: [section('sources', '/sources', 'lucide:file-text'), section('translations', '/translations', 'lucide:languages'), section('moderation', '/moderation', 'lucide:shield-check'), section('snapshots', '/snapshots', 'lucide:layers')] },
	{ key: 'operations', sections: [section('metrics', '/metrics', 'lucide:chart-column'), section('monitoring', '/errors', 'lucide:triangle-alert'), section('performance', '/performance', 'lucide:gauge'), section('health', '/health', 'lucide:activity'), section('agent', '/agent', 'lucide:bot')] },
]

/** Whether a path, without its language prefix, belongs to a section. */
export function inSection(path: string, { href }: Pick<Section, 'href'>): boolean {
	return path === href || (href !== '/' && path.startsWith(`${href}/`))
}
