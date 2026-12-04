/** Ejemplos copiables de la página de item. */
export const itemExamples = {
	item: `<!-- Medio, título, descripción y acciones -->
<UIItem title="Ana Pérez" description="Diseño">
  <snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
  <snippet name="actions">
    <UIButton size="sm" variant="outline" color="neutral">Invitar</UIButton>
  </snippet>
</UIItem>

<!-- Con borde, o con un fondo discreto; sm es la versión compacta -->
<UIItem variant="outline" size="sm" title="Informe trimestral" description="PDF · 2,4 MB">
  <snippet name="media"><UIIcon name="lucide:file-text" /></snippet>
</UIItem>
<UIItem variant="muted" title="Plan Pro" description="Facturado cada año" />`,
	link: `<!-- La fila entera es un enlace; las acciones quedan fuera de él -->
<UIItem to="/users/[id]" bind:params="{ id: user.id }" bind:title="user.name" bind:description="user.role">
  <snippet name="actions">
    <UIButton size="sm" variant="outline" color="neutral">Invitar</UIButton>
  </snippet>
</UIItem>

<!-- Con href, cualquier URL -->
<UIItem href="https://github.com/meekojs/meeko" target="_blank" title="GitHub" description="Código fuente" />`,
	group: `<!-- Una lista de filas: cada una lleva as="li" -->
<UIItemGroup layout="card" aria-label="Equipo">
  <UIItem as="li" title="Ana Pérez" description="Diseño" />
  <UIItem as="li" title="Luis Gómez" description="Ingeniería" />
</UIItemGroup>

<!-- Con un bucle -->
<UIItemGroup aria-label="Equipo">
  <UIItem as="li" each:of="people" each:as="person" each:key="person.id" bind:title="person.name" bind:description="person.role" />
</UIItemGroup>`,
}

/** The same examples, in English. */
export const itemEnglishExamples = {
	item: `<!-- Medium, title, description and actions -->
<UIItem title="Ana Pérez" description="Design">
  <snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
  <snippet name="actions">
    <UIButton size="sm" variant="outline" color="neutral">Invite</UIButton>
  </snippet>
</UIItem>

<!-- With a border, or with a quiet background; sm is the compact version -->
<UIItem variant="outline" size="sm" title="Quarterly report" description="PDF · 2.4 MB">
  <snippet name="media"><UIIcon name="lucide:file-text" /></snippet>
</UIItem>
<UIItem variant="muted" title="Pro plan" description="Billed every year" />`,
	link: `<!-- The whole row is a link; the actions stay outside it -->
<UIItem to="/users/[id]" bind:params="{ id: user.id }" bind:title="user.name" bind:description="user.role">
  <snippet name="actions">
    <UIButton size="sm" variant="outline" color="neutral">Invite</UIButton>
  </snippet>
</UIItem>

<!-- With href, any URL -->
<UIItem href="https://github.com/meekojs/meeko" target="_blank" title="GitHub" description="Source code" />`,
	group: `<!-- A list of rows: each one takes as="li" -->
<UIItemGroup layout="card" aria-label="Team">
  <UIItem as="li" title="Ana Pérez" description="Design" />
  <UIItem as="li" title="Luis Gómez" description="Engineering" />
</UIItemGroup>

<!-- With a loop -->
<UIItemGroup aria-label="Team">
  <UIItem as="li" each:of="people" each:as="person" each:key="person.id" bind:title="person.name" bind:description="person.role" />
</UIItemGroup>`,
}
