/** Ejemplos copiables de /components/markdown-editor. */
export const markdownEditorExamples = {
	editorConfig: `// pnpm add @milkdown/crepe @milkdown/kit @codemirror/language @codemirror/view \\
//   @codemirror/lang-javascript @codemirror/lang-html @codemirror/lang-css @codemirror/lang-json @lezer/highlight
// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/ui', '@meekojs/ui/editor'],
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
  --ui-markdown-editor-height: 28rem;
}`,
}

export const markdownEditorEnglishExamples = {
	editorConfig: `// pnpm add @milkdown/crepe @milkdown/kit @codemirror/language @codemirror/view \\
//   @codemirror/lang-javascript @codemirror/lang-html @codemirror/lang-css @codemirror/lang-json @lezer/highlight
// meeko.config.ts
export default defineMeekoConfig({
  modules: ['@meekojs/ui', '@meekojs/ui/editor'],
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
  --ui-markdown-editor-height: 28rem;
}`,
}
