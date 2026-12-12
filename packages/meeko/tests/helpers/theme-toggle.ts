/** A theme switch of an application, on the public `useThemeToggle()`: one button that cycles the choices. */
export const themeToggleSource = `<script lang="ts">
import { computed } from "@meekojs/meeko";
import { useRoute, useThemeToggle } from "@meekojs/meeko/framework";
const toggle = useThemeToggle();
const route = useRoute();
const next = computed(() => toggle.choices[(toggle.choices.indexOf(toggle.theme.theme.value) + 1) % toggle.choices.length]!);
const label = computed(() => (toggle.known.value ? \`Tema: \${toggle.theme.theme.value}\` : "Cambiar tema"));
const submit = (event: SubmitEvent): void => {
	event.preventDefault();
	toggle.theme.set(next.value);
};
</script>
<template><form class="toggle" method="post" action="/_meeko/theme" on:submit="submit"><input type="hidden" name="theme" bind:value="next.value" /><input type="hidden" name="return" bind:value="route.url.value" /><button type="submit" bind:aria-label="label.value"><span each:of="toggle.choices" each:as="choice" each:key="choice" bind:data-meeko-theme-icon="choice" aria-hidden="true">{choice}</span></button></form></template>
`
