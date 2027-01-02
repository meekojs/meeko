import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { linkRepositoryPackages } from './temp-project.ts'

/** A home with its own state, event and styles; `marker` is in its template and names its chunk. */
export const lazyHome = (name: string, color: string, script = '', content = ''): string => `<script lang="ts">
${script}
const props = defineProps<{ title: string }>();
const emit = defineEmits<{ pick: [name: string] }>();
const count = signal(0);
</script>
<template><section class="home ${name}-home-marker"><h1>${name} {props.title}</h1><button type="button" class="count" on:click="() => count.value++">{count.value}</button><button type="button" class="pick" on:click="() => emit('pick', '${name}')">pick</button>${content}</section></template>
<style scoped>.home { color: ${color}; }</style>
`

/**
 * An app whose page `/[design]` chooses a home with `defineLazyComponents`: the page declares the
 * registry in its script; the bold home chooses in turn a badge from a registry of `app/utils`.
 */
export async function writeLazyComponentsApp(root: string, config = '{}'): Promise<void> {
	const files: Record<string, string> = {
		'package.json': '{"name":"lazy-components-app","private":true,"type":"module"}\n',
		'meeko.config.ts': `export default ${config};\n`,
		'server/runtime.ts': 'export default defineServerRuntime(() => ({ sessions: false }));\n',
		'app/layouts/default.meeko': '<template><nav><MeekoLink id="to-classic" to="/[design]" bind:params="{ design: \'classic\' }">Classic</MeekoLink><MeekoLink id="to-bold" to="/[design]" bind:params="{ design: \'bold\' }">Bold</MeekoLink><MeekoLink id="to-about" to="/about">About</MeekoLink></nav><main><MeekoOutlet /></main></template>\n',
		'app/pages/about.meeko': '<template><p id="about">About</p></template>\n',
		'app/pages/[design].meeko': `<script server lang="ts">
export const route = definePage({ load: ({ params }) => ({ design: params.design as 'classic' | 'bold' }) });
</script>
<script lang="ts">
const HOMES = defineLazyComponents({
	classic: () => import('@/homes/Classic.meeko'),
	bold: () => import('../homes/Bold.meeko'),
	plain: () => import('~/app/homes/Plain.meeko'),
});
const props = defineProps<{ data: { design: Exclude<keyof typeof HOMES, 'plain'> } }>();
const chosen = signal<keyof typeof HOMES | null>(null);
const picked = signal('');
const title = signal('home');
</script>
<template>
	<p id="picked">{picked.value}</p>
	<button type="button" id="plain" on:click="() => (chosen.value = 'plain')">Plain</button>
	<button type="button" id="rename" on:click="() => (title.value = 'renamed')">Rename</button>
	<component is="HOMES[chosen.value ?? props.data.design]" bind:title="title.value" on:pick="(name) => (picked.value = name)" />
</template>
`,
		'app/homes/Classic.meeko': lazyHome('classic', 'rgb(1, 2, 3)'),
		'app/homes/Bold.meeko': lazyHome('bold', 'rgb(4, 5, 6)', "const kind = signal<keyof typeof BADGES>('star');", '<component is="BADGES[kind.value]" />'),
		'app/homes/Plain.meeko': lazyHome('plain', 'rgb(7, 8, 9)'),
		'app/components/badges/Star.meeko': '<template><b id="badge">star-badge-marker</b></template>\n',
		'app/components/badges/Moon.meeko': '<template><b id="badge">moon-badge-marker</b></template>\n',
		'app/utils/badges.ts': "export const BADGES = defineLazyComponents({ star: () => import('#app/components/badges/Star.meeko'), moon: () => import('../components/badges/Moon.meeko') })\n",
	}
	for (const [file, contents] of Object.entries(files)) {
		await mkdir(dirname(join(root, file)), { recursive: true })
		await writeFile(join(root, file), contents)
	}
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
}
