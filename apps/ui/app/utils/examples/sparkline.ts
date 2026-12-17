/** Ejemplos copiables de la página de sparkline. */
export const sparklineExamples = {
	sparkline: `<!-- Una serie suelta, del valor más antiguo al más reciente -->
<UISparkline bind:values="[1200, 1350, 1280, 1500, 1720, 1610, 1890]" />

<!-- Con área, color y un eje que parte de cero -->
<UISparkline bind:values="visits" area color="primary" bind:min="0" />

<!-- Con un nombre propio y el formato de sus números -->
<UISparkline bind:values="revenue" label="Ingresos de la semana"
  bind:format="{ style: 'currency', currency: 'EUR' }" />`,
	interactive: `<!-- El valor de cada día, con el puntero o el teclado -->
<UISparkline interactive bind:values="visits" label="Visitas de la semana"
  bind:pointLabels="['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom']" />`,
}

/** Los mismos ejemplos, en inglés. */
export const sparklineEnglishExamples = {
	sparkline: `<!-- A bare series, from the oldest value to the newest -->
<UISparkline bind:values="[1200, 1350, 1280, 1500, 1720, 1610, 1890]" />

<!-- With an area, a color and an axis that starts at zero -->
<UISparkline bind:values="visits" area color="primary" bind:min="0" />

<!-- With its own name and the format of its numbers -->
<UISparkline bind:values="revenue" label="Revenue this week"
  bind:format="{ style: 'currency', currency: 'EUR' }" />`,
	interactive: `<!-- The value of each day, with the pointer or the keyboard -->
<UISparkline interactive bind:values="visits" label="Visits this week"
  bind:pointLabels="['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']" />`,
}
