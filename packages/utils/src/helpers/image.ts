/** Foto reducida por {@link imageShrinkToJpeg}: el JPEG en base64, sin el prefijo `data:`. */
export interface ShrunkImage {
	readonly data: string
	readonly mediaType: 'image/jpeg'
}

const JPEG_PREFIX = 'data:image/jpeg;base64,'

/** Calidades que se prueban en orden. Por debajo de la última se nota más que reducir el tamaño. */
const JPEG_QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45] as const

/** Cuánto se reduce el lado cuando ni la calidad más baja cabe. */
const SIDE_STEP = 0.75

/** Dibuja `bitmap` con el lado mayor en `side` píxeles, sobre blanco: el JPEG no tiene transparencia. */
function drawImage(canvas: HTMLCanvasElement, bitmap: ImageBitmap, side: number): void {
	const scale = side / Math.max(bitmap.width, bitmap.height)
	canvas.width = Math.max(1, Math.round(bitmap.width * scale))
	canvas.height = Math.max(1, Math.round(bitmap.height * scale))
	const context = canvas.getContext('2d')
	if (!context) throw new Error('The browser did not provide a 2D canvas.')
	context.fillStyle = '#fff'
	context.fillRect(0, 0, canvas.width, canvas.height)
	context.imageSmoothingQuality = 'high'
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
}

/**
 * Reduce una foto en el navegador antes de subirla, para que quepa en el cuerpo JSON de una API. La
 * pasa a JPEG con el lado mayor en `maxSide` píxeles como mucho, sin ampliarla, y baja la calidad
 * hasta que el base64 cabe en `maxChars`; si ni así cabe, reduce también el tamaño. Respeta la
 * orientación de la cámara, descarta los metadatos (también la ubicación) y pone fondo blanco a lo
 * transparente.
 *
 * Solo funciona en el navegador. El servidor debe validar igualmente lo que recibe.
 *
 * @param file Imagen elegida por el usuario, en un formato que el navegador sepa abrir.
 * @param maxSide Lado mayor del resultado, en píxeles.
 * @param maxChars Longitud máxima del base64, en caracteres: unos 4 por cada 3 bytes.
 * @throws {RangeError} Si `maxSide` o `maxChars` no son enteros positivos, o si la imagen no cabe ni con un píxel.
 * @throws {Error} Si el navegador no puede abrir la imagen; el motivo va en `cause`.
 *
 * @example
 * ```ts
 * const image = await imageShrinkToJpeg(file, 1600, 950_000)
 * await api.receipts.post({ body: { image } }) // { data: '/9j/4AAQ…', mediaType: 'image/jpeg' }
 * ```
 */
export async function imageShrinkToJpeg(file: File, maxSide: number, maxChars: number): Promise<ShrunkImage> {
	for (const [name, value] of Object.entries({ maxSide, maxChars })) {
		if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`Invalid ${name} ${value}: expected a positive integer.`)
	}
	const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch((cause: unknown) => {
		throw new Error('The browser cannot open this image.', { cause })
	})
	const canvas = document.createElement('canvas')
	try {
		let side = Math.min(maxSide, Math.max(bitmap.width, bitmap.height))
		for (;;) {
			drawImage(canvas, bitmap, side)
			for (const quality of JPEG_QUALITIES) {
				const url = canvas.toDataURL('image/jpeg', quality)
				// A canvas over the browser's size limit encodes to an empty `data:,`.
				if (!url.startsWith(JPEG_PREFIX)) break
				const data = url.slice(JPEG_PREFIX.length)
				if (data.length <= maxChars) return { data, mediaType: 'image/jpeg' }
			}
			if (side === 1) throw new RangeError(`The image does not fit in ${maxChars} characters.`)
			side = Math.max(1, Math.floor(side * SIDE_STEP))
		}
	} finally {
		bitmap.close()
		// Safari keeps the canvas memory until it is collected; an empty canvas frees it now.
		canvas.width = 0
		canvas.height = 0
	}
}
