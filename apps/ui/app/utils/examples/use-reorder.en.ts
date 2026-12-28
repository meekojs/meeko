import type { useReorderCode as spanish } from './use-reorder'

export const englishUseReorderCode = {
	list: `<script lang="ts">
	const list = useElementRef('list')

	const { keydown, move, news, press } = useReorder(() => list.value, {
		items: () => songs.value,
		nameOf: (song) => song.name,
		onReorder: (next) => (songs.value = next),
	})
<${'/script'}>

<template>
	<ol ref:list on:keydown="keydown" on:pointerdown="press">
		<li each:of="songs.value" each:as="song" each:index="place" each:key="song.id">
			<UIReorderGrip
				bind:count="songs.value.length"
				bind:name="song.name"
				bind:place="place"
				on:move="(to) => move(place, to)"
			/>
			{song.name}
		</li>
	</ol>
	<!-- What a screen reader user hears. -->
	<p class="ui-visually-hidden" role="status">{news.value}</p>
</template>`,
} satisfies typeof spanish
