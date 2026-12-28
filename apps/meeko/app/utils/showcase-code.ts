/** The complete .meeko file shown beside the live task filter on the home page. Its texts are those of `home.showcase`. */
export const showcaseCode = {
	page: `<script server lang="ts">
	export const tasks = [
		{ id: 1, title: 'Crear una página', done: true },
		{ id: 2, title: 'Añadir datos de ruta', done: false },
	]
</script>

<script lang="ts">
	const pending = signal(false)
</script>

<template>
	<UIButton on:click="() => (pending.value = !pending.value)">
		{pending.value ? 'Mostrar todas' : 'Mostrar pendientes'}
	</UIButton>
	<ul>
		<li
			each:of="pending.value ? tasks.filter((task) => !task.done) : tasks"
			each:as="task"
			each:key="task.id"
		>
			{task.title}
		</li>
	</ul>
</template>`,
}

export const englishShowcaseCode = {
	page: `<script server lang="ts">
	export const tasks = [
		{ id: 1, title: 'Create a page', done: true },
		{ id: 2, title: 'Add route data', done: false },
	]
</script>

<script lang="ts">
	const pending = signal(false)
</script>

<template>
	<UIButton on:click="() => (pending.value = !pending.value)">
		{pending.value ? 'Show all' : 'Show pending'}
	</UIButton>
	<ul>
		<li
			each:of="pending.value ? tasks.filter((task) => !task.done) : tasks"
			each:as="task"
			each:key="task.id"
		>
			{task.title}
		</li>
	</ul>
</template>`,
}
