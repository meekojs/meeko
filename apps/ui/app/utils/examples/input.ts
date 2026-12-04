/** Ejemplos copiables de /components/input. */
export const inputExamples = {
	basic: `<label for="email">Correo de trabajo</label>
<UIInput id="email" type="email" name="email" autocomplete="email" model="email" />

<label for="password">Contraseña</label>
<UIInput id="password" type="password" name="password"
  autocomplete="current-password" reveal model="password" />`,
	appearance: `<label for="appearance-email">Correo de trabajo</label>
<UIInput
	id="appearance-email"
	type="email"
	placeholder="name@example.com"
	variant="surface"
	color="primary"
	size="lg"
	radius="lg"
/>
<label for="appearance-input-outline">outline</label>
<UIInput
	id="appearance-input-outline"
	variant="outline"
	color="primary"
/>
<label for="appearance-input-ghost">ghost</label>
<UIInput
	id="appearance-input-ghost"
	variant="ghost"
	color="primary"
/>
<label for="appearance-input-soft">soft</label>
<UIInput
	id="appearance-input-soft"
	variant="soft"
	color="primary"
/>`,
	field: `<UIField id="name" label="Nombre" bind:error="error.value" required>
  <snippet name="default" params="id, describedBy">
    <UIInput bind:id="id" bind:describedBy="describedBy"
      model="name" bind:invalid="Boolean(error.value)" required />
  </snippet>
</UIField>`,
}

export const inputEnglishExamples = {
	basic: `<label for="email">Work email</label>
<UIInput id="email" type="email" name="email" autocomplete="email" model="email" />

<label for="password">Password</label>
<UIInput id="password" type="password" name="password"
  autocomplete="current-password" reveal model="password" />`,
	appearance: `<label for="appearance-email">Work email</label>
<UIInput
	id="appearance-email"
	type="email"
	placeholder="name@example.com"
	variant="surface"
	color="primary"
	size="lg"
	radius="lg"
/>
<label for="appearance-input-outline">outline</label>
<UIInput
	id="appearance-input-outline"
	variant="outline"
	color="primary"
/>
<label for="appearance-input-ghost">ghost</label>
<UIInput
	id="appearance-input-ghost"
	variant="ghost"
	color="primary"
/>
<label for="appearance-input-soft">soft</label>
<UIInput
	id="appearance-input-soft"
	variant="soft"
	color="primary"
/>`,
	field: `<UIField id="name" label="Name" bind:error="error.value" required>
  <snippet name="default" params="id, describedBy">
    <UIInput bind:id="id" bind:describedBy="describedBy"
      model="name" bind:invalid="Boolean(error.value)" required />
  </snippet>
</UIField>`,
}
