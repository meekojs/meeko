// An in-memory stand-in for a node-redis client: the commands and Lua scripts that Meeko's
// RedisSessionStore sends, plus connect/duplicate/subscribe/close, so tests can check the wiring of
// the session defaults and rate limits without a server.

type Listener = (message: string, channel: string) => void

/** Deepest nesting lua-cjson decodes in Redis (`decode_max_depth`). */
const cjsonMaxDepth = 1000

/**
 * `cjson.decode` as Redis's Lua runs it: like `JSON.parse`, but it refuses an unpaired surrogate
 * escape (`"\ud800"`, which `JSON.stringify` writes for a lone surrogate) and more than 1000 nested
 * arrays or objects, so the double fails where the real scripts fail.
 */
export function cjsonDecode(raw: string): unknown {
	let depth = 0
	let inString = false
	for (let index = 0; index < raw.length; index++) {
		const char = raw[index]
		if (inString) {
			if (char === '"') inString = false
			else if (char === '\\') {
				if (raw[index + 1] !== 'u') {
					index++
					continue
				}
				const unit = Number.parseInt(raw.slice(index + 2, index + 6), 16)
				index += 5
				if (unit >= 0xdc00 && unit <= 0xdfff) throw new SyntaxError('Expected value but found invalid unicode escape code')
				if (unit >= 0xd800 && unit <= 0xdbff) {
					const low = raw.slice(index + 1, index + 3) === '\\u' ? Number.parseInt(raw.slice(index + 3, index + 7), 16) : Number.NaN
					if (!(low >= 0xdc00 && low <= 0xdfff)) throw new SyntaxError('Expected value but found invalid unicode escape code')
					index += 6
				}
			}
		} else if (char === '"') inString = true
		else if (char === '[' || char === '{') {
			if (++depth > cjsonMaxDepth) throw new SyntaxError(`Found too many nested data structures (${depth})`)
		} else if (char === ']' || char === '}') depth--
	}
	return JSON.parse(raw) as unknown
}

/** State shared by a client and its duplicates, as one Redis server. */
export class FakeRedisServer {
	readonly records = new Map<string, { value: string; expiresAt: number }>()
	/** Redis sets (the subject indexes of 1.15), with their expiry; `Infinity` without one. */
	readonly sets = new Map<string, { members: Set<string>; expiresAt: number }>()
	readonly channels = new Map<string, Set<Listener>>()
	readonly clients: FakeRedis[] = []
	/** Every Lua script name that reached the server, in order. */
	readonly scripts: string[] = []
	down = false
	failConnect = false
	publish(channel: string, message: string): void {
		for (const listener of [...(this.channels.get(channel) ?? [])]) listener(message, channel)
	}
	read(key: string): string | null {
		const row = this.records.get(key)
		if (!row) return null
		if (row.expiresAt <= Date.now()) {
			this.records.delete(key)
			return null
		}
		return row.value
	}
	write(key: string, value: string, px: number): void {
		this.records.set(key, { value, expiresAt: Date.now() + px })
	}
	members(key: string): Set<string> | undefined {
		const set = this.sets.get(key)
		if (set && set.expiresAt <= Date.now()) {
			this.sets.delete(key)
			return undefined
		}
		return set?.members
	}
	/** `PTTL`: -2 without the key, -1 without an expiry. */
	pttl(key: string): number {
		if (this.read(key) !== null) return this.records.get(key)!.expiresAt - Date.now()
		const set = this.members(key) && this.sets.get(key)
		if (!set) return -2
		return set.expiresAt === Infinity ? -1 : set.expiresAt - Date.now()
	}
	pexpire(key: string, px: number): void {
		const row = this.records.get(key)
		if (row) row.expiresAt = Date.now() + px
		const set = this.sets.get(key)
		if (set) set.expiresAt = Date.now() + px
	}
	sadd(key: string, member: string): void {
		const members = this.members(key)
		if (members) members.add(member)
		else this.sets.set(key, { members: new Set([member]), expiresAt: Infinity })
	}
	srem(key: string, member: string): void {
		const members = this.members(key)
		members?.delete(member)
		if (members && !members.size) this.sets.delete(key)
	}
	/** Members that `SRANDMEMBER index 16` may return; the first ones, so the double is deterministic. */
	sample(key: string, count: number): string[] {
		return [...(this.members(key) ?? [])].slice(0, count)
	}
	/** The subject index part of the set and replace scripts (`indexSubjectLua`), with its sample of 16. */
	indexSubject(index: string | undefined, family: string, lifetime: number, prefix: string): void {
		if (!index) return
		this.sadd(index, family)
		if (this.pttl(index) < lifetime) this.pexpire(index, lifetime)
		for (const member of this.sample(index, 16)) {
			if (member !== family && this.read(`${prefix}family:${member}`) === null) this.srem(index, member)
		}
	}
	/**
	 * The member's active raw record when it belongs to `subject`, as `ownedRecordLua` decides. A
	 * record `cjson` cannot decode counts as owned, without `record`: the scripts fail closed.
	 */
	owned(prefix: string, subject: string, family: string): { active: string; raw: string; record?: { lastSeenAt?: number; createdAt?: number } } | undefined {
		const active = this.read(`${prefix}family:${family}`)
		const raw = active === null ? null : this.read(`${prefix}${active}`)
		if (active === null || raw === null) return undefined
		let record: unknown
		try {
			record = cjsonDecode(raw)
		} catch {
			return { active, raw }
		}
		if (!record || typeof record !== 'object') return { active, raw }
		const decoded = record as { id?: string; familyId?: string; subject?: string; lastSeenAt?: number; createdAt?: number }
		return decoded.subject === subject && (decoded.familyId ?? decoded.id) === family ? { active, raw, record: decoded } : undefined
	}
}

/** A node-redis-like client created by {@link fakeRedisModule}. */
export class FakeRedis {
	readonly listeners = new Map<string, Set<(error: unknown) => void>>()
	connected = false
	closed = false
	constructor(
		readonly server: FakeRedisServer,
		readonly options: Record<string, unknown>,
	) {
		server.clients.push(this)
	}
	on(event: string, listener: (error: unknown) => void): this {
		let set = this.listeners.get(event)
		if (!set) {
			set = new Set()
			this.listeners.set(event, set)
		}
		set.add(listener)
		return this
	}
	async connect(): Promise<this> {
		if (this.server.failConnect) {
			const error = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:6379'), { code: 'ECONNREFUSED' })
			for (const listener of this.listeners.get('error') ?? []) listener(error)
			throw error
		}
		this.connected = true
		return this
	}
	duplicate(overrides: Record<string, unknown> = {}): FakeRedis {
		return new FakeRedis(this.server, { ...this.options, ...overrides })
	}
	async close(): Promise<void> {
		this.closed = true
		this.connected = false
	}
	destroy(): void {
		this.closed = true
		this.connected = false
	}
	private ready(): void {
		if (!this.connected || this.server.down) throw new Error('The client is closed')
	}
	async get(key: string): Promise<string | null> {
		this.ready()
		return this.server.read(key)
	}
	async set(key: string, value: string, options: { PX: number }): Promise<string> {
		this.ready()
		this.server.write(key, value, options.PX)
		return 'OK'
	}
	async del(key: string): Promise<number> {
		this.ready()
		return this.server.records.delete(key) ? 1 : 0
	}
	async subscribe(channel: string, listener: Listener): Promise<void> {
		this.ready()
		let set = this.server.channels.get(channel)
		if (!set) {
			set = new Set()
			this.server.channels.set(channel, set)
		}
		set.add(listener)
	}
	async unsubscribe(channel: string, listener: Listener): Promise<void> {
		this.server.channels.get(channel)?.delete(listener)
	}
	async eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> {
		this.ready()
		const server = this.server
		const name = /^-- (meeko:[\w:-]+)/.exec(script)?.[1] ?? 'unknown'
		server.scripts.push(name)
		const [first, second, third] = options.keys
		const args = options.arguments
		if (!first) throw new Error('Missing Redis key')
		if (name === 'meeko:session:set') {
			const prior = server.read(first)
			if (prior) {
				const old = cjsonDecode(prior) as { id: string; familyId?: string }
				if ((old.familyId ?? old.id) !== args[3]) return 0
			}
			const active = server.read(second!)
			if (active && active !== args[1]) return 0
			server.write(first, args[0]!, Number(args[2]))
			server.write(second!, args[1]!, Number(args[2]))
			server.indexSubject(third, args[3]!, Number(args[4]), args[5]!)
			return 1
		}
		if (name === 'meeko:session:replace') {
			const previousRaw = server.read(first)
			if (!previousRaw) return 0
			const previous = cjsonDecode(previousRaw) as { id: string; familyId?: string; expiresAt: number; subject?: string }
			if ((previous.familyId ?? previous.id) !== args[2] || previous.expiresAt <= Number(args[3])) return 0
			if (previous.subject !== undefined && previous.subject !== args[8]) return 0
			const active = server.read(third!)
			if (active && active !== args[1]) return 0
			server.write(second!, args[0]!, Number(args[4]))
			server.write(third!, args[5]!, Number(args[4]))
			server.records.delete(first)
			server.indexSubject(options.keys[3], args[2]!, Number(args[6]), args[7]!)
			return 1
		}
		if (name === 'meeko:session:list-subject') {
			const found: string[] = []
			for (const family of [...(server.members(first) ?? [])]) {
				const owned = server.owned(args[0]!, args[1]!, family)
				if (owned) found.push(owned.raw)
				else server.srem(first, family)
			}
			return found
		}
		if (name === 'meeko:session:revoke-subject') {
			const revoked: string[] = []
			for (const family of [...(server.members(first) ?? [])]) {
				if (family === args[2]) continue
				const owned = server.owned(args[0]!, args[1]!, family)
				if (owned) {
					server.records.delete(`${args[0]}${owned.active}`)
					server.records.delete(`${args[0]}family:${family}`)
					server.publish(args[3]!, family)
					revoked.push(family)
				}
				server.srem(first, family)
			}
			return revoked
		}
		if (name === 'meeko:session:trim-subject') {
			const live: Array<{ family: string; active: string; seen: number }> = []
			for (const family of [...(server.members(first) ?? [])]) {
				const owned = server.owned(args[0]!, args[1]!, family)
				if (owned) live.push({ family, active: owned.active, seen: owned.record ? Number(owned.record.lastSeenAt ?? owned.record.createdAt ?? -1) : -1 })
				else server.srem(first, family)
			}
			let excess = live.length - Number(args[3])
			const revoked: string[] = []
			for (const entry of live.sort((a, b) => a.seen - b.seen)) {
				if (excess <= 0) break
				if (entry.family === args[2]) continue
				server.records.delete(`${args[0]}${entry.active}`)
				server.records.delete(`${args[0]}family:${entry.family}`)
				server.srem(first, entry.family)
				server.publish(args[4]!, entry.family)
				revoked.push(entry.family)
				excess--
			}
			return revoked
		}
		if (name === 'meeko:session:touch') {
			const current = server.read(first)
			if (current === null) return 0
			const active = server.read(second!)
			if (active !== null && active !== args[3]) return 0
			if (current !== args[0]) return 2
			server.write(first, args[1]!, Number(args[2]))
			if (active !== null) server.pexpire(second!, Number(args[2]))
			return 1
		}
		if (name === 'meeko:session:delete') {
			if (!server.read(first)) return 0
			const active = server.read(second!)
			server.records.delete(first)
			if (active === args[0]) server.records.delete(second!)
			return 1
		}
		if (name === 'meeko:session:revoke-family') {
			const active = server.read(first)
			server.records.delete(`${args[0]}${active ?? args[1]}`)
			server.records.delete(first)
			server.publish(args[2]!, args[1]!)
			return 1
		}
		if (name === 'meeko:rate-limit') {
			const now = Date.now()
			const row = server.records.get(first)
			const count = row && row.expiresAt > now ? Number(row.value) + 1 : 1
			const expiresAt = row && row.expiresAt > now ? row.expiresAt : now + Number(args[0])
			server.records.set(first, { value: String(count), expiresAt })
			return [count, expiresAt - now]
		}
		throw new Error(`Unexpected Redis script ${name}`)
	}
}

/** A module shaped like `import("redis")`, recording each client it creates. */
export function fakeRedisModule(server = new FakeRedisServer()): { server: FakeRedisServer; module: { createClient(options: Record<string, unknown>): FakeRedis } } {
	return { server, module: { createClient: (options) => new FakeRedis(server, options) } }
}
