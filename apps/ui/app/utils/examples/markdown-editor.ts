/** Ejemplos copiables de /components/markdown-editor. */
export const markdownEditorExamples = {
	editorConfig: `// bun add @meekojs/editor
// meeko.config.ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/editor'],
})`,
	editor: `<script lang="ts">
	const markdown = signal('# Título')
	const mode = signal<'visual' | 'code'>('visual')
</script>

<template>
	<UIMarkdownEditor label="Contenido" model="markdown" model:mode="mode" />
</template>`,
	tools: `<UIMarkdownEditor label="Contenido" model="markdown">
	<snippet name="tools">
		<UIButton size="sm" on:click="save">Guardar</UIButton>
	</snippet>
</UIMarkdownEditor>`,
	height: `.docs-editor {
	--editor-height: 28rem;
}`,
}

export const markdownEditorEnglishExamples = {
	editorConfig: `// bun add @meekojs/editor
// meeko.config.ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/editor'],
})`,
	editor: `<script lang="ts">
	const markdown = signal('# Title')
	const mode = signal<'visual' | 'code'>('visual')
</script>

<template>
	<UIMarkdownEditor label="Content" model="markdown" model:mode="mode" />
</template>`,
	tools: `<UIMarkdownEditor label="Content" model="markdown">
	<snippet name="tools">
		<UIButton size="sm" on:click="save">Save</UIButton>
	</snippet>
</UIMarkdownEditor>`,
	height: `.docs-editor {
	--editor-height: 28rem;
}`,
}
