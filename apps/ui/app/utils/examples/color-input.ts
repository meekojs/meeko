/** Ejemplos copiables de la página de color-input, en español. */
export const colorInputExamples = {
	usage: `<script lang="ts">
  // El modelo es #rrggbb en minúsculas, o "" si no hay color.
  const brand = signal('#ede6cf')
  const swatches = [
    { value: '#ede6cf', label: 'Crema' },
    { value: '#1b3a4b', label: 'Tinta' },
    { value: '#5b7553', label: 'Musgo' },
    { value: '#b5532f', label: 'Arcilla' },
  ]
</script>

<template>
  <UIField id="brand" label="Color de la marca" description="Elige una muestra o abre el selector para otro color.">
    <snippet name="default" params="id, describedBy">
      <UIColorInput name="brand" model="brand" bind:swatches="swatches"
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
</template>`,
	clearable: `<script lang="ts">
  // Con clearable, el botón vuelve el modelo a "".
  const accent = signal('')
</script>

<template>
  <UIField id="accent" label="Color del acento">
    <snippet name="default" params="id">
      <UIColorInput name="accent" model="accent" clearable bind:id="id" />
    </snippet>
  </UIField>
</template>`,
	sizes: `<UIColorInput size="xs" aria-label="Color" model="color" />
<UIColorInput size="xl" aria-label="Color" model="color" bind:swatches="swatches" />`,
	states: `<UIField id="required" label="Color obligatorio" required bind:error="error.value">
  <snippet name="default" params="id, describedBy">
    <UIColorInput model="required" clearable bind:id="id" bind:describedBy="describedBy"
      bind:invalid="Boolean(error.value)" />
  </snippet>
</UIField>

<UIColorInput disabled model="color" bind:swatches="swatches" clearable aria-label="Deshabilitado" />`,
	useForm: `<UIField bind:field="form.field('color')" label="Color de la marca">
  <snippet name="default" params="id, describedBy">
    <UIColorInput bind:field="form.field('color')" bind:describedBy="describedBy"
      bind:swatches="swatches" clearable />
  </snippet>
</UIField>`,
}

/** The copyable examples of the color-input page, in English. */
export const colorInputEnglishExamples = {
	usage: `<script lang="ts">
  // The model is a lower case #rrggbb, or "" for no color.
  const brand = signal('#ede6cf')
  const swatches = [
    { value: '#ede6cf', label: 'Cream' },
    { value: '#1b3a4b', label: 'Ink' },
    { value: '#5b7553', label: 'Moss' },
    { value: '#b5532f', label: 'Clay' },
  ]
</script>

<template>
  <UIField id="brand" label="Brand color" description="Choose a swatch or open the picker for another color.">
    <snippet name="default" params="id, describedBy">
      <UIColorInput name="brand" model="brand" bind:swatches="swatches"
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
</template>`,
	clearable: `<script lang="ts">
  // With clearable, the button sets the model back to "".
  const accent = signal('')
</script>

<template>
  <UIField id="accent" label="Accent color">
    <snippet name="default" params="id">
      <UIColorInput name="accent" model="accent" clearable bind:id="id" />
    </snippet>
  </UIField>
</template>`,
	sizes: `<UIColorInput size="xs" aria-label="Color" model="color" />
<UIColorInput size="xl" aria-label="Color" model="color" bind:swatches="swatches" />`,
	states: `<UIField id="required" label="Required color" required bind:error="error.value">
  <snippet name="default" params="id, describedBy">
    <UIColorInput model="required" clearable bind:id="id" bind:describedBy="describedBy"
      bind:invalid="Boolean(error.value)" />
  </snippet>
</UIField>

<UIColorInput disabled model="color" bind:swatches="swatches" clearable aria-label="Disabled" />`,
	useForm: `<UIField bind:field="form.field('color')" label="Brand color">
  <snippet name="default" params="id, describedBy">
    <UIColorInput bind:field="form.field('color')" bind:describedBy="describedBy"
      bind:swatches="swatches" clearable />
  </snippet>
</UIField>`,
}
