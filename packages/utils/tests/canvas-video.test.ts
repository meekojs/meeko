import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { setImmediate as nextTask } from 'node:timers/promises'

import { CANVAS_VIDEO_MAX_QUEUE, type CanvasVideoOptions, recordCanvas } from '../src/helpers/canvas-video'

const AVCC = Uint8Array.of(1, 0x42, 0, 0x1f, 0xff, 0xe1, 0, 1, 0x67, 1, 0, 1, 0x68)

interface FakeFrame {
	closed: boolean
	init: { duration: number; timestamp: number }
}

/** What the fake WebCodecs saw, to be read after each recording. */
const seen = { configs: [] as { codec: string; height: number; width: number }[], encoders: [] as FakeEncoder[], frames: [] as FakeFrame[], maxQueue: 0 }

/** Which codecs the fake browser can encode, and an optional failure on the n-th frame. */
const browser = { failOnFrame: -1, supports: (_codec: string) => true }

/** A VideoEncoder that finishes one frame per task, the way a slow encoder would. */
class FakeEncoder extends EventTarget {
	static isConfigSupported(config: { codec: string; height: number; width: number }) {
		seen.configs.push(config)
		return Promise.resolve({ config, supported: browser.supports(config.codec) })
	}

	encodeQueueSize = 0
	state = 'unconfigured'
	private count = 0
	constructor(private readonly callbacks: { error: (error: Error) => void; output: (chunk: unknown, metadata?: unknown) => void }) {
		super()
		seen.encoders.push(this)
	}

	configure() {
		this.state = 'configured'
	}

	encode(frame: FakeFrame, options: { keyFrame: boolean }) {
		const index = this.count++
		this.encodeQueueSize++
		seen.maxQueue = Math.max(seen.maxQueue, this.encodeQueueSize)
		void nextTask().then(() => {
			if (this.state === 'closed') return
			this.encodeQueueSize--
			if (index === browser.failOnFrame) {
				this.state = 'closed'
				return this.callbacks.error(new Error('The encoder broke.'))
			}
			const chunk = { byteLength: 3, copyTo: (target: Uint8Array) => target.fill(index + 1), timestamp: frame.init.timestamp, type: options.keyFrame ? 'key' : 'delta' }
			this.callbacks.output(chunk, index === 0 ? { decoderConfig: { description: AVCC } } : undefined)
			this.dispatchEvent(new Event('dequeue'))
		})
	}

	async flush() {
		while (this.encodeQueueSize > 0 && this.state !== 'closed') await nextTask()
		if (this.state === 'closed') throw new DOMException('Closed', 'AbortError')
	}

	close() {
		this.state = 'closed'
	}
}

class FakeVideoFrame implements FakeFrame {
	closed = false
	constructor(
		readonly source: unknown,
		readonly init: { duration: number; timestamp: number },
	) {
		seen.frames.push(this)
	}

	close() {
		this.closed = true
	}
}

const original = { VideoEncoder: globalThis.VideoEncoder, VideoFrame: globalThis.VideoFrame }

beforeEach(() => {
	Object.assign(seen, { configs: [], encoders: [], frames: [], maxQueue: 0 })
	Object.assign(browser, { failOnFrame: -1, supports: () => true })
	Object.assign(globalThis, { VideoEncoder: FakeEncoder, VideoFrame: FakeVideoFrame })
})

afterEach(() => {
	Object.assign(globalThis, original)
})

function setup(overrides: Partial<CanvasVideoOptions> = {}, size = { height: 360, width: 640 }) {
	const painted: number[] = []
	const progress: number[] = []
	const options: CanvasVideoOptions = {
		bitrate: 2e6,
		canvas: size as HTMLCanvasElement,
		fps: 30,
		frames: 20,
		onProgress: (done) => progress.push(done),
		paint: (frame) => painted.push(frame),
		signal: new AbortController().signal,
		...overrides,
	}
	return { options, painted, progress }
}

describe('recordCanvas', () => {
	test('records every frame, in order, as an MP4', async () => {
		const { options, painted, progress } = setup()
		const video = await recordCanvas(options)
		assert.equal(video?.type, 'video/mp4')
		assert.deepEqual(
			painted,
			Array.from({ length: 20 }, (_, frame) => frame),
		)
		assert.deepEqual(
			progress,
			Array.from({ length: 20 }, (_, frame) => frame + 1),
		)
		assert.deepEqual(seen.frames.map(({ init }) => init.timestamp).slice(0, 4), [0, 33_333, 66_667, 100_000])
	})

	test('closes every VideoFrame and the encoder once it is done', async () => {
		await recordCanvas(setup().options)
		assert.equal(seen.frames.length, 20)
		assert.ok(seen.frames.every((frame) => frame.closed))
		assert.equal(seen.encoders[0]!.state, 'closed')
	})

	test('fills the queue of the encoder up to its limit and never past it', async () => {
		await recordCanvas(setup({ frames: 60 }).options)
		assert.equal(seen.maxQueue, CANVAS_VIDEO_MAX_QUEUE)
	})

	test('gives null, without painting, where there is no WebCodecs', async () => {
		Object.assign(globalThis, { VideoEncoder: undefined })
		const { options, painted } = setup()
		assert.equal(await recordCanvas(options), null)
		assert.deepEqual(painted, [])
	})

	test('gives null, without painting, where the browser cannot encode H.264', async () => {
		browser.supports = () => false
		const { options, painted } = setup()
		assert.equal(await recordCanvas(options), null)
		assert.deepEqual(painted, [])
		assert.equal(seen.encoders.length, 0)
	})

	test('falls back to the next profile when the browser does not encode the first', async () => {
		browser.supports = (codec) => codec.startsWith('avc1.4d')
		await recordCanvas(setup({ frames: 1 }).options)
		assert.deepEqual(
			seen.configs.map(({ codec }) => codec),
			['avc1.42001e', 'avc1.4d001e'],
		)
	})

	for (const [name, size, fps, codec] of [
		['a small video', { height: 360, width: 640 }, 30, 'avc1.42001e'],
		['full HD portrait at 60 fps', { height: 1920, width: 1080 }, 60, 'avc1.42002a'],
		['4K at 60 fps', { height: 2160, width: 3840 }, 60, 'avc1.420034'],
	] as const) {
		test(`asks for the lowest H.264 level that holds ${name}`, async () => {
			await recordCanvas(setup({ fps, frames: 1 }, size).options)
			assert.equal(seen.configs[0]!.codec, codec)
		})
	}

	for (const [name, change, size] of [
		['an odd width', {}, { height: 360, width: 641 }],
		['an odd height', {}, { height: 359, width: 640 }],
		['an empty canvas', {}, { height: 0, width: 0 }],
		['no frames', { frames: 0 }, undefined],
		['a fractional number of frames', { frames: 2.5 }, undefined],
		['a speed of 0 fps', { fps: 0 }, undefined],
		['a negative bitrate', { bitrate: -1 }, undefined],
	] as const) {
		test(`rejects ${name} before creating the encoder`, async () => {
			await assert.rejects(recordCanvas(setup(change, size).options), RangeError)
			assert.equal(seen.encoders.length, 0)
		})
	}

	test('stops, closes everything and rejects with the reason when the signal aborts', async () => {
		const controller = new AbortController()
		const { options, painted } = setup({ paint: (frame) => (painted.push(frame), frame === 4 && controller.abort(new Error('Stop'))), signal: controller.signal, frames: 100 })
		await assert.rejects(recordCanvas(options), /Stop/)
		assert.ok(painted.length < 100)
		assert.ok(seen.frames.every((frame) => frame.closed))
		assert.equal(seen.encoders[0]!.state, 'closed')
	})

	test('does not start when the signal is already aborted', async () => {
		const { options, painted } = setup({ signal: AbortSignal.abort() })
		await assert.rejects(recordCanvas(options), { name: 'AbortError' })
		assert.deepEqual(painted, [])
		assert.equal(seen.encoders.length, 0)
	})

	test('rejects with the error of the encoder and closes it', async () => {
		browser.failOnFrame = 2
		const { options } = setup({ frames: 100 })
		await assert.rejects(recordCanvas(options), /The encoder broke/)
		assert.ok(seen.frames.every((frame) => frame.closed))
		assert.equal(seen.encoders[0]!.state, 'closed')
	})

	test('closes the encoder when paint throws', async () => {
		const { options } = setup({
			paint: (frame) => {
				if (frame === 3) throw new Error('Cannot paint')
			},
		})
		await assert.rejects(recordCanvas(options), /Cannot paint/)
		assert.equal(seen.encoders[0]!.state, 'closed')
	})
})
