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
	heading: `<!-- Un título de encabezado con metadatos, una descripción con marcado y un pie -->
<UIItem variant="outline" title="Informe trimestral" bind:headingLevel="3">
  <snippet name="meta"><time datetime="2026-12-01">1 dic 2026</time></snippet>
  <snippet name="description">Compartido por <strong>Ana Pérez</strong></snippet>
  <snippet name="footer">
    <UIBadge color="primary">Nuevo</UIBadge>
    <UIBadge>PDF</UIBadge>
  </snippet>
</UIItem>`,
	choose: `<!-- Una lista de la que se elige una fila: type="button", selected y on:click -->
<UIItemGroup layout="card" label="Bandeja">
  <UIItem
    as="li"
    each:of="messages"
    each:as="message"
    each:key="message.id"
    type="button"
    color="primary"
    bind:title="message.subject"
    bind:description="message.preview"
    bind:selected="message.id === chosen.value"
    on:click="() => (chosen.value = message.id)"
  >
    <snippet name="meta">{message.when}</snippet>
  </UIItem>
</UIItemGroup>`,
	editorial: `<!-- Una lista editorial: filas lg con encabezado, cerrada por líneas y alineada con el texto -->
<UIItemGroup bordered flush bind:columns="3" label="Principios">
  <UIItem as="li" each:of="principles" each:as="item" each:key="item.title" size="lg" bind:headingLevel="3" bind:title="item.title" bind:description="item.text" />
</UIItemGroup>

<!-- Pasos numerados: el título a la izquierda y la descripción a la derecha desde sm -->
<UIItemGroup as="ol" bordered flush label="Proceso">
  <UIItem as="li" size="lg" orientation="split" mediaVariant="icon" title="Entender" description="Partimos de la operación real." bind:headingLevel="3">
    <snippet name="media">1</snippet>
  </UIItem>
</UIItemGroup>`,
	group: `<!-- Una lista de filas: cada una lleva as="li" -->
<UIItemGroup layout="card" label="Equipo">
  <UIItem as="li" title="Ana Pérez" description="Diseño" />
  <UIItem as="li" title="Luis Gómez" description="Ingeniería" />
</UIItemGroup>

<!-- Con un bucle -->
<UIItemGroup label="Equipo">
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
	heading: `<!-- A heading title with metadata, a description with markup and a footer -->
<UIItem variant="outline" title="Quarterly report" bind:headingLevel="3">
  <snippet name="meta"><time datetime="2026-12-01">Dec 1, 2026</time></snippet>
  <snippet name="description">Shared by <strong>Ana Pérez</strong></snippet>
  <snippet name="footer">
    <UIBadge color="primary">New</UIBadge>
    <UIBadge>PDF</UIBadge>
  </snippet>
</UIItem>`,
	choose: `<!-- A list where a row is chosen: type="button", selected and on:click -->
<UIItemGroup layout="card" label="Inbox">
  <UIItem
    as="li"
    each:of="messages"
    each:as="message"
    each:key="message.id"
    type="button"
    color="primary"
    bind:title="message.subject"
    bind:description="message.preview"
    bind:selected="message.id === chosen.value"
    on:click="() => (chosen.value = message.id)"
  >
    <snippet name="meta">{message.when}</snippet>
  </UIItem>
</UIItemGroup>`,
	editorial: `<!-- An editorial list: lg rows with a heading, closed by lines and aligned with the text -->
<UIItemGroup bordered flush bind:columns="3" label="Principles">
  <UIItem as="li" each:of="principles" each:as="item" each:key="item.title" size="lg" bind:headingLevel="3" bind:title="item.title" bind:description="item.text" />
</UIItemGroup>

<!-- Numbered steps: the title on the left and the description on the right from sm -->
<UIItemGroup as="ol" bordered flush label="Process">
  <UIItem as="li" size="lg" orientation="split" mediaVariant="icon" title="Understand" description="We start from the real operation." bind:headingLevel="3">
    <snippet name="media">1</snippet>
  </UIItem>
</UIItemGroup>`,
	group: `<!-- A list of rows: each one takes as="li" -->
<UIItemGroup layout="card" label="Team">
  <UIItem as="li" title="Ana Pérez" description="Design" />
  <UIItem as="li" title="Luis Gómez" description="Engineering" />
</UIItemGroup>

<!-- With a loop -->
<UIItemGroup label="Team">
  <UIItem as="li" each:of="people" each:as="person" each:key="person.id" bind:title="person.name" bind:description="person.role" />
</UIItemGroup>`,
}
