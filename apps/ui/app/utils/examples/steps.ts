/** Ejemplos copiables de la página de steps, en español. */
export const stepsExamples = {
	steps: `<script lang="ts">
  const steps = [
    { title: 'Cuenta', description: 'Datos básicos' },
    { title: 'Equipo', description: 'Invita a tus compañeros' },
    { title: 'Facturación', description: 'Plan y pago' },
  ]
  const current = signal(1)
</script>

<template>
  <UISteps aria-label="Alta" bind:current="current.value" bind:items="steps" />
</template>`,
	appearance: `<!-- Indicador con número o con punto, en dos tamaños -->
<UISteps variant="dots" size="sm" bind:current="2" bind:items="steps" />

<!-- Siempre en columna, también desde md -->
<UISteps orientation="vertical" color="success" bind:current="1" bind:items="steps" />`,
	icons: `<!-- icon: el nombre de un icono del paquete o el trazo d de un path de 16 por 16 -->
<UISteps
  bind:current="1"
  bind:items="[
    { title: 'Cuenta', icon: 'person' },
    { title: 'Equipo', icon: 'M3 8h10M8 3v10' },
    { title: 'Web', icon: 'globe' },
  ]"
/>`,
	status: `<!-- Un status propio gana a current -->
<UISteps
  bind:items="[
    { title: 'Cuenta', status: 'complete' },
    { title: 'Equipo', status: 'complete' },
    { title: 'Facturación', status: 'current' },
    { title: 'Lanzamiento' },
  ]"
/>`,
	timeline: `<UISteps
  variant="timeline"
  bind:current="1"
  bind:items="[
    { title: 'Arranque', date: '15 de enero', description: 'Alcance y equipo.' },
    { title: 'Beta', date: '12 de marzo', description: 'Primeros clientes.' },
    { title: 'Lanzamiento', date: '3 de junio' },
  ]"
/>`,
	list: `<UISteps variant="list" bind:items="process">
  <snippet name="aside" params="item, index">
    <UIBadge color="success" radius="sm">Fase {index + 1}</UIBadge>
  </snippet>
</UISteps>`,
	content: `<UISteps variant="timeline" aria-label="Entregas" bind:items="steps">
  <snippet name="content" params="step, index">
    <p>{notes[index]}</p>
  </snippet>
</UISteps>`,
}

/** The copyable examples of the steps page, in English. */
export const stepsEnglishExamples = {
	steps: `<script lang="ts">
  const steps = [
    { title: 'Account', description: 'Basic details' },
    { title: 'Team', description: 'Invite your colleagues' },
    { title: 'Billing', description: 'Plan and payment' },
  ]
  const current = signal(1)
</script>

<template>
  <UISteps aria-label="Sign-up" bind:current="current.value" bind:items="steps" />
</template>`,
	appearance: `<!-- Indicator with a number or with a dot, in two sizes -->
<UISteps variant="dots" size="sm" bind:current="2" bind:items="steps" />

<!-- Always in a column, also from md -->
<UISteps orientation="vertical" color="success" bind:current="1" bind:items="steps" />`,
	icons: `<!-- icon: the name of an icon of the package or the d stroke of a 16 by 16 path -->
<UISteps
  bind:current="1"
  bind:items="[
    { title: 'Account', icon: 'person' },
    { title: 'Team', icon: 'M3 8h10M8 3v10' },
    { title: 'Web', icon: 'globe' },
  ]"
/>`,
	status: `<!-- A status of its own wins over current -->
<UISteps
  bind:items="[
    { title: 'Account', status: 'complete' },
    { title: 'Team', status: 'complete' },
    { title: 'Billing', status: 'current' },
    { title: 'Launch' },
  ]"
/>`,
	timeline: `<UISteps
  variant="timeline"
  bind:current="1"
  bind:items="[
    { title: 'Kickoff', date: 'January 15', description: 'Scope and team.' },
    { title: 'Beta', date: 'March 12', description: 'First customers.' },
    { title: 'Launch', date: 'June 3' },
  ]"
/>`,
	list: `<UISteps variant="list" bind:items="process">
  <snippet name="aside" params="item, index">
    <UIBadge color="success" radius="sm">Phase {index + 1}</UIBadge>
  </snippet>
</UISteps>`,
	content: `<UISteps variant="timeline" aria-label="Deliveries" bind:items="steps">
  <snippet name="content" params="step, index">
    <p>{notes[index]}</p>
  </snippet>
</UISteps>`,
}
