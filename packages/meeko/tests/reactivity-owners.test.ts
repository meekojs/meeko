import assert from 'node:assert/strict'
import test from 'node:test'

import { batch, computed, createContext, createRoot, effect, findContext, inject, interceptedSignal, isSignal, isWritableSignal, onCleanup, provide, restoreSignal, signal } from '../src/core/reactivity.ts'

test('a signal stays a plain object with its own value accessor', () => {
	const count = signal(1)
	assert.equal(Object.getPrototypeOf(count), Object.prototype)
	assert.deepEqual(Object.keys(count), ['subscribers', 'value'])
	assert.equal(JSON.stringify(count), '{"value":1}')
	const descriptor = Object.getOwnPropertyDescriptor(count, 'value')!
	assert.equal(descriptor.enumerable, true)
	assert.equal(descriptor.configurable, true)
	// The accessor read through `call`, as `computed` and the theme do, follows its receiver.
	assert.equal(descriptor.get!.call(count), 1)
	descriptor.set!.call(count, 2)
	assert.equal(count.value, 2)
	const other = signal('a')
	assert.equal(descriptor.get!.call(other), 'a')
	assert.equal(isWritableSignal(count), true)
	assert.equal(isSignal(count), true)
	assert.equal(isWritableSignal({ value: 1 }), false)
	// A copy holds its value, not the signal.
	assert.equal(isSignal({ ...count }), false)
	assert.deepEqual({ ...count }, { subscribers: undefined, value: 2, ...Object.fromEntries(Object.getOwnPropertySymbols(count).map((key) => [key, 2])) })
	// A proxy that wraps a signal reads and writes it, and its readers still follow it.
	const proxy = new Proxy(count, {})
	const seen: number[] = []
	const stop = effect(() => {
		seen.push(proxy.value)
	})
	proxy.value = 3
	count.value = 4
	assert.deepEqual(seen, [2, 3, 4])
	stop()
	assert.equal(isWritableSignal(computed(() => 1)), false)
	assert.equal(isSignal(computed(() => 1)), true)
	assert.throws(() => {
		;(computed(() => 1) as { value: number }).value = 2
	}, TypeError)
})

test('an intercepted signal sends its writes and changes only through commit', () => {
	const writes: number[] = []
	const runs: number[] = []
	const model = interceptedSignal(1, (next) => writes.push(next))
	const stop = effect(() => {
		runs.push(model.signal.value)
	})
	model.signal.value = 1
	model.signal.value = 2
	assert.deepEqual(writes, [2])
	assert.equal(model.signal.value, 1)
	model.commit(3)
	model.commit(3)
	assert.equal(model.signal.value, 3)
	model.refresh()
	assert.deepEqual(runs, [1, 3, 3])
	restoreSignal(model.signal, 4)
	assert.equal(model.signal.value, 4)
	assert.equal(isWritableSignal(model.signal), true)
	stop()
})

test('an effect subscribes once per signal and drops the signals it stops reading', () => {
	const flag = signal(true)
	const first = signal(1)
	const second = signal(10)
	const third = signal(100)
	const seen: number[] = []
	const stop = effect(() => {
		seen.push(flag.value ? first.value + first.value + second.value + third.value : third.value)
	})
	first.value = 2
	second.value = 20
	third.value = 200
	assert.deepEqual(seen, [112, 114, 124, 224])
	flag.value = false
	assert.deepEqual(seen.at(-1), 200)
	const runs = seen.length
	first.value = 3
	second.value = 30
	assert.equal(seen.length, runs)
	third.value = 300
	assert.equal(seen.at(-1), 300)
	stop()
	third.value = 400
	assert.equal(seen.at(-1), 300)
})

test('a root releases its cleanups, child roots and effects in order, once', () => {
	const log: string[] = []
	const count = signal(0)
	const dispose = createRoot((dispose) => {
		onCleanup(() => log.push('cleanup'))
		effect(() => {
			log.push(`a ${count.value}`)
			return () => log.push('a stop')
		})
		const stopB = effect(() => {
			log.push(`b ${count.value}`)
			return () => log.push('b stop')
		})
		createRoot(() => {
			effect(() => {
				log.push(`child ${count.value}`)
				return () => log.push('child stop')
			})
		})
		effect(() => {
			log.push(`c ${count.value}`)
			return () => log.push('c stop')
		})
		// An effect stopped on its own leaves the root.
		stopB()
		return dispose
	})
	count.value = 1
	log.length = 0
	dispose()
	assert.deepEqual(log, ['cleanup', 'child stop', 'a stop', 'c stop'])
	count.value = 2
	dispose()
	assert.deepEqual(log, ['cleanup', 'child stop', 'a stop', 'c stop'])
})

test('an effect created while its root is released is forgotten, as before', () => {
	const log: string[] = []
	const count = signal(0)
	let late: (() => void) | undefined
	const dispose = createRoot((dispose) => {
		effect(() => {
			void count.value
			return () => {
				// Created during the release: the root no longer holds it.
				late ??= effect(() => log.push(`late ${count.value}`))
			}
		})
		return dispose
	})
	dispose()
	count.value = 1
	assert.deepEqual(log, ['late 0', 'late 1'])
	late!()
})

test('context lives in the root that provides it and its descendants', () => {
	const key = createContext<string>('test')
	createRoot((dispose) => {
		assert.equal(findContext(key), undefined)
		provide(key, 'outer')
		createRoot(() => {
			assert.equal(inject(key), 'outer')
			provide(key, 'inner')
			assert.equal(inject(key), 'inner')
		})
		assert.equal(inject(key), 'outer')
		dispose()
		assert.equal(findContext(key), undefined)
	})
	assert.throws(() => inject(key), /Missing Meeko context: test/)
})

test('a batch runs each observer once after its writes', () => {
	const a = signal(1)
	const b = signal(2)
	const runs: number[] = []
	const stop = effect(() => {
		runs.push(a.value + b.value)
	})
	batch(() => {
		a.value = 10
		b.value = 20
	})
	assert.deepEqual(runs, [3, 30])
	stop()
})
