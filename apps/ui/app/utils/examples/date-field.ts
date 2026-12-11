/** Ejemplos copiables de /components/date-field. */
export const dateFieldExamples = {
	dateField: `<script lang="ts">
  const birthday = signal('')
</script>

<template>
  <UIField id="birthday" label="Fecha de nacimiento" hint="Escríbela con números o pégala.">
    <snippet name="default" params="id, describedBy">
      <UIDateField model="birthday" name="birthday" bind:id="id"
        bind:describedBy="describedBy" max="2026-12-31" />
    </snippet>
  </UIField>
</template>`,
	limits: `<script lang="ts">
  const delivery = signal('')
</script>

<template>
  <UIDateField model="delivery" name="delivery" min="2026-12-04" max="2027-02-28" />
</template>`,
	form: `<form action="/trips" method="post">
  <UIField id="trip" label="Fecha del viaje" required>
    <snippet name="default" params="id, describedBy">
      <UIDateField model="trip" name="trip" required bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIButton type="submit">Enviar</UIButton>
</form>`,
	useForm: `<UIField bind:field="form.field('delivery')" label="Entrega">
  <snippet name="default" params="id, describedBy">
    <UIDateField bind:field="form.field('delivery')" bind:describedBy="describedBy" min="2026-01-01" />
  </snippet>
</UIField>`,
}

/** The copyable examples of the date field page, in English. */
export const dateFieldEnglishExamples = {
	dateField: `<script lang="ts">
  const birthday = signal('')
</script>

<template>
  <UIField id="birthday" label="Date of birth" hint="Type it with numbers or paste it.">
    <snippet name="default" params="id, describedBy">
      <UIDateField model="birthday" name="birthday" bind:id="id"
        bind:describedBy="describedBy" max="2026-12-31" />
    </snippet>
  </UIField>
</template>`,
	limits: `<script lang="ts">
  const delivery = signal('')
</script>

<template>
  <UIDateField model="delivery" name="delivery" min="2026-12-04" max="2027-02-28" />
</template>`,
	form: `<form action="/trips" method="post">
  <UIField id="trip" label="Trip date" required>
    <snippet name="default" params="id, describedBy">
      <UIDateField model="trip" name="trip" required bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIButton type="submit">Send</UIButton>
</form>`,
	useForm: `<UIField bind:field="form.field('delivery')" label="Delivery">
  <snippet name="default" params="id, describedBy">
    <UIDateField bind:field="form.field('delivery')" bind:describedBy="describedBy" min="2026-01-01" />
  </snippet>
</UIField>`,
}
