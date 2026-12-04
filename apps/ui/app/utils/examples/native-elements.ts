/** Ejemplos copiables de /native-elements. */
export const nativeElementsExamples = {
	nativeElements: `<progress value="0.6" aria-label="Subida"></progress>
<progress aria-label="Cargando"></progress>

<meter min="0" max="100" low="25" high="75" optimum="100" value="90">90 %</meter>
<meter min="0" max="100" low="25" high="75" optimum="100" value="50">50 %</meter>
<meter min="0" max="100" low="25" high="75" optimum="100" value="10">10 %</meter>

<input type="file" accept="image/*" multiple aria-label="Fotos" />`,
	nativeElementsTokens: `:root {
  --ui-progress-height: 0.25rem;
  --ui-progress-color: var(--ui-color-success);
  --ui-meter-suboptimum-color: var(--ui-color-orange-9);
  --ui-file-button-bg: var(--ui-color-primary-soft);
}`,
	optOut: `export default defineMeekoConfig({
  ui: { base: false },
})`,
}

export const nativeElementsEnglishExamples = {
	nativeElements: `<progress value="0.6" aria-label="Upload"></progress>
<progress aria-label="Loading"></progress>

<meter min="0" max="100" low="25" high="75" optimum="100" value="90">90%</meter>
<meter min="0" max="100" low="25" high="75" optimum="100" value="50">50%</meter>
<meter min="0" max="100" low="25" high="75" optimum="100" value="10">10%</meter>

<input type="file" accept="image/*" multiple aria-label="Photos" />`,
	nativeElementsTokens: `:root {
  --ui-progress-height: 0.25rem;
  --ui-progress-color: var(--ui-color-success);
  --ui-meter-suboptimum-color: var(--ui-color-orange-9);
  --ui-file-button-bg: var(--ui-color-primary-soft);
}`,
	optOut: `export default defineMeekoConfig({
  ui: { base: false },
})`,
}
