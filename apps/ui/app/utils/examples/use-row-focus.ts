/** Cómo se escribe useRowFocus en una lista propia. */
export const rowFocusExamples = {
	usage: `<script lang="ts">
	const enter = useRowFocus()
</script>

<template>
	<div>
		<ul on:focusin="enter">
			<li each:of="people.value" each:as="person" each:key="person.id">
				{person.name}
				<UIButton on:click="() => remove(person)">Quitar</UIButton>
			</li>
		</ul>
	</div>
</template>`,
}

export const rowFocusEnglishExamples: typeof rowFocusExamples = {
	usage: `<script lang="ts">
	const enter = useRowFocus()
</script>

<template>
	<div>
		<ul on:focusin="enter">
			<li each:of="people.value" each:as="person" each:key="person.id">
				{person.name}
				<UIButton on:click="() => remove(person)">Remove</UIButton>
			</li>
		</ul>
	</div>
</template>`,
}
