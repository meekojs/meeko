import { readFile } from 'node:fs/promises'

import { run } from './cli'

const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
process.exitCode = await run(process.argv.slice(2), { version: metadata.version })
