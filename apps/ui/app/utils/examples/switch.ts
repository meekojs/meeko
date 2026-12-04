/** Ejemplos copiables de /components/switch. */
export const switchExamples = {
	switch: `<UISwitch model="notifications" label="Notificaciones" name="notifications" />`,
	apply: `<script lang="ts">
  const darkMode = signal(false)
  // Se guarda al instante, cada vez que cambia el interruptor.
  effect(() => save(darkMode.value))
</script>

<template>
  <UISwitch model="darkMode" label="Modo oscuro" description="Se aplica al instante." />
</template>`,
}

export const switchEnglishExamples = {
	switch: `<UISwitch model="notifications" label="Notifications" name="notifications" />`,
	apply: `<script lang="ts">
  const darkMode = signal(false)
  // Saved at once, every time the switch changes.
  effect(() => save(darkMode.value))
</script>

<template>
  <UISwitch model="darkMode" label="Dark mode" description="Applies at once." />
</template>`,
}
