/** Ejemplos copiables de la página de aspect-ratio, en español. */
export const aspectRatioExamples = {
	aspectRatio: `<!-- 16/9 por defecto: la imagen llena la caja y se recorta -->
<UIAspectRatio class="max-w-md">
  <img src="/foto.webp" alt="Un anillo blanco sobre un degradado" />
</UIAspectRatio>

<!-- También vídeos e iframes -->
<UIAspectRatio class="max-w-md">
  <iframe src="https://example.com/embed" title="Presentación"></iframe>
</UIAspectRatio>`,
	ratio: `<UIAspectRatio class="w-40" ratio="1/1" radius="lg">
  <img src="/foto.webp" alt="" />
</UIAspectRatio>

<!-- Un número también vale -->
<UIAspectRatio class="w-40" bind:ratio="9 / 16" radius="lg">
  <img src="/foto.webp" alt="" />
</UIAspectRatio>`,
}

/** The copyable examples of the aspect-ratio page, in English. */
export const aspectRatioEnglishExamples = {
	aspectRatio: `<!-- 16/9 by default: the image fills the box and is cropped -->
<UIAspectRatio class="max-w-md">
  <img src="/photo.webp" alt="A white ring over a gradient" />
</UIAspectRatio>

<!-- Videos and iframes too -->
<UIAspectRatio class="max-w-md">
  <iframe src="https://example.com/embed" title="Presentation"></iframe>
</UIAspectRatio>`,
	ratio: `<UIAspectRatio class="w-40" ratio="1/1" radius="lg">
  <img src="/photo.webp" alt="" />
</UIAspectRatio>

<!-- A number works too -->
<UIAspectRatio class="w-40" bind:ratio="9 / 16" radius="lg">
  <img src="/photo.webp" alt="" />
</UIAspectRatio>`,
}
