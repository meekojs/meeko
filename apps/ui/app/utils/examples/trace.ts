/** Ejemplos copiables de la página de trace. */
export const traceExamples = {
	trace: `<script lang="ts">
  const steps = signal<readonly UITraceItem[]>([
    { id: 'plan', title: 'Entender la pregunta', status: 'done' },
    { id: 'search', title: 'Buscar en la documentación', description: '3 fuentes', status: 'running' },
    { id: 'write', title: 'Redactar la respuesta', status: 'pending' },
  ])
</script>

<template>
  <UITrace bind:items="steps.value" label="Razonamiento" />
</template>`,
	detail: `<script lang="ts">
  const calls = {
    search: { query: 'meeko attachment', results: 3 },
  }
  const steps: readonly UITraceItem[] = [
    // Un texto: el detalle plegable
    { id: 'plan', title: 'Planificar', status: 'done', detail: 'Buscar, leer y resumir.' },
    // detail: true pinta el snippet detail; open lo deja abierto al principio
    { id: 'search', title: 'Buscar en la web', status: 'done', icon: 'globe', detail: true, open: true },
  ]
</script>

<template>
  <UITrace bind:items="steps" on:toggle="(step, open) => track(step.id, open)">
    <snippet name="detail" params="step">
      <pre>{JSON.stringify(calls[step.id], null, 2)}</pre>
    </snippet>
  </UITrace>
</template>`,
	links: `<!-- Un enlace en el título; un botón que emite open; y, si el paso se pliega, el destino pasa a un botón a su lado -->
<UITrace
  bind:items="[
    { id: 'docs', title: 'Documentación', status: 'done', href: '/docs', target: '_blank' },
    { id: 'result', title: 'Abrir el resultado', status: 'done', openable: true },
    { id: 'log', title: 'Registro', status: 'done', detail: 'Tres líneas', to: '/logs/[id]', params: { id: '7' } },
  ]"
  on:open="(step) => show(step.id)"
/>`,
	statuses: `<!-- Sin status, un paso es neutro: sirve para las fuentes consultadas -->
<UITrace
  bind:items="[
    { id: 'build', title: 'Compilar', status: 'done' },
    { id: 'test', title: 'Pruebas', description: '3 de 40 fallan', status: 'error' },
    { id: 'deploy', title: 'Desplegar', status: 'pending' },
  ]"
/>
<UITrace
  label="Fuentes consultadas"
  bind:items="[
    { id: 'a', title: 'Guía de instalación', href: 'https://example.com/install' },
    { id: 'b', title: 'Referencia de la API', href: 'https://example.com/api' },
  ]"
/>`,
}

/** The same examples, in English. */
export const traceEnglishExamples = {
	trace: `<script lang="ts">
  const steps = signal<readonly UITraceItem[]>([
    { id: 'plan', title: 'Understand the question', status: 'done' },
    { id: 'search', title: 'Search the documentation', description: '3 sources', status: 'running' },
    { id: 'write', title: 'Write the answer', status: 'pending' },
  ])
</script>

<template>
  <UITrace bind:items="steps.value" label="Reasoning" />
</template>`,
	detail: `<script lang="ts">
  const calls = {
    search: { query: 'meeko attachment', results: 3 },
  }
  const steps: readonly UITraceItem[] = [
    // A text: the folding detail
    { id: 'plan', title: 'Plan', status: 'done', detail: 'Search, read and summarize.' },
    // detail: true paints the detail snippet; open leaves it open at first
    { id: 'search', title: 'Search the web', status: 'done', icon: 'globe', detail: true, open: true },
  ]
</script>

<template>
  <UITrace bind:items="steps" on:toggle="(step, open) => track(step.id, open)">
    <snippet name="detail" params="step">
      <pre>{JSON.stringify(calls[step.id], null, 2)}</pre>
    </snippet>
  </UITrace>
</template>`,
	links: `<!-- A link in the title; a button that emits open; and, if the step folds, the destination moves to a button beside it -->
<UITrace
  bind:items="[
    { id: 'docs', title: 'Documentation', status: 'done', href: '/docs', target: '_blank' },
    { id: 'result', title: 'Open the result', status: 'done', openable: true },
    { id: 'log', title: 'Log', status: 'done', detail: 'Three lines', to: '/logs/[id]', params: { id: '7' } },
  ]"
  on:open="(step) => show(step.id)"
/>`,
	statuses: `<!-- Without status, a step is neutral: it suits the sources consulted -->
<UITrace
  bind:items="[
    { id: 'build', title: 'Build', status: 'done' },
    { id: 'test', title: 'Tests', description: '3 of 40 fail', status: 'error' },
    { id: 'deploy', title: 'Deploy', status: 'pending' },
  ]"
/>
<UITrace
  label="Sources consulted"
  bind:items="[
    { id: 'a', title: 'Installation guide', href: 'https://example.com/install' },
    { id: 'b', title: 'API reference', href: 'https://example.com/api' },
  ]"
/>`,
}
