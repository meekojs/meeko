/** Ejemplos copiables de /components/select. */
export const selectExamples = {
	select: `<script lang="ts">
  const plans = ['Personal', 'Equipo', 'Empresa', 'Educación']
  const topics = ['Accesibilidad', 'Diseño', 'Documentación', 'Rendimiento']
  const plan = signal<string | null>(null)
  const chosen = signal<string[]>([])
</script>

<template>
  <form method="post" action="/subscriptions">
    <label for="plan">Plan</label>
    <UISelect id="plan" model="plan" bind:options="plans"
      name="plan" placeholder="Elige un plan" required />

    <label for="topics">Temas</label>
    <UICombobox id="topics" model="chosen" bind:options="topics"
      name="topics" multiple searchable bind:max="2" />

    <UIButton type="submit">Enviar selección</UIButton>
  </form>
</template>`,
	selectObjects: `<script lang="ts">
  interface Member { id: number; name: string; team: string; role: string; disabled?: boolean }
  const members: Member[] = [
    { id: 1, name: 'Lucía Martín', team: 'Diseño', role: 'Directora de arte' },
    { id: 4, name: 'Mateo Gil', team: 'Ingeniería', role: 'De vacaciones', disabled: true },
  ]
  const owner = signal<Member | null>(null)
</script>

<template>
  <UISelect model="owner" bind:options="members" by="id"
    labelBy="name" groupBy="team" label="Responsable" clearable>
    <snippet name="option" params="member, state">
      <strong>{member.name}</strong>
      <small>{state.disabled ? 'No disponible' : member.role}</small>
    </snippet>
    <snippet name="value" params="member">{member.name} · {member.team}</snippet>
    <snippet name="group" params="team">{team.toUpperCase()}</snippet>
  </UISelect>
</template>`,
	multiple: `<script lang="ts">
  const tags = ['Accesibilidad', 'Diseño', 'Documentación', 'Rendimiento', 'Pruebas']
  const chosen = signal<string[]>([])
</script>

<template>
  <UISelect model="chosen" bind:options="tags" multiple bind:max="3"
    name="tags" label="Etiquetas" placeholder="Elige hasta tres" clearable />
</template>`,
	appearance: `<UISelect model="plan" bind:options="plans" variant="soft" size="lg" />
<UISelect model="plan" bind:options="plans" variant="surface" radius="full" />
<UISelect model="plan" bind:options="plans" variant="ghost" size="sm" />`,
	useForm: `<UIField bind:field="form.field('plan')" label="Plan" required>
  <snippet name="default" params="id, describedBy">
    <UISelect bind:field="form.field('plan')" bind:options="plans" placeholder="Elige un plan" />
  </snippet>
</UIField>`,
}

export const selectEnglishExamples = {
	select: `<script lang="ts">
  const plans = ['Personal', 'Team', 'Business', 'Education']
  const topics = ['Accessibility', 'Design', 'Documentation', 'Performance']
  const plan = signal<string | null>(null)
  const chosen = signal<string[]>([])
</script>

<template>
  <form method="post" action="/subscriptions">
    <label for="plan">Plan</label>
    <UISelect id="plan" model="plan" bind:options="plans"
      name="plan" placeholder="Choose a plan" required />

    <label for="topics">Topics</label>
    <UICombobox id="topics" model="chosen" bind:options="topics"
      name="topics" multiple searchable bind:max="2" />

    <UIButton type="submit">Send selection</UIButton>
  </form>
</template>`,
	selectObjects: `<script lang="ts">
  interface Member { id: number; name: string; team: string; role: string; disabled?: boolean }
  const members: Member[] = [
    { id: 1, name: 'Lucía Martín', team: 'Design', role: 'Art director' },
    { id: 4, name: 'Mateo Gil', team: 'Engineering', role: 'On vacation', disabled: true },
  ]
  const owner = signal<Member | null>(null)
</script>

<template>
  <UISelect model="owner" bind:options="members" by="id"
    labelBy="name" groupBy="team" label="Owner" clearable>
    <snippet name="option" params="member, state">
      <strong>{member.name}</strong>
      <small>{state.disabled ? 'Unavailable' : member.role}</small>
    </snippet>
    <snippet name="value" params="member">{member.name} · {member.team}</snippet>
    <snippet name="group" params="team">{team.toUpperCase()}</snippet>
  </UISelect>
</template>`,
	multiple: `<script lang="ts">
  const tags = ['Accessibility', 'Design', 'Docs', 'Performance', 'Testing']
  const chosen = signal<string[]>([])
</script>

<template>
  <UISelect model="chosen" bind:options="tags" multiple bind:max="3"
    name="tags" label="Tags" placeholder="Choose up to three" clearable />
</template>`,
	appearance: `<UISelect model="plan" bind:options="plans" variant="soft" size="lg" />
<UISelect model="plan" bind:options="plans" variant="surface" radius="full" />
<UISelect model="plan" bind:options="plans" variant="ghost" size="sm" />`,
	useForm: `<UIField bind:field="form.field('plan')" label="Plan" required>
  <snippet name="default" params="id, describedBy">
    <UISelect bind:field="form.field('plan')" bind:options="plans" placeholder="Choose a plan" />
  </snippet>
</UIField>`,
}
