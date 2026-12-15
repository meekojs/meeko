export const tooltipExamples = {
	tooltip: `<UITooltip text="Se publica al guardar" placement="top">
  <snippet name="trigger">¿Cuándo se publica?</snippet>
</UITooltip>`,
	popoverTooltip: `<UITooltip bind:offset="6">
  <snippet name="trigger">Estado: borrador</snippet>
  Sólo tu equipo puede verlo hasta que lo publiques.
</UITooltip>`,
	tooltipUi: `<UITooltip text="Se publica al guardar" bind:ui="{ base: 'max-w-64', trigger: 'font-semibold' }">
  <snippet name="trigger">¿Cuándo se publica?</snippet>
</UITooltip>`,
}

export const tooltipEnglishExamples = {
	tooltip: `<UITooltip text="It is published when you save" placement="top">
  <snippet name="trigger">When is it published?</snippet>
</UITooltip>`,
	popoverTooltip: `<UITooltip bind:offset="6">
  <snippet name="trigger">Status: draft</snippet>
  Only your team can see it until you publish it.
</UITooltip>`,
	tooltipUi: `<UITooltip text="It is published when you save" bind:ui="{ base: 'max-w-64', trigger: 'font-semibold' }">
  <snippet name="trigger">When is it published?</snippet>
</UITooltip>`,
}
