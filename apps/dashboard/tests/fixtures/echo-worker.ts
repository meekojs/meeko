// A preview worker without the render, for the tests of server/dashboard/preview.ts: it answers each
// message at once, or as the Markdown asks (`slow`, `crash`, `fail`), with the guard of the real one.
import { exitWithParent } from '../../scripts/parent-guard.ts'

exitWithParent({ keepAlive: true })
console.log(`pid:${process.pid}`)
if (!process.send) throw new Error('echo-worker needs an IPC channel')
const send = process.send.bind(process)
process.on('message', async ({ id, file, kind, markdown }: { id: number; file: string; kind: string; markdown: string }) => {
	if (markdown === 'crash') process.exit(1)
	if (markdown === 'slow') await new Promise((resolve) => setTimeout(resolve, 1500))
	const rss = Number(process.env.FAKE_RSS ?? 1)
	if (markdown === 'fail') return send({ id, ok: false, error: `${file} is not a guide of the site`, rss })
	send({ id, ok: true, rss, result: { title: markdown, description: kind, html: `<p>${markdown}</p>`, toc: [], complete: true, issues: [], durationMs: 1 } })
})
send({ ready: true })
