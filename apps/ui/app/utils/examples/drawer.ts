export const drawerExamples = {
	drawer: `<UIDrawer title="Filtros" triggerLabel="Abrir filtros" side="end" model="open">
  <UICheckbox model="drafts" label="Incluir borradores" />
  <snippet name="footer"><UIButton on:click="() => (open.value = false)">Aplicar</UIButton></snippet>
</UIDrawer>`,
}

export const drawerEnglishExamples = {
	drawer: `<UIDrawer title="Filters" triggerLabel="Open filters" side="end" model="open">
  <UICheckbox model="drafts" label="Include drafts" />
  <snippet name="footer"><UIButton on:click="() => (open.value = false)">Apply</UIButton></snippet>
</UIDrawer>`,
}
