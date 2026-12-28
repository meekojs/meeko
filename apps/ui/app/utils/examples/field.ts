/** Código de la página de field que no sale de un ejemplo que funciona. */
export const fieldExamples = {
	usage: `<UIField
	group
	label="Horario de atención"
	bind:error="hoursError.value"
>
	<!-- control trae el id y lo que une la etiqueta y el error. -->
	<snippet name="default" params="control">
		<div
			role="group"
			bind:id="control.id"
			bind:aria-describedby="control['aria-describedby']"
			bind:aria-labelledby="control['aria-labelledby']"
		>
			<UITimeInput hideLabel label="Abre" model="from" />
			<UITimeInput hideLabel label="Cierra" model="until" />
		</div>
	</snippet>
</UIField>`,
}
