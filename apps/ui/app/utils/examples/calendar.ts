/** Ejemplos copiables de /components/calendar. */
export const calendarExamples = {
	calendar: `<script lang="ts">
  const date = signal('')
</script>

<template>
  <UICalendar label="Fecha de entrega" model:value="date" />
  <p>{date.value || 'Ninguna fecha elegida.'}</p>
</template>`,
	range: `<script lang="ts">
  const period = signal({ from: '', to: '' })
</script>

<template>
  <UICalendar label="Periodo de la reserva" mode="range" model:value="period"
    bind:numberOfMonths="2" bind:maxDays="14"
    on:change="(value) => save(value.from, value.to)" />
</template>`,
	multiple: `<script lang="ts">
  const days = signal<string[]>([])
  // Sábado y domingo.
  const weekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay())
</script>

<template>
  <UICalendar label="Días de entrega" mode="multiple" model:value="days" bind:isDisabled="weekend" />
</template>`,
	month: `<script lang="ts">
  const month = signal('2026-12')
  const limited = signal('')
</script>

<template>
  <UICalendar label="Calendario con límites" model:month="month" model:value="limited"
    today="2026-12-04" min="2026-11-15" max="2027-01-20" />
  <UIButton variant="outline" on:click="() => (month.value = '2027-01')">Ir a enero de 2027</UIButton>
</template>`,
}

/** The copyable examples of the calendar page, in English. */
export const calendarEnglishExamples = {
	calendar: `<script lang="ts">
  const date = signal('')
</script>

<template>
  <UICalendar label="Delivery date" model:value="date" />
  <p>{date.value || 'No date chosen.'}</p>
</template>`,
	range: `<script lang="ts">
  const period = signal({ from: '', to: '' })
</script>

<template>
  <UICalendar label="Booking period" mode="range" model:value="period"
    bind:numberOfMonths="2" bind:maxDays="14"
    on:change="(value) => save(value.from, value.to)" />
</template>`,
	multiple: `<script lang="ts">
  const days = signal<string[]>([])
  // Saturday and Sunday.
  const weekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay())
</script>

<template>
  <UICalendar label="Delivery days" mode="multiple" model:value="days" bind:isDisabled="weekend" />
</template>`,
	month: `<script lang="ts">
  const month = signal('2026-12')
  const limited = signal('')
</script>

<template>
  <UICalendar label="Calendar with limits" model:month="month" model:value="limited"
    today="2026-12-04" min="2026-11-15" max="2027-01-20" />
  <UIButton variant="outline" on:click="() => (month.value = '2027-01')">Go to January 2027</UIButton>
</template>`,
}
