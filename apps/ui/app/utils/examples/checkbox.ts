/** Ejemplos copiables de /components/checkbox. */
export const checkboxExamples = {
	checkbox: `<UICheckbox model="accepted" label="Acepto las condiciones"
  description="Puedes retirarlo más tarde." name="accepted" value="yes" required />`,
	invalid: `<UICheckbox model="accepted" label="Acepto las condiciones"
  name="accepted" value="yes" bind:invalid="!accepted.value" describedBy="terms-error" />
<p id="terms-error" role="alert">Debes aceptar las condiciones.</p>`,
}

export const checkboxEnglishExamples = {
	checkbox: `<UICheckbox model="accepted" label="I accept the terms"
  description="You can withdraw it later." name="accepted" value="yes" required />`,
	invalid: `<UICheckbox model="accepted" label="I accept the terms"
  name="accepted" value="yes" bind:invalid="!accepted.value" describedBy="terms-error" />
<p id="terms-error" role="alert">You must accept the terms.</p>`,
}
