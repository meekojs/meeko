/** Ejemplos copiables de la página de copy-button, en español. */
export const copyButtonExamples = {
	copyButton: `<script lang="ts">
  const copies = signal(0)
</script>

<template>
<UICopyButton value="pnpm add @meekojs/ui" on:copy="() => copies.value++" />
<UICopyButton value="https://ui.meekojs.com" label="Copiar enlace" variant="outline" size="sm" />
<UICopyButton value="sk_test_4f8a" iconOnly label="Copiar el token"
  on:copyError="(error) => console.warn(error)" />
</template>`,
	copyButtonTokens: `/* Los colores del resultado, sólo donde el texto no va sobre un sólido */
.billing {
  --ui-copy-button-copied-color: var(--ui-color-info-text);
  --ui-copy-button-failed-color: var(--ui-color-warning-text);
}`,
}

/** The copyable examples of the copy-button page, in English. */
export const copyButtonEnglishExamples = {
	copyButton: `<script lang="ts">
  const copies = signal(0)
</script>

<template>
<UICopyButton value="pnpm add @meekojs/ui" on:copy="() => copies.value++" />
<UICopyButton value="https://ui.meekojs.com" label="Copy link" variant="outline" size="sm" />
<UICopyButton value="sk_test_4f8a" iconOnly label="Copy the token"
  on:copyError="(error) => console.warn(error)" />
</template>`,
	copyButtonTokens: `/* The colors of the result, only where the text is not on a solid */
.billing {
  --ui-copy-button-copied-color: var(--ui-color-info-text);
  --ui-copy-button-failed-color: var(--ui-color-warning-text);
}`,
}
