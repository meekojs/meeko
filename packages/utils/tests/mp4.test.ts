import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { MP4_MAX_BYTES, mp4Blob, type Mp4Sample } from '../src/helpers/mp4'

interface Box {
	body: Uint8Array
	children: Box[]
	end: number
	start: number
	type: string
}

/** The boxes that only hold other boxes; the rest are read by the test that needs them. */
const CONTAINERS = new Set(['dinf', 'mdia', 'minf', 'moov', 'stbl', 'trak'])

/** Reads the boxes of `bytes[start..end)`, going into the containers, the way a player walks a file. */
function readBoxes(bytes: Uint8Array, start = 0, end = bytes.length): Box[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const boxes: Box[] = []
	for (let position = start; position < end;) {
		const size = view.getUint32(position)
		assert.ok(size >= 8 && position + size <= end, `box at ${position} has the invalid size ${size}`)
		const type = String.fromCharCode(...bytes.subarray(position + 4, position + 8))
		const body = bytes.subarray(position + 8, position + size)
		boxes.push({ body, children: CONTAINERS.has(type) ? readBoxes(bytes, position + 8, position + size) : [], end: position + size, start: position, type })
		position += size
	}
	return boxes
}

/** The box at `path` (`'moov/trak/mdia'`) inside `boxes`. */
function find(boxes: Box[], path: string): Box {
	let current = boxes
	let box: Box | undefined
	for (const type of path.split('/')) {
		box = current.find((candidate) => candidate.type === type)
		assert.ok(box, `the box ${type} of ${path} is missing`)
		current = box.children
	}
	return box!
}

function words(box: Box, from: number, count: number): number[] {
	const view = new DataView(box.body.buffer, box.body.byteOffset, box.body.byteLength)
	return Array.from({ length: count }, (_, index) => view.getUint32(from + index * 4))
}

const AVCC = Uint8Array.of(1, 0x42, 0, 0x1f, 0xff, 0xe1, 0, 4, 0x67, 1, 2, 3, 1, 0, 2, 0x68, 9)

function sample(size: number, fill: number, key: boolean, duration = 1500): Mp4Sample {
	return { data: new Uint8Array(size).fill(fill), duration, key }
}

/** Three samples at 60 fps in a 90 kHz clock, with a key frame first and last. */
const samples = [sample(5, 1, true), sample(3, 2, false), sample(4, 3, true)]
const track = { avcC: AVCC, height: 1920, samples, timescale: 90_000, width: 1080 }

async function write(options = track): Promise<{ bytes: Uint8Array; boxes: Box[] }> {
	const blob = mp4Blob(options)
	assert.equal(blob.type, 'video/mp4')
	const bytes = new Uint8Array(await blob.arrayBuffer())
	return { bytes, boxes: readBoxes(bytes) }
}

describe('mp4Blob', () => {
	test('puts the index (moov) before the data, so that it plays while it downloads', async () => {
		const { boxes } = await write()
		assert.deepEqual(
			boxes.map((box) => box.type),
			['ftyp', 'moov', 'mdat'],
		)
	})

	test('stores the samples one after another in mdat and points the only chunk at the first', async () => {
		const { boxes } = await write()
		const mdat = find(boxes, 'mdat')
		assert.deepEqual([...mdat.body], [...samples.flatMap((entry) => [...entry.data])])
		const stbl = find(boxes, 'moov/trak/mdia/minf/stbl')
		assert.deepEqual(words(find(stbl.children, 'stco'), 4, 2), [1, mdat.start + 8])
		assert.deepEqual(words(find(stbl.children, 'stsc'), 4, 4), [1, 1, samples.length, 1])
	})

	test('lists the size, the duration and the key frame of every sample', async () => {
		const { boxes } = await write({ ...track, samples: [sample(5, 1, true), sample(3, 2, false, 1500), sample(4, 3, true, 1501)] })
		const stbl = find(boxes, 'moov/trak/mdia/minf/stbl')
		assert.deepEqual(words(find(stbl.children, 'stsz'), 4, 5), [0, 3, 5, 3, 4])
		assert.deepEqual(words(find(stbl.children, 'stts'), 4, 5), [2, 2, 1500, 1, 1501])
		assert.deepEqual(words(find(stbl.children, 'stss'), 4, 3), [2, 1, 3])
	})

	test('writes the index of a long video, with more samples than a function call takes as arguments', async () => {
		const frames = Array.from({ length: 200_000 }, (_, index) => sample(1, 7, index === 0))
		const { boxes } = await write({ ...track, samples: frames })
		const stbl = find(boxes, 'moov/trak/mdia/minf/stbl')
		assert.deepEqual(words(find(stbl.children, 'stsz'), 8, 1), [200_000])
	})

	test('declares the size, the clock and the length of the video', async () => {
		const { boxes } = await write()
		const trak = find(boxes, 'moov/trak')
		// 16.16 fixed point, in the last two words of tkhd.
		assert.deepEqual(words(find(trak.children, 'tkhd'), 76, 2), [1080 << 16, 1920 << 16])
		assert.deepEqual(words(find(trak.children, 'mdia/mdhd'), 12, 2), [90_000, 4500])
		// The movie keeps its own clock, in milliseconds.
		assert.deepEqual(words(find(boxes, 'moov/mvhd'), 12, 2), [1000, 50])
	})

	test('copies the decoder configuration (avcC) into the sample description', async () => {
		const { bytes, boxes } = await write()
		const stsd = find(boxes, 'moov/trak/mdia/minf/stbl/stsd')
		const text = String.fromCharCode(...bytes.subarray(stsd.start, stsd.end))
		assert.ok(text.includes('avc1'))
		const at = bytes.findIndex((_, index) => String.fromCharCode(...bytes.subarray(index, index + 4)) === 'avcC' && index >= stsd.start)
		assert.deepEqual([...bytes.subarray(at + 4, at + 4 + AVCC.length)], [...AVCC])
	})

	for (const [name, change, error] of [
		['no samples', { samples: [] }, /sample/i],
		['a video that does not start with a key frame', { samples: [sample(2, 1, false)] }, /key/i],
		['a width the format cannot hold', { width: 70_000 }, /width/i],
		['a clock that is not a whole number', { timescale: 0.5 }, /timescale/i],
	] as const) {
		test(`rejects ${name}`, () => {
			assert.throws(() => mp4Blob({ ...track, ...change }), error)
		})
	}

	test('rejects a file that would not fit its 32-bit offsets', () => {
		const huge = { data: { byteLength: MP4_MAX_BYTES } as Uint8Array<ArrayBuffer>, duration: 1, key: true }
		assert.throws(() => mp4Blob({ ...track, samples: [huge] }), RangeError)
	})
})
