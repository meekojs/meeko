/** Ejemplos copiables de la página de code-block. */
export const codeBlockExamples = {
	codeBlock: `<UICodeBlock label="Terminal" code="pnpm add @meekojs/ui" />
<UICodeBlock verdict="good" verdictLabel="Bien" lang="ts" bind:code="good" />
<UICodeBlock mode="log" label="Registro" bind:code="log" />

<!-- Un pre ya resaltado (Shiki): html pinta, code es lo que se copia -->
<UICodeBlock label="Ejemplo" lang="ts" bind:html="highlighted" bind:code="source" />`,
}

/** Los mismos ejemplos, en inglés. */
export const codeBlockEnglishExamples = {
	codeBlock: `<UICodeBlock label="Terminal" code="pnpm add @meekojs/ui" />
<UICodeBlock verdict="good" verdictLabel="Good" lang="ts" bind:code="good" />
<UICodeBlock mode="log" label="Log" bind:code="log" />

<!-- An already highlighted pre (Shiki): html is painted, code is what gets copied -->
<UICodeBlock label="Example" lang="ts" bind:html="highlighted" bind:code="source" />`,
}
