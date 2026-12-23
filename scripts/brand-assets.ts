// Derives every copy of the Meeko logo from assets/brand/meeko-logo.svg. Run `bun run brand:assets` after editing it.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = resolve(root, 'assets/brand/meeko-logo.svg')

/** The copies that are text: compared byte by byte with the committed ones. */
export const textAssets = [
	{ file: 'packages/meeko/examples/vite/public/meeko-logo.svg', render: (svg: string) => svg },
	{ file: 'packages/meeko/src/shared/meeko-logo.ts', render: logoModule },
]

/** Where SVG is not supported: the fallback favicon, and the Apple icon, which is also the social image. */
export const pngAssets = [
	{ file: 'assets/brand/favicon-64.png', size: 64 },
	{ file: 'assets/brand/apple-touch-icon.png', size: 180 },
]

/** The logo as a module of the package: DevTools and the default error page load no file of their own. */
function logoModule(svg: string) {
	const compact = svg.replace(/>\s+</g, '><').trim()
	return `/** Meeko's logo. Generated from \`assets/brand/meeko-logo.svg\` by \`bun run brand:assets\`: do not edit. */\nexport const meekoLogo =\n\t'${compact}'\n`
}

export const readLogo = () => readFile(source, 'utf8')

export const renderPng = (svg: string, size: number) => sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toBuffer()

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const svg = await readLogo()
	for (const { file, render } of textAssets) await writeFile(resolve(root, file), render(svg))
	for (const { file, size } of pngAssets) await writeFile(resolve(root, file), await renderPng(svg, size))
}
