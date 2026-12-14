/** Ejemplos copiables de /components/checkbox. */
export const checkboxExamples = {
	checkbox: `<UICheckbox model="accepted" label="Acepto las condiciones"
  description="Puedes retirarlo más tarde." name="accepted" value="yes" required />`,
	invalid: `<UICheckbox model="accepted" label="Acepto las condiciones"
  name="accepted" value="yes" bind:error="accepted.value ? undefined : 'Debes aceptar las condiciones.'" />`,
}

export const checkboxEnglishExamples = {
	checkbox: `<UICheckbox model="accepted" label="I accept the terms"
  description="You can withdraw it later." name="accepted" value="yes" required />`,
	invalid: `<UICheckbox model="accepted" label="I accept the terms"
  name="accepted" value="yes" bind:error="accepted.value ? undefined : 'You must accept the terms.'" />`,
}
