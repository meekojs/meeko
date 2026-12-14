import { cp, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// The four apps serve the same brand files, copied to the public/brand/ of the app that runs this script.
const files = ['meeko-logo.svg', 'favicon-64.png', 'apple-touch-icon.png']
const source = fileURLToPath(new URL('../../../assets/brand/', import.meta.url))
const output = resolve('public/brand')
await rm(output, { recursive: true, force: true })
await mkdir(output, { recursive: true })
await Promise.all(files.map((file) => cp(resolve(source, file), resolve(output, file))))
