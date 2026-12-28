export const fieldEnglishExamples = {
	usage: `<UIField
	group
	label="Opening hours"
	bind:error="hoursError.value"
>
	<!-- control brings the id and what ties the label and the error. -->
	<snippet name="default" params="control">
		<div
			role="group"
			bind:id="control.id"
			bind:aria-describedby="control['aria-describedby']"
			bind:aria-labelledby="control['aria-labelledby']"
		>
			<UITimeInput hideLabel label="Opens" model="from" />
			<UITimeInput hideLabel label="Closes" model="until" />
		</div>
	</snippet>
</UIField>`,
}
