/** Ejemplos copiables de la página de gráficos, en español. */
export const chartExamples = {
	bar: `<script lang="ts">
  const sales = [
    { month: 'Ene', revenue: 12400, costs: 8100 },
    { month: 'Feb', revenue: 13900, costs: 8600 },
    { month: 'Mar', revenue: 15200, costs: 9900 },
    { month: 'Abr', revenue: 14100, costs: 9300 },
    { month: 'May', revenue: 17800, costs: 10400 },
    { month: 'Jun', revenue: 19300, costs: 11200 },
  ]
</script>

<template>
  <UIChart
    x="month"
    bind:data="sales"
    bind:series="[
      { key: 'revenue', label: 'Ingresos' },
      { key: 'costs', label: 'Gastos' },
    ]"
    bind:valueFormat="{ style: 'currency', currency: 'EUR', notation: 'compact' }" />
</template>`,
	stacked: `<UIChart
  stacked
  x="month"
  bind:data="sales"
  bind:series="[
    { key: 'online', label: 'En línea' },
    { key: 'store', label: 'Tienda' },
    { key: 'wholesale', label: 'Mayorista' },
  ]" />

<UIChart
  orientation="horizontal"
  x="country"
  size="sm"
  bind:data="visits"
  bind:series="[{ key: 'visits', label: 'Visitas' }]" />`,
	line: `<script lang="ts">
  // Las fechas se escriben con xFormat, en UTC.
  const days = [
    { day: new Date('2026-11-02'), web: 820, app: 410 },
    { day: new Date('2026-11-03'), web: 932, app: 480 },
    // …
  ]
</script>

<template>
  <UIChart
    type="line"
    x="day"
    bind:data="days"
    bind:series="[
      { key: 'web', label: 'Web' },
      { key: 'app', label: 'App' },
    ]"
    bind:xFormat="{ weekday: 'short', day: 'numeric' }" />

  <UIChart
    type="area"
    stacked
    x="day"
    bind:data="days"
    bind:series="[
      { key: 'web', label: 'Web' },
      { key: 'app', label: 'App' },
    ]"
    bind:xFormat="{ weekday: 'short', day: 'numeric' }" />
</template>`,
	pie: `<UIChart
  type="pie"
  x="browser"
  bind:data="browsers"
  bind:series="[{ key: 'share', label: 'Usuarios' }]" />

<UIChart
  type="pie"
  donut
  x="browser"
  bind:data="browsers"
  bind:series="[{ key: 'share', label: 'Usuarios' }]" />`,
	color: `<UIChart
  type="line"
  x="month"
  bind:data="balance"
  bind:series="[
    { key: 'income', label: 'Cobros', color: 'success' },
    { key: 'expenses', label: 'Pagos', color: 'danger' },
  ]" />`,
	rtl: `<!-- Basta dir="rtl" en el elemento o en el documento -->
<div dir="rtl">
  <UIChart
    x="month"
    bind:data="sales"
    bind:series="[
      { key: 'revenue', label: 'Ingresos' },
      { key: 'costs', label: 'Gastos' },
    ]" />

  <UIChart
    orientation="horizontal"
    x="month"
    bind:data="sales"
    bind:series="[{ key: 'revenue', label: 'Ingresos' }]" />
</div>`,
	tokens: `:root,
[data-theme] {
  /* Otro orden para la paleta categórica, o un color propio */
  --ui-chart-1: var(--ui-chart-primary);
  --ui-chart-2: var(--ui-chart-cyan);
  /* Un área más alta y barras más anchas */
  --ui-chart-height-md: 20rem;
  --ui-chart-bar-max-width: 3rem;
}`,
}

/** The copyable examples of the chart page, in English. */
export const chartEnglishExamples = {
	bar: `<script lang="ts">
  const sales = [
    { month: 'Jan', revenue: 12400, costs: 8100 },
    { month: 'Feb', revenue: 13900, costs: 8600 },
    { month: 'Mar', revenue: 15200, costs: 9900 },
    { month: 'Apr', revenue: 14100, costs: 9300 },
    { month: 'May', revenue: 17800, costs: 10400 },
    { month: 'Jun', revenue: 19300, costs: 11200 },
  ]
</script>

<template>
  <UIChart
    x="month"
    bind:data="sales"
    bind:series="[
      { key: 'revenue', label: 'Revenue' },
      { key: 'costs', label: 'Costs' },
    ]"
    bind:valueFormat="{ style: 'currency', currency: 'EUR', notation: 'compact' }" />
</template>`,
	stacked: `<UIChart
  stacked
  x="month"
  bind:data="sales"
  bind:series="[
    { key: 'online', label: 'Online' },
    { key: 'store', label: 'Store' },
    { key: 'wholesale', label: 'Wholesale' },
  ]" />

<UIChart
  orientation="horizontal"
  x="country"
  size="sm"
  bind:data="visits"
  bind:series="[{ key: 'visits', label: 'Visits' }]" />`,
	line: `<script lang="ts">
  // Dates are written with xFormat, in UTC.
  const days = [
    { day: new Date('2026-11-02'), web: 820, app: 410 },
    { day: new Date('2026-11-03'), web: 932, app: 480 },
    // …
  ]
</script>

<template>
  <UIChart
    type="line"
    x="day"
    bind:data="days"
    bind:series="[
      { key: 'web', label: 'Web' },
      { key: 'app', label: 'App' },
    ]"
    bind:xFormat="{ weekday: 'short', day: 'numeric' }" />

  <UIChart
    type="area"
    stacked
    x="day"
    bind:data="days"
    bind:series="[
      { key: 'web', label: 'Web' },
      { key: 'app', label: 'App' },
    ]"
    bind:xFormat="{ weekday: 'short', day: 'numeric' }" />
</template>`,
	pie: `<UIChart
  type="pie"
  x="browser"
  bind:data="browsers"
  bind:series="[{ key: 'share', label: 'Users' }]" />

<UIChart
  type="pie"
  donut
  x="browser"
  bind:data="browsers"
  bind:series="[{ key: 'share', label: 'Users' }]" />`,
	color: `<UIChart
  type="line"
  x="month"
  bind:data="balance"
  bind:series="[
    { key: 'income', label: 'Income', color: 'success' },
    { key: 'expenses', label: 'Expenses', color: 'danger' },
  ]" />`,
	rtl: `<!-- It is enough to set dir="rtl" on the element or on the document -->
<div dir="rtl">
  <UIChart
    x="month"
    bind:data="sales"
    bind:series="[
      { key: 'revenue', label: 'Revenue' },
      { key: 'costs', label: 'Costs' },
    ]" />

  <UIChart
    orientation="horizontal"
    x="month"
    bind:data="sales"
    bind:series="[{ key: 'revenue', label: 'Revenue' }]" />
</div>`,
	tokens: `:root,
[data-theme] {
  /* Another order for the categorical palette, or a color of your own */
  --ui-chart-1: var(--ui-chart-primary);
  --ui-chart-2: var(--ui-chart-cyan);
  /* A taller plot and wider bars */
  --ui-chart-height-md: 20rem;
  --ui-chart-bar-max-width: 3rem;
}`,
}
