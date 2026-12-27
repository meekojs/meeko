import type * as Playwright from 'playwright-core'
import type { Browser } from 'playwright-core'

const engines = ['chromium', 'firefox', 'webkit'] as const

/**
 * Opciones de {@link launchBrowser}.
 *
 * @example
 * ```ts
 * const options: LaunchBrowserOptions = { engine: "firefox", headless: false };
 * ```
 */
export interface LaunchBrowserOptions {
	/** Motor del navegador. Por defecto, `MEEKO_BROWSER` y, sin ella, `chromium`. */
	readonly engine?: (typeof engines)[number]
	/** Ejecutable del navegador. Por defecto, en Chromium, `MEEKO_CHROME_PATH` y, sin ella, Chrome instalado. */
	readonly executablePath?: string
	/** `false` muestra la ventana. Por defecto, `true`. */
	readonly headless?: boolean
}

async function loadPlaywright(): Promise<typeof Playwright> {
	try {
		return await import('playwright-core')
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') throw error
		throw new Error('@meekojs/meeko/testing necesita playwright-core, que no está instalado. Añádelo a las dependencias de desarrollo: npm install --save-dev playwright-core', { cause: error })
	}
}

/**
 * Abre un navegador sin ventana: Chromium, o el motor de `MEEKO_BROWSER`. Cierra el resultado con
 * `browser.close()` al terminar.
 *
 * @example
 * ```ts
 * import { launchBrowser } from "@meekojs/meeko/testing";
 * const browser = await launchBrowser();
 * await browser.close();
 * ```
 */
export async function launchBrowser(options: LaunchBrowserOptions = {}): Promise<Browser> {
	const name = options.engine ?? (process.env.MEEKO_BROWSER?.trim() || 'chromium')
	const engine = engines.find((candidate) => candidate === name)
	if (!engine) throw new Error(`MEEKO_BROWSER debe ser ${engines.join(', ')}, no ${JSON.stringify(name)}`)
	const playwright = await loadPlaywright()
	const executablePath = options.executablePath ?? (engine === 'chromium' ? process.env.MEEKO_CHROME_PATH : undefined)
	return playwright[engine].launch({
		headless: options.headless ?? true,
		...(executablePath ? { executablePath } : engine === 'chromium' ? { channel: 'chrome' } : {}),
	})
}
