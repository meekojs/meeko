/** Ejemplos copiables de la página de bar-list, en español. */
export const barListExamples = {
	barList: `<UIBarList
  label="Ventas por canal"
  bind:items="[
    { key: 'web', label: 'Web', value: 4200 },
    { key: 'tienda', label: 'Tienda', value: 1800, note: 'Madrid y Valencia' },
    { key: 'marketplace', label: 'Marketplace', value: 950 },
  ]"
/>`,
	format: `<script lang="ts">
  const products = [
    { key: 'laptop', label: 'Portátil', value: 18400, note: '46 unidades', href: '/productos/portatil' },
    { key: 'phone', label: 'Teléfono', value: 9200, note: '31 unidades', href: '/productos/telefono' },
    { key: 'cable', label: 'Cable USB-C', value: 0 },
  ]
  const euros = new Intl.NumberFormat('es', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: true })
</script>

<template>
  <UIBarList label="Productos más vendidos" bind:items="products" bind:format="(value) => euros.format(value)" />
</template>`,
	max: `<!-- Cuota de 5 000 €: la barra llena es la cuota, no la fila mayor -->
<UIBarList label="Cuota por comercial" bind:max="5000" bind:items="[
  { key: 'ana', label: 'Ana', value: 4100 },
  { key: 'luis', label: 'Luis', value: 2300 },
]" />`,
	appearance: `<UIBarList label="Visitas" color="success" variant="soft" size="sm" bind:items="visits" />`,
}

/** The copyable examples of the bar-list page, in English. */
export const barListEnglishExamples = {
	barList: `<UIBarList
  label="Sales by channel"
  bind:items="[
    { key: 'web', label: 'Web', value: 4200 },
    { key: 'store', label: 'Store', value: 1800, note: 'London and Leeds' },
    { key: 'marketplace', label: 'Marketplace', value: 950 },
  ]"
/>`,
	format: `<script lang="ts">
  const products = [
    { key: 'laptop', label: 'Laptop', value: 18400, note: '46 units', href: '/products/laptop' },
    { key: 'phone', label: 'Phone', value: 9200, note: '31 units', href: '/products/phone' },
    { key: 'cable', label: 'USB-C cable', value: 0 },
  ]
  const euros = new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: true })
</script>

<template>
  <UIBarList label="Best-selling products" bind:items="products" bind:format="(value) => euros.format(value)" />
</template>`,
	max: `<!-- A quota of 5,000: a full bar is the quota, not the largest row -->
<UIBarList label="Quota by salesperson" bind:max="5000" bind:items="[
  { key: 'ana', label: 'Ana', value: 4100 },
  { key: 'luis', label: 'Luis', value: 2300 },
]" />`,
	appearance: `<UIBarList label="Visits" color="success" variant="soft" size="sm" bind:items="visits" />`,
}
