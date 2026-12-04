/** Ejemplos copiables de /components/date-picker. */
export const datePickerExamples = {
	datePicker: `<script lang="ts">
  const birthday = signal('')
</script>

<template>
  <UIField id="birthday" label="Fecha de nacimiento" hint="Escríbela o elígela en el calendario.">
    <snippet name="default" params="id, describedBy">
      <UIDatePicker model="birthday" name="birthday" bind:id="id"
        bind:describedBy="describedBy" max="2026-12-31" />
    </snippet>
  </UIField>
</template>`,
	limits: `<script lang="ts">
  const delivery = signal('')
  // Sábado y domingo.
  const weekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay())
</script>

<template>
  <UIDatePicker model="delivery" name="delivery" today="2026-12-04"
    min="2026-12-04" max="2027-02-28" bind:isDisabled="weekend" bind:numberOfMonths="2" />
</template>`,
	form: `<form action="/trips" method="post">
  <UIField id="trip" label="Fecha del viaje" required>
    <snippet name="default" params="id, describedBy">
      <UIDatePicker model="trip" name="trip" required bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIButton type="submit">Enviar</UIButton>
</form>`,
	useForm: `<UIField bind:field="form.field('delivery')" label="Entrega">
  <snippet name="default" params="id, describedBy">
    <UIDatePicker bind:field="form.field('delivery')" bind:describedBy="describedBy" min="2026-01-01" />
  </snippet>
</UIField>`,
}

/** The copyable examples of the date picker page, in English. */
export const datePickerEnglishExamples = {
	datePicker: `<script lang="ts">
  const birthday = signal('')
</script>

<template>
  <UIField id="birthday" label="Date of birth" hint="Type it or choose it in the calendar.">
    <snippet name="default" params="id, describedBy">
      <UIDatePicker model="birthday" name="birthday" bind:id="id"
        bind:describedBy="describedBy" max="2026-12-31" />
    </snippet>
  </UIField>
</template>`,
	limits: `<script lang="ts">
  const delivery = signal('')
  // Saturday and Sunday.
  const weekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay())
</script>

<template>
  <UIDatePicker model="delivery" name="delivery" today="2026-12-04"
    min="2026-12-04" max="2027-02-28" bind:isDisabled="weekend" bind:numberOfMonths="2" />
</template>`,
	form: `<form action="/trips" method="post">
  <UIField id="trip" label="Trip date" required>
    <snippet name="default" params="id, describedBy">
      <UIDatePicker model="trip" name="trip" required bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIButton type="submit">Send</UIButton>
</form>`,
	useForm: `<UIField bind:field="form.field('delivery')" label="Delivery">
  <snippet name="default" params="id, describedBy">
    <UIDatePicker bind:field="form.field('delivery')" bind:describedBy="describedBy" min="2026-01-01" />
  </snippet>
</UIField>`,
}
