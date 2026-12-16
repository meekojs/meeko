/** Un fotograma codificado de {@link mp4Blob}. */
export interface Mp4Sample {
	/** Los bytes del fotograma en formato `avc`: unidades NAL con su longitud delante, como las da `VideoEncoder`. */
	data: Uint8Array<ArrayBuffer>
	/** Duración, en ticks del `timescale` de la pista. */
	duration: number
	/** Si es un fotograma clave, desde el que se puede empezar a reproducir. */
	key: boolean
}

/** La pista H.264 que escribe {@link mp4Blob}. */
export interface Mp4Track {
	/** El `AVCDecoderConfigurationRecord`: `decoderConfig.description` del primer fragmento que da `VideoEncoder`. */
	avcC: Uint8Array
	/** Alto en píxeles, hasta 65535. */
	height: number
	/** Los fotogramas en orden de reproducción: sin fotogramas B, el orden de decodificación es el mismo. */
	samples: readonly Mp4Sample[]
	/** Ticks por segundo del reloj de la pista; un entero positivo. */
	timescale: number
	/** Ancho en píxeles, hasta 65535. */
	width: number
}

/**
 * Tamaño máximo de un archivo de {@link mp4Blob}: 4 GiB menos un byte. Los desplazamientos del índice y el
 * tamaño de `mdat` son de 32 bits; pasar a 64 (`co64`) no merece la pena para algo que se guarda en memoria.
 */
export const MP4_MAX_BYTES = 2 ** 32 - 1

/** El reloj del archivo entero (`mvhd`): milisegundos. */
const MOVIE_TIMESCALE = 1000

const MAX_DIMENSION = 0xffff

/** La matriz identidad de `mvhd` y `tkhd`, en punto fijo. */
const UNITY_MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]

const text = new TextEncoder()

/** Concatena `parts` en un solo `Uint8Array`. */
function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
	let position = 0
	for (const part of parts) {
		result.set(part, position)
		position += part.length
	}
	return result
}

/** Enteros de 32 bits, big endian. Recibe un array, no argumentos: un vídeo largo tiene más fotogramas de los que admite una llamada. */
function u32(values: readonly number[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(values.length * 4)
	const view = new DataView(bytes.buffer)
	values.forEach((value, index) => view.setUint32(index * 4, value))
	return bytes
}

/** Enteros de 16 bits, big endian. */
function u16(values: readonly number[]): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(values.length * 2)
	const view = new DataView(bytes.buffer)
	values.forEach((value, index) => view.setUint16(index * 2, value))
	return bytes
}

/** Una caja: su tamaño, su tipo de cuatro letras y su contenido. */
function box(type: string, ...payload: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const body = join(payload)
	return join([u32([body.length + 8]), text.encode(type), body])
}

/** Una caja con versión 0 y `flags`. */
function fullBox(type: string, flags: number, ...payload: Uint8Array[]): Uint8Array<ArrayBuffer> {
	return box(type, u32([flags]), ...payload)
}

/** `sample_count` y los pares `(cuántos, duración)` de `stts`: una entrada por racha de duraciones iguales. */
function durationRuns(samples: readonly Mp4Sample[]): number[] {
	const runs: number[] = []
	for (const { duration } of samples) {
		if (runs.at(-1) === duration) runs[runs.length - 2]!++
		else runs.push(1, duration)
	}
	return runs
}

/** `moov` con el `mdat` empezando en `dataOffset`. */
function movieBox(track: Mp4Track, dataOffset: number): Uint8Array<ArrayBuffer> {
	const { avcC, height, samples, timescale, width } = track
	const ticks = samples.reduce((total, { duration }) => total + duration, 0)
	const movieDuration = Math.round((ticks * MOVIE_TIMESCALE) / timescale)
	const runs = durationRuns(samples)
	const keys = samples.flatMap(({ key }, index) => (key ? [index + 1] : []))

	const sampleEntry = box(
		'avc1',
		new Uint8Array(6),
		u16([1]), // data_reference_index
		new Uint8Array(16),
		u16([width, height]),
		u32([0x480000, 0x480000]), // 72 dpi
		u32([0]),
		u16([1]), // frame_count
		new Uint8Array(32), // compressorname
		u16([0x18, 0xffff]), // depth, pre_defined
		box('avcC', avcC),
	)
	const sampleTable = box(
		'stbl',
		fullBox('stsd', 0, u32([1]), sampleEntry),
		fullBox('stts', 0, u32([runs.length / 2, ...runs])),
		fullBox('stss', 0, u32([keys.length, ...keys])),
		fullBox('stsc', 0, u32([1, 1, samples.length, 1])), // every sample in one chunk
		fullBox('stsz', 0, u32([0, samples.length, ...samples.map(({ data }) => data.byteLength)])),
		fullBox('stco', 0, u32([1, dataOffset])),
	)
	const dataInformation = box('dinf', fullBox('dref', 0, u32([1]), fullBox('url ', 1)))
	const mediaInformation = box('minf', fullBox('vmhd', 1, new Uint8Array(8)), dataInformation, sampleTable)
	const media = box(
		'mdia',
		fullBox('mdhd', 0, u32([0, 0, timescale, ticks]), u16([0x55c4, 0])), // language: und
		fullBox('hdlr', 0, u32([0]), text.encode('vide'), new Uint8Array(12), text.encode('VideoHandler\0')),
		mediaInformation,
	)
	const trackHeader = fullBox(
		'tkhd',
		3, // enabled and in the movie
		u32([0, 0, 1, 0, movieDuration]),
		new Uint8Array(8),
		u16([0, 0, 0, 0]),
		u32([...UNITY_MATRIX, width * 0x10000, height * 0x10000]),
	)
	return box('moov', fullBox('mvhd', 0, u32([0, 0, MOVIE_TIMESCALE, movieDuration, 0x10000]), u16([0x100, 0]), new Uint8Array(8), u32(UNITY_MATRIX), new Uint8Array(24), u32([2])), box('trak', trackHeader, media))
}

/**
 * Escribe un MP4 con una sola pista H.264 a partir de fotogramas ya codificados, sin dependencias. El
 * índice (`moov`) va delante de los datos (`mdat`), así que el archivo se reproduce mientras se descarga.
 * Todos los fotogramas van en un único bloque (`chunk`), y no hay audio, fotogramas B ni fragmentos.
 *
 * Los tamaños y los desplazamientos son de 32 bits: el archivo no puede pasar de {@link MP4_MAX_BYTES}.
 *
 * @throws {RangeError} Si no hay fotogramas, el primero no es clave, el ancho, el alto o el reloj no son
 * enteros válidos, o el archivo no cabe en {@link MP4_MAX_BYTES}.
 *
 * @example
 * ```ts
 * const blob = mp4Blob({ avcC, height: 1080, samples, timescale: 90_000, width: 1920 })
 * // new Blob([...], { type: 'video/mp4' })
 * ```
 */
export function mp4Blob(track: Mp4Track): Blob {
	for (const [name, value, max] of [
		['width', track.width, MAX_DIMENSION],
		['height', track.height, MAX_DIMENSION],
		['timescale', track.timescale, 2 ** 32 - 1],
	] as const) {
		if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new RangeError(`Invalid ${name} ${value}: expected an integer from 1 to ${max}.`)
	}
	if (track.samples.length === 0) throw new RangeError('An MP4 needs at least one sample.')
	if (!track.samples[0]!.key) throw new RangeError('The first sample must be a key frame.')

	const dataSize = track.samples.reduce((total, { data }) => total + data.byteLength, 0)
	const fileType = box('ftyp', text.encode('isom'), u32([512]), text.encode('isomiso2avc1mp41'))
	// The size of moov does not depend on where mdat starts, so one pass measures it and the next one writes the offset.
	const dataOffset = fileType.length + movieBox(track, 0).length + 8
	if (dataOffset + dataSize > MP4_MAX_BYTES) throw new RangeError(`The video does not fit in an MP4 of ${MP4_MAX_BYTES} bytes.`)
	const movie = movieBox(track, dataOffset)
	return new Blob([fileType, movie, u32([dataSize + 8]), text.encode('mdat'), ...track.samples.map(({ data }) => data)], { type: 'video/mp4' })
}
