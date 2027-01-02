import assert from 'node:assert/strict'
import test from 'node:test'

import type { EffectResult } from '../src/index.ts'

import { bindingEffect, computed, createContext, createRoot, effect, flushEffects, inject, onCleanup, previewDry, provide, runDry, signal, untrack } from '../src/core/reactivity.ts'

void (() => {
	// A cleanup returned from an effect is accepted, with or without an annotation.
	effect(() => () => undefined)
	effect((): EffectResult => undefined)
	effect((): void | (() => void) => () => undefined)
	// Effects that only read keep compiling: other return values are ignored.
	effect(() => 1)
	// @ts-expect-error a returned cleanup must be synchronous
	effect(() => async () => undefined)
})

/** Captures `console.warn` while `work` runs, with `NODE_ENV` set to `mode`. */
async function withWarnings(mode: string | undefined, work: () => unknown): Promise<unknown[][]> {
	const warnings: unknown[][] = []
	const original = console.warn
	const previous = process.env.NODE_ENV
	console.warn = (...args: unknown[]) => {
		warnings.push(args)
	}
	if (mode === undefined) delete process.env.NODE_ENV
	else process.env.NODE_ENV = mode
	try {
		await work()
	} finally {
		console.warn = original
		if (previous === undefined) delete process.env.NODE_ENV
		else process.env.NODE_ENV = previous
	}
	return warnings
}

test('the cleanup an effect returns runs before each new run and when it stops', () => {
	const delay = signal(1)
	const log: string[] = []
	const stop = effect(() => {
		const ms = delay.value
		log.push(`start:${ms}`)
		return () => log.push(`clear:${ms}`)
	})
	assert.deepEqual(log.splice(0), ['start:1'])
	delay.value = 2
	assert.deepEqual(log.splice(0), ['clear:1', 'start:2'])
	delay.value = 3
	assert.deepEqual(log.splice(0), ['clear:2', 'start:3'])
	stop()
	assert.deepEqual(log.splice(0), ['clear:3'])
	delay.value = 4
	stop()
	assert.deepEqual(log, [], 'a stopped effect neither runs nor cleans up again')
})

test('onCleanup inside an effect belongs to that run, not to the root', () => {
	const source = signal(0)
	const log: string[] = []
	const dispose = createRoot((dispose) => {
		effect(() => {
			const value = source.value
			onCleanup(() => log.push(`onCleanup:${value}`))
			return () => log.push(`returned:${value}`)
		})
		return dispose
	})
	source.value = 1
	source.value = 2
	assert.deepEqual(log.splice(0), ['onCleanup:0', 'returned:0', 'onCleanup:1', 'returned:1'], 'registration order, before every run')
	dispose()
	assert.deepEqual(log.splice(0), ['onCleanup:2', 'returned:2'], 'only the last run is still pending at release')
	dispose()
	assert.deepEqual(log, [])
})

test('what a run creates is released before the next run instead of piling up', () => {
	const outer = signal(0)
	const inner = signal(0)
	let innerRuns = 0
	const nested: string[] = []
	const dispose = createRoot((dispose) => {
		effect(() => {
			void outer.value
			effect(() => {
				void inner.value
				innerRuns++
			})
			createRoot(() => onCleanup(() => nested.push('root')))
			const doubled = computed(() => inner.value * 2)
			untrack(() => doubled.value)
		})
		return dispose
	})
	outer.value = 1
	outer.value = 2
	assert.deepEqual(nested, ['root', 'root'])
	innerRuns = 0
	inner.value = 1
	assert.equal(innerRuns, 1, 'only the nested effect of the last run is alive')
	dispose()
	inner.value = 2
	assert.equal(innerRuns, 1)
	assert.deepEqual(nested, ['root', 'root', 'root'])
})

test('context provided by the root stays visible inside a run', () => {
	const key = createContext<string>('effect context')
	const seen: string[] = []
	const source = signal(0)
	const dispose = createRoot((dispose) => {
		provide(key, 'root')
		effect(() => {
			void source.value
			seen.push(inject(key))
		})
		return dispose
	})
	source.value = 1
	assert.deepEqual(seen, ['root', 'root'])
	dispose()
})

test('a returned value that is not a function is ignored', () => {
	const source = signal(1)
	assert.doesNotThrow(() => {
		effect(() => source.value)
		source.value = 2
	})
})

test('a failing cleanup reaches the writer, the effect still runs and keeps tracking', () => {
	const source = signal(0)
	const failure = new Error('cleanup failed')
	const runs: number[] = []
	effect(() => {
		const value = source.value
		runs.push(value)
		if (value === 0)
			return () => {
				throw failure
			}
		return undefined
	})
	assert.throws(
		() => {
			source.value = 1
		},
		(error: unknown) => error === failure,
	)
	source.value = 2
	assert.deepEqual(runs, [0, 1, 2])
})

test('a failing run and its failing cleanup are both kept', () => {
	const source = signal(0)
	const cleanup = new Error('cleanup failed')
	const run = new Error('run failed')
	effect(() => {
		if (source.value === 1) throw run
		return () => {
			throw cleanup
		}
	})
	assert.throws(
		() => {
			source.value = 1
		},
		(error: unknown) => error instanceof AggregateError && error.errors[0] === cleanup && error.errors[1] === run,
	)
})

test('an effect whose first run fails releases what it registered', () => {
	const failure = new Error('setup failed')
	const log: string[] = []
	assert.throws(
		() =>
			effect(() => {
				onCleanup(() => log.push('released'))
				throw failure
			}),
		(error: unknown) => error === failure,
	)
	assert.deepEqual(log, ['released'])
})

test('an asynchronous cleanup returned by an effect is rejected when it runs', () => {
	const source = signal(0)
	effect((() => {
		void source.value
		return () => Promise.resolve()
	}) as () => void)
	assert.throws(() => {
		source.value = 1
	}, /cleanup callbacks must be synchronous/)
})

test('an effect that stops itself during its run releases its cleanups', () => {
	const log: string[] = []
	const source = signal(0)
	let stop = (): void => {}
	stop = effect(() => {
		if (source.value === 1) {
			stop()
			onCleanup(() => log.push('late'))
			return () => log.push('returned')
		}
		return () => log.push('first')
	})
	source.value = 1
	assert.deepEqual(log, ['first', 'late', 'returned'])
	source.value = 2
	assert.deepEqual(log, ['first', 'late', 'returned'])
})

test('an effect in a dry render never runs and never cleans up', () => {
	const log: string[] = []
	runDry(() => {
		const stop = effect(() => {
			log.push('run')
			return () => log.push('cleanup')
		})
		stop()
	})
	assert.deepEqual(log, [])
})

test('the internal binding effect keeps ignoring a returned function', () => {
	const source = signal(0)
	let called = 0
	const stop = bindingEffect(() => {
		void source.value
		return () => {
			called++
		}
	})
	source.value = 1
	stop()
	assert.equal(called, 0)
})

test('onCleanup without a root says what to use, and warns in development', async () => {
	const warnings = await withWarnings('development', () => {
		assert.throws(
			() => onCleanup(() => undefined),
			(error: unknown) => {
				assert.match(String(error), /requires an active component root/)
				assert.match(String(error), /before the first await/)
				assert.match(String(error), /return it from onMounted or from an effect/)
				return true
			},
		)
	})
	assert.equal(warnings.length, 1)
	assert.match(String(warnings[0]?.[0]), /^\[meeko\] onCleanup\(\) requires an active component root/)
	const production = await withWarnings('production', () => assert.throws(() => onCleanup(() => undefined), /active component root/))
	assert.deepEqual(production, [], 'production only throws')
	const unknown = await withWarnings(undefined, () => assert.throws(() => onCleanup(() => undefined), /active component root/))
	assert.deepEqual(unknown, [], 'without NODE_ENV nor a bundler, it is not development')
})

test('onCleanup after an await is not registered anywhere and warns in development', async () => {
	let rejection: unknown
	const log: string[] = []
	const warnings = await withWarnings('development', async () => {
		const dispose = createRoot((dispose) => {
			void (async () => {
				await Promise.resolve()
				onCleanup(() => log.push('late'))
			})().catch((error: unknown) => {
				rejection = error
			})
			return dispose
		})
		await new Promise<void>((done) => setImmediate(done))
		dispose()
	})
	assert.match(String(rejection), /After an await there is no active root/)
	assert.equal(warnings.length, 1)
	assert.deepEqual(log, [])
})

test('a write in a dry render updates the computed values at once and leaves the live effects for later, oldest first', () => {
	const user = signal<{ name: string } | null>({ name: 'Ada' })
	const seen: string[] = []
	createRoot((dispose) => {
		const name = computed(() => user.value?.name ?? 'nobody')
		// A region that hides releases what would fail with the value that hides it.
		effect(() => {
			seen.push(`region ${name.value}`)
			if (user.value) computed(() => user.value!.name)
		})
		runDry(() => {
			user.value = null
			assert.equal(name.value, 'nobody')
			assert.deepEqual(seen, ['region Ada'])
		})
		flushEffects()
		assert.deepEqual(seen, ['region Ada', 'region nobody'])
		dispose()
	})
})

test('a previewed change that is undone gives back the object of a computed, and its effects do not run again', () => {
	createRoot((dispose) => {
		const route = signal('/list/1')
		const filter = computed(() => ({ id: route.value }))
		const panel = computed(() => ({ filter: filter.value }))
		const seen: unknown[] = []
		effect(() => void seen.push(panel.value))
		const before = panel.value
		const created: Array<{ readonly value: unknown }> = []
		runDry(() =>
			previewDry(
				() => (route.value = '/people/1'),
				() => (route.value = '/list/1'),
				() => {
					assert.deepEqual(panel.value, { filter: { id: '/people/1' } })
					created.push(computed(() => ({ path: route.value })))
				},
			),
		)
		flushEffects()
		assert.equal(panel.value, before)
		assert.deepEqual(seen, [before])
		assert.deepEqual(created[0]!.value, { path: '/list/1' }, 'one created in the preview follows what was undone')
		route.value = '/list/2'
		assert.deepEqual(seen[1], { filter: { id: '/list/2' } })
		dispose()
	})
})

/**
 * A `computed` that reads another created after it and fails while that one has no record for the route.
 * Undoing a preview runs it first, when it still fails, and again once the other one is back.
 */
function createLateRecord() {
	const route = signal('/list')
	const records = signal<Record<string, { title: string }>>({ '/list': { title: 'List' } })
	const late = signal<{ readonly value: { title: string } | undefined } | undefined>(undefined)
	const heading = computed(() => (late.value ? { title: late.value.value!.title } : undefined))
	late.value = computed(() => records.value[route.value])
	const seen: unknown[] = []
	effect(() => void seen.push(heading.value))
	const preview = (work: () => void): void => {
		runDry(() =>
			previewDry(
				() => (route.value = '/people'),
				() => (route.value = '/list'),
				work,
			),
		)
		flushEffects()
	}
	return { records, heading, seen, preview }
}

test('a computed that fails with the previewed change and recovers when it is undone keeps its object, and its effects do not run again', () => {
	createRoot((dispose) => {
		const { heading, seen, preview } = createLateRecord()
		const before = heading.value
		preview(() => {})
		assert.equal(heading.value, before)
		assert.deepEqual(seen, [{ title: 'List' }])
		dispose()
	})
})

test('a computed that fails with the previewed change and recovers with another value wakes its effects once', () => {
	createRoot((dispose) => {
		const { records, heading, seen, preview } = createLateRecord()
		preview(() => (records.value = { '/list': { title: 'New list' } }))
		assert.deepEqual(seen, [{ title: 'List' }, { title: 'New list' }])
		assert.equal(seen[1], heading.value)
		records.value = { '/list': { title: 'Last list' } }
		assert.deepEqual(seen[2], { title: 'Last list' }, 'it still follows what it reads')
		dispose()
	})
})

test('after a previewed change every effect has seen the values it reads, and none runs when they end the same', () => {
	// A linear congruential generator with a fixed seed: the same cases in every run.
	let state = 1250
	const random = (limit: number): number => (state = (state * 1_103_515_245 + 12_345) % 2_147_483_648) % limit
	for (let round = 0; round < 2_000; round++) {
		createRoot((dispose) => {
			const route = signal(0)
			const sources = [route, signal(random(3)), signal(random(3))]
			const values: Array<{ readonly value: unknown }> = [...sources]
			for (let index = 0; index < 4; index++) {
				const [left, right, third] = [values[random(values.length)]!, values[random(values.length)]!, values[random(values.length)]!]
				const kind = random(4)
				// Equality hides changes, a condition changes what is read, and a text or an object, new in every run, keeps every value.
				values.push(computed(() => (kind === 3 ? { left: left.value, right: right.value } : kind === 0 ? left.value === right.value : kind === 1 ? (left.value ? right.value : third.value) : `${String(left.value)}${String(right.value)}`)))
			}
			const seen: unknown[] = []
			let runs = 0
			values.forEach((value, index) =>
				effect(() => {
					runs++
					seen[index] = value.value
				}),
			)
			const writes = random(4)
			const before = runs
			runDry(() =>
				previewDry(
					() => (route.value = 1 + random(2)),
					() => (route.value = 0),
					() => {
						for (let index = 0; index < writes; index++) sources[1 + random(2)]!.value = random(3)
					},
				),
			)
			assert.equal(runs, before, `round ${round}: no effect runs in the dry render`)
			flushEffects()
			assert.ok(
				values.every((value, index) => Object.is(seen[index], value.value)),
				`round ${round}`,
			)
			if (writes === 0) assert.equal(runs, before, `round ${round}: nothing changed`)
			dispose()
		})
	}
})
