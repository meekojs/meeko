import type { Browser, BrowserContext, BrowserContextOptions, Page, Response } from 'playwright-core'

import type { TestApp } from './start-app'

import { withBrowserSession } from './browser-session'

/** Longest run of `withPage`, by default. */
const RUN_TIMEOUT_MS = 60_000
/** Longest wait for the hydration of a document. */
const HYDRATION_TIMEOUT_MS = 15_000

/**
 * Opciones de {@link withPage}.
 *
 * @example
 * ```ts
 * const options: WithPageOptions = { allowErrors: [/status of 404/], context: { locale: "es-ES" } };
 * ```
 */
export interface WithPageOptions {
	/** Opciones del contexto de Playwright: `viewport`, `locale`, `javaScriptEnabled`… `baseURL` es el de la aplicación. */
	readonly context?: BrowserContextOptions
	/** Errores de página y de `console.error` esperados: un texto contenido en el mensaje o una expresión regular. */
	readonly allowErrors?: readonly (string | RegExp)[]
	/** Tiempo máximo de la prueba, en milisegundos; poco antes falla diciendo qué seguía pendiente. Por defecto, 60 000. */
	readonly timeout?: number
	/** Nombre en los errores y en la carpeta de capturas y trazas. */
	readonly label?: string
}

/**
 * Opciones de `goto`: las de `page.goto` y la espera de la hidratación.
 *
 * @example
 * ```ts
 * const options: GotoOptions = { hydration: false, waitUntil: "commit" };
 * ```
 */
export interface GotoOptions extends NonNullable<Parameters<Page['goto']>[1]> {
	/** `false` no espera la hidratación, como en un documento que se sabe que no la termina. */
	readonly hydration?: boolean
}

/**
 * Lo que recibe la función de {@link withPage}.
 *
 * @example
 * ```ts
 * const run = async ({ goto, page }: TestPage) => {
 *   await goto("/");
 *   return page.title();
 * };
 * ```
 */
export interface TestPage {
	/** La página de Playwright. */
	readonly page: Page
	/** Su contexto, aislado de las demás pruebas: cookies, almacenamiento y permisos. */
	readonly context: BrowserContext
	/**
	 * Carga una ruta de la aplicación y espera a que hidrate. No espera si JavaScript está
	 * desactivado o el documento no carga el cliente de Meeko.
	 */
	goto(path: string, options?: GotoOptions): Promise<Response | null>
}

/**
 * Abre una página en un contexto propio y ejecuta `run`. Falla si una página del contexto lanza un
 * error o escribe `console.error` que `allowErrors` no admita. Si falla y existe
 * `MEEKO_E2E_ARTIFACTS`, guarda en esa carpeta una captura y la traza de Playwright.
 *
 * @example
 * ```ts
 * import { launchBrowser, startApp, withPage } from "@meekojs/meeko/testing";
 * await using app = await startApp();
 * await using browser = await launchBrowser();
 * await withPage(app, browser, async ({ goto, page }) => {
 *   await goto("/");
 *   await page.getByRole("heading", { level: 1 }).waitFor();
 * });
 * ```
 */
export function withPage<T>(app: Pick<TestApp, 'origin'>, browser: Browser, run: (test: TestPage) => Promise<T>, options: WithPageOptions = {}): Promise<T> {
	const label = options.label ?? 'withPage'
	return withBrowserSession(
		label,
		async () => browser,
		async (session) => {
			const contextOptions: BrowserContextOptions = { ...options.context, baseURL: app.origin }
			const page = await session.newPage(contextOptions)
			const context = page.context()
			const problems: string[] = []
			const report = (problem: string): void => {
				if (!options.allowErrors?.some((allowed) => (typeof allowed === 'string' ? problem.includes(allowed) : problem.search(allowed) >= 0))) problems.push(problem)
			}
			context.on('weberror', (event) => report(`pageerror: ${event.error().message}`))
			context.on('console', (message) => {
				if (message.type() === 'error') report(`console.error: ${message.text()} (${message.location().url})`)
			})
			const failure = (cause?: unknown): Error => new Error(`${label}: ${cause instanceof Error ? `${cause.message}\n` : ''}La página tuvo errores:\n  ${problems.join('\n  ')}`, { cause })
			const goto = async (path: string, { hydration, ...gotoOptions }: GotoOptions = {}): Promise<Response | null> => {
				const response = await page.goto(path, gotoOptions)
				if (hydration === false || contextOptions.javaScriptEnabled === false) return response
				// Only a document that loads the client of Meeko marks its hydration.
				if (!(await page.evaluate(() => !!document.querySelector('#meeko-payload') && !!document.querySelector('script[type="module"][src]')))) return response
				try {
					await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0, undefined, { timeout: gotoOptions.timeout ?? HYDRATION_TIMEOUT_MS })
				} catch (error) {
					throw problems.length > 0 ? failure(error) : error
				}
				return response
			}
			const result = await run({ page, context, goto })
			// A round trip to the page: what it reported before this point has arrived.
			if (!page.isClosed()) await page.evaluate(() => 0)
			if (problems.length > 0) throw failure()
			return result
		},
		{ timeout: options.timeout ?? RUN_TIMEOUT_MS },
	)
}
