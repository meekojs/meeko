/** Ejemplos copiables de la página de number-input, en español. */
export const numberInputExamples = {
	usage: `<script lang="ts">
  // El modelo es un número, o null con el campo vacío o a medio escribir.
  const quantity = signal<number | null>(1)
  const price = signal<number | null>(9.5)
</script>

<template>
  <UIField id="quantity" label="Cantidad" description="Entre 0 y 10.">
    <snippet name="default" params="id, describedBy">
      <UINumberInput name="quantity" inputmode="numeric" model="quantity"
        bind:min="0" bind:max="10" bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIField id="price" label="Precio" description="Con un paso de 0,5.">
    <snippet name="default" params="id, describedBy">
      <UINumberInput name="price" model="price" bind:min="0" bind:step="0.5"
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
</template>`,
	appearance: `<!-- variant, color, size y radius son los de UIInput -->
<UINumberInput variant="soft" aria-label="Cantidad" />
<UINumberInput size="lg" radius="full" aria-label="Cantidad" />`,
	split: `<UIField id="units" label="Unidades" width="xs">
  <snippet name="default" params="id">
    <UINumberInput name="units" buttons="split" model="units" bind:min="1" bind:max="10" bind:id="id" />
  </snippet>
</UIField>`,
	states: `<UIField id="guests" label="Invitados" required bind:error="guestsError.value">
  <snippet name="default" params="id, describedBy">
    <UINumberInput name="guests" required model="guests" bind:min="1"
      bind:id="id" bind:describedBy="describedBy" bind:invalid="Boolean(guestsError.value)" />
  </snippet>
</UIField>

<UINumberInput readonly model="fixed" aria-label="Solo lectura" />
<UINumberInput disabled aria-label="Deshabilitado" />`,
	group: `<UIField id="amount" label="Importe">
  <snippet name="default" params="id">
    <UIInputGroup class="max-w-xs">
      <snippet name="start"><span aria-hidden="true">€</span></snippet>
      <UINumberInput name="amount" describedBy="amount-unit" model="amount" bind:min="0" bind:id="id" />
      <snippet name="end"><span id="amount-unit">EUR</span></snippet>
    </UIInputGroup>
  </snippet>
</UIField>`,
	useForm: `<UIField bind:field="form.field('age')" label="Edad">
  <snippet name="default" params="id, describedBy">
    <UINumberInput bind:field="form.field('age')" bind:describedBy="describedBy" bind:min="0" bind:max="99" />
  </snippet>
</UIField>`,
}

/** The copyable examples of the number-input page, in English. */
export const numberInputEnglishExamples = {
	usage: `<script lang="ts">
  // The model is a number, or null while the field is empty or half-typed.
  const quantity = signal<number | null>(1)
  const price = signal<number | null>(9.5)
</script>

<template>
  <UIField id="quantity" label="Quantity" description="Between 0 and 10.">
    <snippet name="default" params="id, describedBy">
      <UINumberInput name="quantity" inputmode="numeric" model="quantity"
        bind:min="0" bind:max="10" bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIField id="price" label="Price" description="With a step of 0.5.">
    <snippet name="default" params="id, describedBy">
      <UINumberInput name="price" model="price" bind:min="0" bind:step="0.5"
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
</template>`,
	appearance: `<!-- variant, color, size and radius are those of UIInput -->
<UINumberInput variant="soft" aria-label="Quantity" />
<UINumberInput size="lg" radius="full" aria-label="Quantity" />`,
	split: `<UIField id="units" label="Units" width="xs">
  <snippet name="default" params="id">
    <UINumberInput name="units" buttons="split" model="units" bind:min="1" bind:max="10" bind:id="id" />
  </snippet>
</UIField>`,
	states: `<UIField id="guests" label="Guests" required bind:error="guestsError.value">
  <snippet name="default" params="id, describedBy">
    <UINumberInput name="guests" required model="guests" bind:min="1"
      bind:id="id" bind:describedBy="describedBy" bind:invalid="Boolean(guestsError.value)" />
  </snippet>
</UIField>

<UINumberInput readonly model="fixed" aria-label="Read-only" />
<UINumberInput disabled aria-label="Disabled" />`,
	group: `<UIField id="amount" label="Amount">
  <snippet name="default" params="id">
    <UIInputGroup class="max-w-xs">
      <snippet name="start"><span aria-hidden="true">€</span></snippet>
      <UINumberInput name="amount" describedBy="amount-unit" model="amount" bind:min="0" bind:id="id" />
      <snippet name="end"><span id="amount-unit">EUR</span></snippet>
    </UIInputGroup>
  </snippet>
</UIField>`,
	useForm: `<UIField bind:field="form.field('age')" label="Age">
  <snippet name="default" params="id, describedBy">
    <UINumberInput bind:field="form.field('age')" bind:describedBy="describedBy" bind:min="0" bind:max="99" />
  </snippet>
</UIField>`,
}
