import { MP4_MAX_BYTES, mp4Blob, type Mp4Sample } from './mp4'

/** Opciones de {@link recordCanvas}. */
export interface CanvasVideoOptions {
	/** Bits por segundo del vídeo. */
	bitrate: number
	/** El lienzo que se graba. Su ancho y su alto deben ser pares: H.264 codifica en bloques de 2×2 píxeles. */
	canvas: HTMLCanvasElement
	/** Fotogramas por segundo del vídeo; la velocidad es fija. */
	fps: number
	/** Cuántos fotogramas tiene el vídeo. */
	frames: number
	/** Se llama con los fotogramas enviados al codificador, de 1 a `frames`. */
	onProgress: (done: number) => void
	/** Dibuja en `canvas` el fotograma `frame` (desde 0). Se espera a que el codificador tenga hueco antes de cada llamada. */
	paint: (frame: number) => void
	/** Cancela la grabación: la promesa se rechaza con `signal.reason`. */
	signal: AbortSignal
}

/** Fotogramas que se dejan en la cola del codificador antes de esperar a que la vacíe; acota la memoria. */
export const CANVAS_VIDEO_MAX_QUEUE = 8

/** El reloj del archivo: divisible por las velocidades habituales (24, 25, 30, 50, 60) y con precisión de sobra. */
const VIDEO_TIMESCALE = 90_000

/** Un fotograma clave cada tantos segundos. */
const KEY_FRAME_SECONDS = 2

const MICROSECONDS = 1_000_000

/**
 * Perfiles H.264 por orden de preferencia, el primero que admita el navegador: Baseline, Main y High. Los
 * tres se prueban sin fotogramas B, que este escritor no admite.
 */
const PROFILES = ['42', '4d', '64'] as const

/** Niveles de H.264 de menor a mayor: su código, los macrobloques por segundo y por fotograma que admiten. */
const LEVELS = [
	[0x1e, 40_500, 1620],
	[0x1f, 108_000, 3600],
	[0x20, 216_000, 5120],
	[0x28, 245_760, 8192],
	[0x2a, 522_240, 8704],
	[0x32, 589_824, 22_080],
	[0x33, 983_040, 36_864],
	[0x34, 2_073_600, 36_864],
	[0x3c, 4_177_920, 139_264],
	[0x3d, 8_355_840, 139_264],
	[0x3e, 16_711_680, 139_264],
] as const

/** El nivel de H.264 más bajo que admite ese tamaño y esa velocidad, o `undefined` si ninguno. */
function h264Level(width: number, height: number, fps: number): number | undefined {
	const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16)
	return LEVELS.find(([, perSecond, perFrame]) => macroblocks <= perFrame && macroblocks * fps <= perSecond)?.[0]
}

/** Marca de tiempo de un fotograma, en microsegundos. */
function timestampOf(frame: number, fps: number): number {
	return Math.round((frame * MICROSECONDS) / fps)
}

/** Los ticks del reloj del archivo que dura un fotograma; los redondeos no se acumulan. */
function durationOf(frame: number, fps: number): number {
	return Math.round(((frame + 1) * VIDEO_TIMESCALE) / fps) - Math.round((frame * VIDEO_TIMESCALE) / fps)
}

/** La primera configuración H.264 que el navegador puede codificar, o `null`. */
async function supportedConfig(options: CanvasVideoOptions): Promise<VideoEncoderConfig | null> {
	const { bitrate, canvas, fps } = options
	const level = h264Level(canvas.width, canvas.height, fps)
	if (level === undefined) return null
	for (const profile of PROFILES) {
		const candidate: VideoEncoderConfig = {
			avc: { format: 'avc' },
			bitrate,
			codec: `avc1.${profile}00${level.toString(16)}`,
			framerate: fps,
			height: canvas.height,
			width: canvas.width,
		}
		const support = await VideoEncoder.isConfigSupported(candidate).catch(() => null)
		if (support?.supported) return support.config ?? candidate
	}
	return null
}

/**
 * Graba un `<canvas>` como un MP4 H.264, fotograma a fotograma, con WebCodecs y sin dependencias. A
 * diferencia de `MediaRecorder` no va en tiempo real: sale cada fotograma, aunque el equipo sea lento, y el
 * archivo es siempre MP4. El índice va delante, así que se reproduce mientras se descarga.
 *
 * Dibuja con `paint` y codifica uno a uno, con un máximo de {@link CANVAS_VIDEO_MAX_QUEUE} fotogramas en la
 * cola del codificador. Cierra siempre el codificador y cada `VideoFrame`, también al cancelar o fallar.
 * Los fotogramas ya codificados se guardan en memoria: el vídeo no puede pasar de 4 GiB
 * ({@link MP4_MAX_BYTES}); antes se rechaza con un `RangeError`.
 *
 * Solo funciona en un navegador con WebCodecs, que exige un contexto seguro (HTTPS o `localhost`). El lienzo
 * no debe cambiar de tamaño mientras se graba.
 *
 * @returns El MP4, o `null` si no hay WebCodecs o el navegador no puede codificar H.264 a ese tamaño.
 * @throws {RangeError} Si `frames`, `fps` o `bitrate` no son números positivos, `frames` no es un entero, o
 * el ancho o el alto del lienzo no son enteros pares.
 * @throws El `signal.reason` si se cancela, el error del codificador si falla, y el de `paint` y `onProgress` si lanzan.
 *
 * @example
 * ```ts
 * const video = await recordCanvas({ bitrate: 16e6, canvas, fps: 60, frames: 720, onProgress, paint: (frame) => draw(frame / 60), signal })
 * if (video) download(video, 'animation.mp4')
 * ```
 */
export async function recordCanvas(options: CanvasVideoOptions): Promise<Blob | null> {
	const { bitrate, canvas, fps, frames, onProgress, paint, signal } = options
	for (const [name, value] of Object.entries({ bitrate, fps, frames })) {
		if (!Number.isFinite(value) || value <= 0) throw new RangeError(`Invalid ${name} ${value}: expected a positive number.`)
	}
	if (!Number.isSafeInteger(frames)) throw new RangeError(`Invalid frames ${frames}: expected an integer.`)
	for (const [name, value] of [
		['width', canvas.width],
		['height', canvas.height],
	] as const) {
		if (!Number.isSafeInteger(value) || value < 2 || value % 2 !== 0) throw new RangeError(`Invalid canvas ${name} ${value}: expected an even integer.`)
	}
	signal.throwIfAborted()
	if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null
	const config = await supportedConfig(options)
	if (!config) return null
	signal.throwIfAborted()

	const samples: Mp4Sample[] = []
	let avcC: Uint8Array | undefined
	let bytes = 0
	let failed = false
	let failure: unknown
	let interrupt: (reason: unknown) => void = () => {}
	// Rejects when the recording is cancelled or the encoder fails, to wake whatever the loop is waiting for.
	const interrupted = new Promise<never>((_, reject) => (interrupt = reject))
	interrupted.catch(() => {})
	const fail = (reason: unknown) => {
		if (failed) return
		failed = true
		failure = reason
		interrupt(reason)
	}
	const cancel = () => fail(signal.reason)
	signal.addEventListener('abort', cancel, { once: true })

	const encoder = new VideoEncoder({
		error: fail,
		output: (chunk, metadata) => {
			if (failed) return
			const index = samples.length
			if (chunk.timestamp !== timestampOf(index, fps)) return fail(new Error('The encoder dropped or reordered a frame: B-frames are not supported.'))
			const description = metadata?.decoderConfig?.description
			if (description && !avcC) avcC = (ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description)).slice()
			const data = new Uint8Array(chunk.byteLength)
			chunk.copyTo(data)
			bytes += data.byteLength
			if (bytes > MP4_MAX_BYTES) return fail(new RangeError(`The video does not fit in an MP4 of ${MP4_MAX_BYTES} bytes.`))
			samples.push({ data, duration: durationOf(index, fps), key: chunk.type === 'key' })
		},
	})
	try {
		encoder.configure(config)
		const keyEvery = Math.max(1, Math.round(fps * KEY_FRAME_SECONDS))
		for (let frame = 0; frame < frames; frame++) {
			if (failed) throw failure
			while (encoder.encodeQueueSize >= CANVAS_VIDEO_MAX_QUEUE) {
				const dequeued = new Promise<void>((resolve) => encoder.addEventListener('dequeue', () => resolve(), { once: true }))
				await Promise.race([dequeued, interrupted])
			}
			paint(frame)
			const videoFrame = new VideoFrame(canvas, { duration: timestampOf(frame + 1, fps) - timestampOf(frame, fps), timestamp: timestampOf(frame, fps) })
			try {
				encoder.encode(videoFrame, { keyFrame: frame % keyEvery === 0 })
			} finally {
				videoFrame.close()
			}
			onProgress(frame + 1)
		}
		await Promise.race([encoder.flush(), interrupted])
		if (failed) throw failure
		if (!avcC || samples.length !== frames) throw new Error('The encoder did not return every frame.')
		return mp4Blob({ avcC, height: canvas.height, samples, timescale: VIDEO_TIMESCALE, width: canvas.width })
	} finally {
		signal.removeEventListener('abort', cancel)
		if (encoder.state !== 'closed') encoder.close()
	}
}
