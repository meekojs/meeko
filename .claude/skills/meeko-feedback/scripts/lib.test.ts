import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLAIM_TTL_MS, CliError, EXIT, buildBody, claimMarker, commentHash, findSecret, fingerprint, fixShas, firstTrue, hasFingerprint, isContainedStatus, isPrInTag, normalizeTitle, parseArgv, pickCanonical, redactPaths, resolveClaim, sanitize, significantWords, sortReleaseTags, unclaimMarker, createPacer, validateReportFlags, componentFromBody, issueLabel, parseIssueRef, repoOfUrl, targetForComponent, targetForIssue, targetForPackage } from './lib.ts'
import type { IssueComment, IssueItem } from './lib.ts'

const exitOf = (fn: () => unknown) => {
	try {
		fn()
	} catch (e) {
		if (e instanceof CliError) return e.exitCode
		throw e
	}
	return null
}

test('normalizeTitle strips case, diacritics, quotes and punctuation', () => {
	assert.equal(normalizeTitle('  El `Modal`: ¡no cierra con ESC! (Árbol) '), 'el modal no cierra con esc arbol')
})

test('fingerprint is deterministic, 12 hex, and depends on normalized title and component', () => {
	const a = fingerprint('El modal NO cierra', 'ui')
	assert.match(a, /^[0-9a-f]{12}$/)
	assert.equal(fingerprint('el "modal" no cierra!', 'ui'), a)
	assert.notEqual(fingerprint('El modal NO cierra', 'forms'), a)
})

test('significantWords drops stopwords and keeps the longest words in title order', () => {
	assert.deepEqual(significantWords('El modal no cierra con la tecla escape en Safari', 3), ['cierra', 'escape', 'safari'])
})

test('findSecret detects each secret family without needing the value', () => {
	const cases = {
		github: `x ghp_${'a'.repeat(36)}`,
		finegrained: `github_pat_${'A1_'.repeat(10)}`,
		sk: `key sk-${'a1'.repeat(12)}`,
		aws: 'AKIA0123456789ABCDEF',
		slack: 'xoxb-1234567890-abcdef',
		pem: '-----BEGIN RSA PRIVATE KEY-----',
		jwt: 'eyJhbGciOiJI.eyJzdWIiOiIx.abc123_-',
		assign: 'password=hunter22',
		url: 'https://user:pw@example.com/x',
	}
	for (const [name, text] of Object.entries(cases)) assert.ok(findSecret(text), name)
	for (const ok of ['token=<token>', 'sin secretos aquí', 'https://example.com/a@b']) assert.equal(findSecret(ok), null, ok)
})

test('redactPaths replaces personal home directories on all platforms', () => {
	const cases: [input: string, expected: string][] = [
		['/home/diego/x/y.ts', '~/x/y.ts'],
		['/Users/diego/p', '~/p'],
		['C:\\Users\\Diego\\app\\a.ts', '~\\app\\a.ts'],
		['/mnt/c/Users/Diego/p', '~/p'],
		['en /home/ana y /home/bob/z', 'en ~ y ~/z'],
	]
	for (const [input, expected] of cases) assert.equal(redactPaths(input), expected)
})

test('sanitize blocks secrets with exit 4 and never echoes the value', () => {
	const secret = `ghp_${'b'.repeat(36)}`
	assert.equal(
		exitOf(() => sanitize(`log ${secret}`, 'el cuerpo')),
		EXIT.BLOCKED,
	)
	assert.throws(
		() => sanitize(secret, 'el cuerpo'),
		(e) => e instanceof Error && !e.message.includes(secret),
	)
})

test('validateReportFlags rejects security (4) and invalid values (2)', () => {
	const ok = { type: 'regression', title: 'Algo', component: 'ui', priority: 'high' }
	assert.equal(validateReportFlags(ok).type, 'regression')
	assert.equal(
		exitOf(() => validateReportFlags({ ...ok, type: 'security' })),
		EXIT.BLOCKED,
	)
	for (const bad of [{ type: 'x' }, { component: 'nope' }, { priority: 'urgent' }, { title: ' ' }]) {
		assert.equal(
			exitOf(() => validateReportFlags({ ...ok, ...bad })),
			EXIT.USAGE,
		)
	}
})

test('parseArgv validates command arity, unknown flags and enums', () => {
	assert.deepEqual(parseArgv(['claim', '12', '--agent', 'a']).positionals, ['12'])
	assert.equal(parseArgv(['search', 'a', 'b', '--state', 'open']).flags.state, 'open')
	for (const argv of [['nope'], ['claim'], ['status', '1', '--zzz'], ['search', 'x', '--state', 'bad'], ['board', '--limit', '0']]) {
		assert.equal(
			exitOf(() => parseArgv(argv)),
			EXIT.USAGE,
			argv.join(' '),
		)
	}
})

test('buildBody appends metadata and a detectable fingerprint marker; source only when given', () => {
	const meta = { version: '1.2.3', component: 'ui', priority: 'low' }
	const body = buildBody('Texto', meta, 'abcdef012345')
	assert.ok(hasFingerprint(body, 'abcdef012345'))
	assert.ok(body.includes('**Versión de Meeko:** 1.2.3'))
	assert.ok(!body.includes('Origen'))
	assert.ok(buildBody('Texto', { ...meta, source: 'proyecto-x' }, 'abcdef012345').includes('**Origen:** proyecto-x'))
})

test('commentHash uses the key when given, else the normalized body', () => {
	assert.equal(commentHash('Hola   Mundo'), commentHash('hola mundo'))
	assert.equal(commentHash('uno', 'k'), commentHash('otro', 'k'))
	assert.notEqual(commentHash('uno'), commentHash('otro'))
})

const issue = (number: number, state: string, fp: string, extra: Partial<IssueItem> = {}) => ({ number, state, body: fp ? `x\n<!-- meeko-feedback:fp=${fp} v=1 -->` : 'x', ...extra })

test('pickCanonical picks the lowest open issue and flags the other open ones as duplicates', () => {
	const fp = 'aaaaaaaaaaaa'
	const issues = [issue(9, 'open', fp), issue(5, 'open', fp), issue(3, 'closed', fp), issue(7, 'open', 'bbbbbbbbbbbb'), issue(4, 'open', fp, { pull_request: {} })]
	const { canonical, duplicates } = pickCanonical(issues, fp)
	assert.equal(canonical?.number, 5)
	assert.deepEqual(
		duplicates.map((d) => d.number),
		[9],
	)
	assert.equal(pickCanonical([issue(3, 'closed', fp)], fp).canonical?.number, 3)
	assert.equal(pickCanonical([], fp).canonical, null)
})

const NOW = Date.parse('2026-01-02T12:00:00Z')
const claimComment = (id: number, agent: string, at: string): IssueComment => ({ id, created_at: at, body: claimMarker(agent, 'feat/x', at), user: { login: `u-${agent}` } })

test('resolveClaim: oldest live claim wins, expired and released claims are ignored', () => {
	const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString()
	const cases: [name: string, comments: IssueComment[], agent: string | undefined][] = [
		['oldest wins', [claimComment(2, 'b', hoursAgo(1)), claimComment(1, 'a', hoursAgo(2))], 'a'],
		['expired ignored', [claimComment(1, 'a', hoursAgo(25)), claimComment(2, 'b', hoursAgo(1))], 'b'],
		['released ignored', [claimComment(1, 'a', hoursAgo(5)), { id: 3, created_at: hoursAgo(4), body: unclaimMarker('a', hoursAgo(4)) }, claimComment(2, 'b', hoursAgo(1))], 'b'],
		['no claims', [{ id: 1, created_at: hoursAgo(1), body: 'hola' }], undefined],
	]
	for (const [name, comments, agent] of cases) assert.equal(resolveClaim(comments, NOW).winner?.agent, agent, name)
	assert.equal(CLAIM_TTL_MS, 24 * 3600_000)
})

test('release tags: only vX.Y.Z, sorted numerically; firstTrue finds the first containing tag', async () => {
	const tags = sortReleaseTags(['v1.10.0', 'v1.2.0', 'v1.2.0-rc.1', 'latest', 'v0.9.9'])
	assert.deepEqual(tags, ['v0.9.9', 'v1.2.0', 'v1.10.0'])
	assert.equal(await firstTrue(tags, (t) => t >= 'v1.2.0'), 'v1.2.0')
	assert.equal(await firstTrue(tags, () => false), null)
	assert.equal(isContainedStatus('behind') && isContainedStatus('identical') && !isContainedStatus('ahead') && !isContainedStatus('diverged'), true)
})

test('fixShas gives the commits of a PR that name the issue, by its short or its full reference', () => {
	const commit = (oid: string, messageHeadline: string, messageBody = '') => ({ oid, messageHeadline, messageBody })
	const commits = [
		commit('short', 'fix: algo', 'Refs #1052'),
		commit('full', 'fix: algo (meekojs/meeko#1052)'),
		commit('longer', 'fix: otra', 'Refs #10521'),
		commit('foreign', 'fix: otra', 'Refs meekojs/ui#1052'),
		commit('merge', "Merge remote-tracking branch 'origin/main'"),
	]
	assert.deepEqual(fixShas(commits, { repo: 'meekojs/meeko', number: 1052 }, 'meekojs/meeko'), ['short', 'full'])
	assert.deepEqual(fixShas(commits, { repo: 'meekojs/meeko', number: 1052 }, 'meekojs/ui'), ['full'], 'in another repository, `#1052` is an issue of that repository')
	assert.deepEqual(fixShas(commits, { repo: 'meekojs/ui', number: 1052 }, 'meekojs/ui'), ['short', 'foreign'])
})

test('isPrInTag: a tag has a PR if it contains its merge or, set before the merge, every commit of the fix', async () => {
	const cases: [name: string, sha: string | null, fixes: string[], inTag: string[], expected: boolean][] = [
		['the merge is in the tag', 'merge', ['a'], ['merge', 'a'], true],
		['a squash merge is in the tag, not its commits', 'merge', ['a'], ['merge'], true],
		['the tag is on the version commit, before the merge', 'merge', ['a', 'b'], ['a', 'b'], true],
		['a commit of the fix came after the tag', 'merge', ['a', 'b'], ['a'], false],
		['no commit names the issue', 'merge', [], ['a'], false],
		['not merged yet', null, ['a'], ['a'], false],
	]
	for (const [name, sha, fixes, inTag, expected] of cases) assert.equal(await isPrInTag({ sha, fixes }, (s) => inTag.includes(s)), expected, name)
})

test('createPacer spaces the calls it lets through by the gap, and does not wait when the gap has passed', async () => {
	let clock = 0
	const waits: number[] = []
	const pace = createPacer(1000, {
		now: () => clock,
		sleep: async (ms) => {
			waits.push(ms)
			clock += ms
		},
	})
	await pace()
	clock += 300
	await pace()
	clock += 5000
	await pace()
	assert.deepEqual(waits, [700])
})

test('targetForComponent: los paquetes con repositorio propio y, si no, el núcleo', () => {
	assert.deepEqual(targetForComponent('ui'), { repo: 'meekojs/ui', package: '@meekojs/ui' })
	assert.deepEqual(targetForComponent('editor'), { repo: 'meekojs/editor', package: '@meekojs/editor' })
	assert.deepEqual(targetForComponent('eslint-plugin'), { repo: 'meekojs/eslint-plugin', package: '@meekojs/eslint-plugin' })
	assert.deepEqual(targetForComponent('vscode'), { repo: 'meekojs/vscode', package: null }, 'no sale en npm')
	for (const c of ['server', 'cli', 'other', 'desconocido', '', null, undefined]) assert.equal(targetForComponent(c).package, '@meekojs/meeko')
})

test('targetForIssue: decide el repositorio y, en una del núcleo, el componente', () => {
	assert.equal(targetForIssue('meekojs/ui', 'forms').repo, 'meekojs/ui')
	assert.equal(targetForIssue('meekojs/meeko', 'ui').repo, 'meekojs/ui')
	assert.equal(targetForIssue('meekojs/meeko', 'server').repo, 'meekojs/meeko')
})

test('parseIssueRef: admite el número, el nombre corto, el completo y la URL, y rechaza lo demás', () => {
	const cases: [raw: string, repo: string, number: number][] = [
		['12', 'meekojs/meeko', 12],
		['#12', 'meekojs/meeko', 12],
		['meeko#12', 'meekojs/meeko', 12],
		['ui#12', 'meekojs/ui', 12],
		['meekojs/eslint-plugin#3', 'meekojs/eslint-plugin', 3],
		['https://github.com/meekojs/ui/issues/12#issuecomment-1', 'meekojs/ui', 12],
	]
	for (const [raw, repo, number] of cases) assert.deepEqual(parseIssueRef(raw), { repo, number }, raw)
	for (const bad of ['', '0', 'ui', 'ui12', 'otro#1', 'otra/ui#1', 'https://github.com/meekojs/ui/pull/12']) assert.equal(exitOf(() => parseIssueRef(bad)), EXIT.USAGE, bad)
})

test('issueLabel: el núcleo va sin nombre y se vuelve a leer igual', () => {
	const refs = [{ repo: 'meekojs/meeko', number: 7 }, { repo: 'meekojs/ui', number: 7 }]
	assert.deepEqual(refs.map(issueLabel), ['#7', 'ui#7'])
	assert.deepEqual(refs.map(issueLabel).map(parseIssueRef), refs)
	assert.equal(repoOfUrl('https://github.com/meekojs/ui/pull/7'), 'meekojs/ui')
})

test('targetForPackage: reconoce el núcleo y los paquetes propios, y rechaza el resto', () => {
	assert.equal(targetForPackage('@meekojs/meeko')?.repo, 'meekojs/meeko')
	assert.equal(targetForPackage('@meekojs/icon')?.repo, 'meekojs/icon')
	assert.equal(targetForPackage('@meekojs/otro'), null)
})

test('componentFromBody: lee el componente que escribe report', () => {
	const body = buildBody('texto', { version: '2.7.0', component: 'ui', priority: 'medium' }, 'abc')
	assert.equal(componentFromBody(body), 'ui')
	assert.equal(componentFromBody('sin componente'), null)
	assert.equal(componentFromBody(undefined), null)
})
