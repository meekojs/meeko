/** Ejemplos copiables de la página de diff. */
export const diffExamples = {
	diff: `<UIDiff label="Cambios en la guía" bind:diff="patch" />`,
	diffSample: `--- a/guide.md
+++ b/guide.md
@@ -1,3 +1,3 @@
 # Guía
-Instala con npm.
+Instala con pnpm.
 Después, registra el módulo.`,
}

/** Los mismos ejemplos, en inglés. */
export const diffEnglishExamples = {
	diff: `<UIDiff label="Changes to the guide" bind:diff="patch" />`,
	diffSample: `--- a/guide.md
+++ b/guide.md
@@ -1,3 +1,3 @@
 # Guide
-Install with npm.
+Install with pnpm.
 Then, register the module.`,
}
