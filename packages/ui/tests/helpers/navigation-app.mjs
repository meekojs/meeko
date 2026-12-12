import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { startDevServer } from '../../../../scripts/test-support/dev-server.ts'
import { createFixture } from '../../../../scripts/test-support/fixture.ts'

const packageRoot = fileURLToPath(new URL('../..', import.meta.url))
const i18nRoot = fileURLToPath(new URL('../../../i18n', import.meta.url))
const viteRoot = fileURLToPath(new URL('../../../meeko/node_modules/vite', import.meta.url))
export const cli = fileURLToPath(new URL('../../../meeko/dist/cli.js', import.meta.url))

/** What must stop before an application can be removed: Windows does not delete a folder in use. */
const fixtures = new Map()

const route = (options = '') => `import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender'${options} })\n`

/** The page that uses every navigation component: the SSR tests, the e2e tests and the visual review read it. */
const showcase = `<script lang="ts">
	import { signal, trustHtml } from '@meekojs/meeko'

	const filter = signal('Todas')
	const brand = { name: 'Meeko', product: 'UI', to: '/', image: { src: '/logo.svg', width: 24, height: 24 }, ariaLabel: 'Meeko UI: inicio' } as const
	const items = [
		{ label: 'Inicio', to: '/' },
		{ label: 'Acerca de', to: '/about' },
		{ label: 'Usuario', to: '/users/[id]', params: { id: '7' }, search: { tab: 'a' } },
		{ label: 'GitHub', href: 'https://github.com/meekojs/meeko', target: '_blank' },
	] as const
	const groups = [
		{ title: 'Empezar', icon: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h7', items: [{ label: 'Inicio', href: '/home' }, { label: 'Acerca de', to: '/about', featured: true }] },
		{ title: 'Referencia', open: false, items: [{ label: 'useSignal', href: '/reference/use-signal', code: true }, { label: 'useMuyLargoConUnNombreQueNoCabeEnLaColumna', href: '/reference/long', code: true }] },
		{ title: 'Sólo aquí', open: false, items: [{ label: 'Actual', href: '/current-page' }] },
	] as const
	const footerGroups = [
		{ title: 'Recursos', items: [{ label: 'Guía', to: '/about' }, { label: 'Referencia', href: '/reference' }] },
		{ title: 'Comunidad', items: [{ label: 'GitHub', href: 'https://github.com/meekojs/meeko' }] },
	] as const
	const toc = [
		{ id: 'uno', text: 'Primera sección', level: 2 },
		{ id: 'dos', text: 'Segunda sección', level: 2 },
		{ id: 'dos-a', text: 'Un apartado', level: 3 },
		{ id: 'tres', text: 'Tercera sección', level: 2 },
	]
	const locales = [
		{ code: 'es', label: 'Español', href: '/', current: true },
		{ code: 'en', label: 'English', href: '/en' },
	]
	const crumbs = [{ label: 'Inicio', to: '/' }, { label: 'Referencia', href: '/reference' }, { label: 'useSignal' }] as const
	const highlighted = trustHtml('<pre class="shiki" tabindex="0"><code><span style="--shiki-light:#a626a4;--shiki-dark:#c678dd">const</span> a = 1</code></pre>')
	const snapshot = trustHtml('<h2 id="s">Del snapshot<a class="heading-anchor" href="#s" aria-label="Enlace" data-pagefind-ignore>#</a></h2><p>Texto con <a href="/about">enlace</a> y <code>código</code>.</p><ul><li>Uno</li><li>Dos</li></ul><div class="table-wrap"><table><thead><tr><th>Prop</th><th>Tipo</th></tr></thead><tbody><tr><td><code>to</code></td><td>Ruta</td></tr></tbody></table></div><div class="callout callout-warning"><p class="callout-title"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8" /></svg>Atención</p><p>Con cuidado.</p></div><div class="code-block" data-lang="ts" data-verdict="good"><div class="code-head" data-pagefind-ignore><span class="code-verdict"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>Correcto</span><span class="code-lang">ts</span><button type="button" class="code-copy" data-copy>Copiar</button></div><pre class="shiki" tabindex="0"><code>const del = 2</code></pre></div>')
	const diff = '--- a/guia.md\\n+++ b/guia.md\\n@@ -1,2 +1,2 @@\\n contexto\\n-antes\\n+después\\n'

	const tabsCurrent = signal('/one')
	const forced = signal(true)
	const drawerOpen = signal(false)
	const closes = signal(0)
	const shown = signal(2)
	const busy = signal(false)
	const stays = signal(0)
	const showSuggestion = signal(false)
	const pageNumber = signal(3)
	const pageChanges = signal(0)
	const shrinkTotal = signal(40)
	const shrinkPage = signal(7)

	function loadMore() {
		busy.value = true
		setTimeout(() => {
			shown.value += 1
			busy.value = false
		}, 800)
	}
</script>

<template>
	<UILayoutDocs>
		<snippet name="header">
			<UIHeader bind:brand="brand" bind:items="items" current="/">
				<snippet name="actions"><UILocaleSwitcher bind:items="locales" /></snippet>
			</UIHeader>
		</snippet>
		<snippet name="notices"><UIAlert color="info" description="Aviso de la página" /></snippet>
		<snippet name="bar">
			<UIDrawer id="menu" title="Contenidos" triggerLabel="Contenidos" model="drawerOpen" on:close="() => closes.value++">
				<UINavigationTree bind:groups="groups" label="Contenidos" />
				<snippet name="footer"><span>Pie</span></snippet>
			</UIDrawer>
		</snippet>
		<snippet name="sidebar"><UINavigationTree bind:groups="groups" current="/current-page" label="Documentación" /></snippet>
		<snippet name="aside"><UITableOfContents bind:entries="toc" /></snippet>
		<UIPage>
			<UITableOfContents bind:entries="toc" layout="collapsible" />
			<UIPageHeader title="Navegación" description="Todos los componentes de navegación juntos.">
				<snippet name="breadcrumb"><UIBreadcrumb bind:items="crumbs" /></snippet>
				<snippet name="actions"><UIButton variant="outline" color="neutral" size="sm">Editar</UIButton></snippet>
			</UIPageHeader>
			<h2 id="uno">Primera sección</h2>
			<UINavigationTabs bind:items="[{ label: 'Uno', href: '#one', current: tabsCurrent.value === '/one' }, { label: 'Dos más largo', href: '#two', current: tabsCurrent.value === '/two' }, { label: 'Tres', to: '/about' }, { label: 'Hijos', to: '/users/[id]', params: { id: '7' }, match: 'prefix' }, { label: 'Cuarto enlace al final', href: '#four', current: tabsCurrent.value === '/four' }]" label="Vistas" />
			<button type="button" id="tab-two" on:click="() => (tabsCurrent.value = '/two')">Tab dos</button>
			<button type="button" id="tab-four" on:click="() => (tabsCurrent.value = '/four')">Tab cuatro</button>
			<UINavigationTabs bind:items="[{ label: 'Forzado', to: '/about', current: forced.value }, { label: 'Quitado', to: '/', current: false }, { label: 'Según la ruta', to: '/' }, { label: 'Otra ruta', to: '/about' }]" label="Estados" />
			<UINavigationTabs layout="segmented" label="Filtro" bind:items="[{ label: 'Todas', href: '#todas', current: filter.value === 'Todas', badge: '3' }, { label: 'Activas', href: '#activas', current: filter.value === 'Activas', badge: '2', badgeColor: 'success', badgeDot: true }]" on:select="(event, item) => { event.preventDefault(); filter.value = item.label }" />
			<button type="button" id="toggle-forced" on:click="() => (forced.value = !forced.value)">Forzar</button>
			<button type="button" id="open-drawer" on:click="() => (drawerOpen.value = true)">Abrir panel</button>
			<output id="drawer-state">{drawerOpen.value ? 'abierto' : 'cerrado'}:{closes.value}</output>
			<UIPagination bind:shown="shown.value" bind:total="5" bind:busy="busy.value" on:loadMore="loadMore" />
			<UIPagination bind:total="1200" bind:hasMore="true" bind:moreLink="{ to: '/about' }" loadMoreLabel="Siguiente tanda" />
			<UIPagination label="Páginas" model:page="pageNumber" bind:total="57" bind:pageSize="5" edges on:change="() => pageChanges.value++" />
			<output id="page-state">{pageNumber.value}:{pageChanges.value}</output>
			<UIPagination label="Páginas que se encogen" model:page="shrinkPage" bind:total="shrinkTotal.value" bind:pageSize="5" />
			<button type="button" id="shrink" on:click="() => (shrinkTotal.value = 10)">Encoger</button>
			<output id="shrink-state">{shrinkPage.value}</output>
			<UIPagination label="Páginas con enlaces" bind:page="2" bind:pageCount="4" bind:pageLink="(page) => ({ to: '/about', search: { page: String(page) } })" />
			<UIPagination label="Páginas deshabilitadas" bind:pageCount="3" bind:disabled="true" />
			<section class="tall"><h2 id="dos">Segunda sección</h2><h3 id="dos-a">Un apartado</h3></section>
			<UICodeBlock code="pnpm add @meekojs/ui" lang="sh" label="Instalación" labelLang="es" uiLang="es" copyAriaLabel="Copiar el comando" />
			<UICodeBlock code="const a = 1" bind:html="highlighted" lang="ts" verdict="good" />
			<UICodeBlock code="const a = b" lang="ts" verdict="bad" />
			<UICodeBlock bind:code="'[info] build\\n[warn] lento'" mode="log" label="Salida" textLang="en" />
			<UIDiff bind:diff="diff" label="Cambios en la guía" />
			<UIDiff diff="" label="Sin cambios" />
			<UIProse as="article" id="snapshot" bind:html="snapshot" />
			<UIProse id="handwritten"><h2>A mano</h2><p>Con marcado propio.</p><UICard title="Dentro del texto" variant="solid" color="primary"><p>Texto de la card.</p></UICard></UIProse>
			<section class="tall"><h2 id="tres">Tercera sección</h2></section>
			<UIPageNavigation bind:previous="{ label: 'Inicio', to: '/' }" bind:next="{ label: 'Acerca de', to: '/about' }" />
			<button type="button" id="suggest" on:click="() => (showSuggestion.value = true)">Sugerir</button>
			<output id="stays">{stays.value}</output>
			<UILocaleSuggestion if:when="showSuggestion.value" bind:items="locales" on:stay="() => { stays.value++; showSuggestion.value = false }" />
		</UIPage>
		<snippet name="footer">
			<UIFooter bind:brand="brand" description="Componentes tipados para Meeko." bind:groups="footerGroups" bind:items="[{ label: 'Licencia', href: '/license' }]">
				<snippet name="legal">MIT</snippet>
			</UIFooter>
		</snippet>
	</UILayoutDocs>
</template>

<style>
	.tall {
		min-height: 110vh;
	}
</style>
`

const dashboard = `<template>
	<UILayoutDocs lang="es" mainId="principal" skipLabel="Ir al panel">
		<UIPage id="principal" lang="en">
			<UIPageHeader layout="dashboard" title="Panel" />
			<UILocaleSwitcher bind:items="[{ code: 'es', label: 'Español', href: '/' }]" />
			<UIPageNavigation />
			<UINavigationTree bind:groups="[]" />
			<UITableOfContents bind:entries="[]" />
		</UIPage>
	</UILayoutDocs>
</template>
`

const landing = `<template>
	<UILayoutDefault>
		<snippet name="header"><UIHeader bind:brand="{ name: 'Meeko', href: '/', compact: true, ariaLabel: 'Meeko, inicio' }" /></snippet>
		<UIPage>
			<UIPageHeader layout="landing" headingId="portada" description="Una portada.">
				<snippet name="title">Portada <code>.meeko</code></snippet>
			</UIPageHeader>
			<UINavigationTree bind:groups="[{ items: [{ label: 'Suelto', href: '/x' }] }]" bind:collapsible="false" emptyText="Nada" />
		</UIPage>
	</UILayoutDefault>
</template>
`

/** A site whose header floats over the hero until the page scrolls. */
const overlay = `<template>
	<UILayoutDefault overlay>
		<snippet name="header"><UIHeader bind:brand="{ name: 'Meeko', href: '/' }" /></snippet>
		<UIPage>
			<UISection id="hero" data-theme="dark" offsetHeader><h1>Portada</h1></UISection>
			<div style="height: 200vh"></div>
		</UIPage>
	</UILayoutDefault>
</template>
`

/** A sales page: no header, and its action always at hand. */
const sales = `<template>
	<UILayoutLanding>
		<UIPage>
			<h1>Oferta</h1>
			<div style="height: 200vh"></div>
			<a id="last" href="#fin">Último enlace</a>
		</UIPage>
		<snippet name="action"><UILink id="buy" href="#comprar">Comprar</UILink></snippet>
		<snippet name="footer"><UIFooter><snippet name="legal">MIT</snippet></UIFooter></snippet>
	</UILayoutLanding>
</template>
`

const blog = `<script lang="ts">
	const posts = [
		{ href: '/blog?post=uno', title: 'Uno', description: 'Con etiqueta.', date: '2026-12-12', readingMinutes: 4, author: { name: 'Ana', href: '/blog?author=ana' }, tags: [{ label: 'IA', href: '/blog?tag=ia' }], image: { src: '/logo.svg', width: 160, height: 90 } },
		{ href: '/blog?post=dos', title: 'Dos', description: 'Sin nada más.' },
	]
</script>
<template>
	<UILayoutBlog>
		<UIPage><UIBlogPosts label="Entradas" bind:posts="posts" /></UIPage>
	</UILayoutBlog>
</template>
`

/** A shell with content past the fold, and after it a text out of sight, which is positioned and must not lengthen the document. */
const scrollPage = (layout, attributes) => `<template>
	<UILayout${layout} ${attributes}>
		<snippet name="header"><strong>Panel</strong></snippet>
		<UIPage>
			<p><a id="to-target" href="#destino">Ir al destino</a></p>
			<div style="height: 150vh"></div>
			<UIContainer as="section" id="destino" aria-labelledby="destino-titulo" data-section="destino"><h2 id="destino-titulo">Destino</h2></UIContainer>
			<div style="height: 150vh"></div>
			<p class="sr-only">Texto para el lector de pantalla</p>
		</UIPage>
	</UILayout${layout}>
</template>
`

/** Writes the application under packages/ui/.meeko and links the packages it needs; everything goes away with the test. */
export async function createNavigationApp(context) {
	const parent = join(packageRoot, '.meeko')
	const links = { '@meekojs/ui': packageRoot, '@meekojs/i18n': i18nRoot, vite: viteRoot }
	const config = { modules: ['@meekojs/ui', '@meekojs/i18n'], theme: true, i18n: { defaultLocale: 'es', catalogs: { es: 'app/locales/es.json', en: 'app/locales/en.json' } }, server: { adapter: 'static' } }
	const files = {
		'package.json': JSON.stringify({ name: 'navigation-fixture', private: true, type: 'module' }),
		'meeko.config.mjs': `export default ${JSON.stringify(config)}\n`,
		'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>',
		'app/app.meeko': '<template><UIApp><MeekoOutlet /></UIApp></template>\n',
		// The app compiles the entry of UI with its Tailwind: without it the components have no styles.
		'app/styles/main.css': "@import 'tailwindcss';\n@import '@meekojs/ui';\n",
		'app/pages/index.meeko': showcase,
		'app/pages/index.route.ts': route(),
		'app/pages/dashboard.meeko': dashboard,
		'app/pages/dashboard.route.ts': route(),
		'app/pages/landing.meeko': landing,
		'app/pages/landing.route.ts': route(),
		'app/pages/dashboard/child.meeko': `<template><UINavigationTabs bind:items="[{ label: 'Panel', to: '/dashboard', match: 'prefix' }, { label: 'Otro', to: '/about' }]" /></template>
`,
		'app/pages/dashboard/child.route.ts': route(),
		// The last section is shorter than the window: reaching the end of the page crosses no heading.
		'app/pages/short-last.meeko': `<script lang="ts">
	const entries = [{ id: 'alfa', text: 'Alfa', level: 2 }, { id: 'beta', text: 'Beta', level: 2 }, { id: 'gamma', text: 'Gamma', level: 2 }]
</script>
<template>
	<UITableOfContents bind:entries="entries" />
	<section class="tall"><h2 id="alfa">Alfa</h2></section>
	<section class="tall"><h2 id="beta">Beta</h2></section>
	<section><h2 id="gamma">Gamma</h2><p>Corta.</p></section>
</template>
<style>
	.tall {
		min-height: 120vh;
	}
</style>
`,
		'app/pages/short-last.route.ts': route(),
		'app/pages/aside.meeko': `<script lang="ts">
	const shown = signal(true)
	const text = 'Un párrafo largo que ocupa varias líneas para que su corte cambie si cambia el ancho de la columna. '.repeat(40)
</script>
<template>
	<UILayoutDocs>
		<snippet
			if:when="shown.value"
			name="aside"
		>
			<p id="aside-content">Índice</p>
		</snippet>
		<UIPage>
			<p id="long-text">{text}</p>
			<button
				id="toggle-aside"
				on:click="() => (shown.value = !shown.value)"
			>
				Alternar
			</button>
		</UIPage>
	</UILayoutDocs>
</template>
`,
		'app/pages/aside.route.ts': route(),
		'app/pages/overlay.meeko': overlay,
		'app/pages/overlay.route.ts': route(),
		'app/pages/sales.meeko': sales,
		'app/pages/sales.route.ts': route(),
		'app/pages/blog.meeko': blog,
		'app/pages/blog.route.ts': route(),
		'app/pages/scroll-page.meeko': scrollPage('Dashboard', ''),
		'app/pages/scroll-page.route.ts': route(),
		'app/pages/scroll-main.meeko': scrollPage('Dashboard', 'scroll="main"'),
		'app/pages/scroll-main.route.ts': route(),
		// A screen that fills the height (a split view with a long thread) inside a flush content.
		'app/pages/scroll-flush.meeko': `<template>
	<UILayoutDashboard scroll="main" flush>
		<snippet name="header"><strong>Panel</strong></snippet>
		<UIPage class="flex min-h-0 flex-1 flex-col">
			<UISplitView listLabel="Lista" detailLabel="Detalle" class="min-h-0 flex-1">
				<snippet name="list">Lista</snippet>
				<snippet name="detail"><div style="height: 200vh">Contenido largo</div></snippet>
			</UISplitView>
		</UIPage>
	</UILayoutDashboard>
</template>
`,
		'app/pages/scroll-flush.route.ts': route(),
		// The first band under an overlay header: direct in the page, and nested in another box.
		'app/pages/overlay-direct.meeko': `<template>
	<UILayoutDefault overlay>
		<snippet name="header"><UIHeader label="Sitio" /></snippet>
		<UIPage><UISection id="band"><p>Portada</p></UISection></UIPage>
	</UILayoutDefault>
</template>
`,
		'app/pages/overlay-direct.route.ts': route(),
		'app/pages/overlay-nested.meeko': `<template>
	<UILayoutDefault overlay>
		<snippet name="header"><UIHeader label="Sitio" /></snippet>
		<UIPage><div><UISection id="band"><p>Portada</p></UISection></div></UIPage>
	</UILayoutDefault>
</template>
`,
		'app/pages/overlay-nested.route.ts': route(),
		'app/pages/sidebar-footer.meeko': `<script lang="ts">
	const groups = [{ items: [{ label: 'Inicio', href: '/' }] }]
</script>

<template>
	<UISidebar label="Principal" bind:groups="groups">
		<snippet name="footer"><div id="own" class="border-t-4">Ana</div></snippet>
	</UISidebar>
</template>
`,
		'app/pages/blog-fold.meeko': `<template>
	<UILayoutBlog asideLabel="En esta página">
		<snippet name="aside"><nav aria-label="Índice"><a href="#uno">Uno</a> <a href="#dos">Dos</a></nav></snippet>
		<UIPage><h1>Artículo</h1><p id="uno">Uno</p></UIPage>
	</UILayoutBlog>
</template>
`,
		'app/pages/blog-fold.route.ts': route(),
		'app/pages/sidebar-footer.route.ts': route(),
		'app/pages/scroll-chat.meeko': `<script lang="ts">
	const messages = Array.from({ length: 60 }, (_, id) => ({ id: String(id), text: 'Mensaje ' + id }))
</script>
<template>
	<UILayoutChat>
		<snippet name="header"><strong>Chat</strong></snippet>
		<UIPage fill>
			<UIMessageScroller bind:items="messages" label="Mensajes">
				<snippet
					name="item"
					params="message"
				>
					<p>{message.text} <span class="sr-only">enviado</span></p>
				</snippet>
			</UIMessageScroller>
		</UIPage>
		<snippet name="composer"><p>Escribe</p></snippet>
	</UILayoutChat>
</template>
`,
		'app/pages/scroll-chat.route.ts': route(),
		'app/pages/about.meeko': '<template><p id="about">About</p></template>\n',
		'app/pages/about.route.ts': route(),
		'app/pages/users/[id].meeko': '<template><p>User</p></template>\n',
		'app/pages/users/[id].route.ts': route(", prerenderEntries: [{ id: '7' }]"),
		'app/locales/es.json': '{"hello":"Hola"}',
		'app/locales/en.json': '{"hello":"Hello"}',
	}
	const fixture = await createFixture(context, parent, 'navigation-', { files, links })
	const { root } = fixture
	fixtures.set(root, fixture)
	context.after(() => fixtures.delete(root))
	return root
}

/** `meeko dev` on the application. MEEKO_FIXTURE_PORT fixes the port, for a visual review by hand. */
export async function serveNavigationApp(root) {
	const { origin, logs, stop } = await startDevServer({ root, cli, port: process.env.MEEKO_FIXTURE_PORT ? Number(process.env.MEEKO_FIXTURE_PORT) : undefined })
	fixtures.get(root)?.setStop(stop)
	return { origin, logs }
}
