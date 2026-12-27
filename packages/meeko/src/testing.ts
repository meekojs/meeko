/**
 * `@meekojs/meeko/testing`: los flujos de un proyecto Meeko, probados en un navegador con `node:test`
 * y `playwright-core`, que se instala aparte.
 */
export { launchBrowser, type LaunchBrowserOptions } from './testing/launch-browser'
export { startApp, type StartAppOptions, type TestApp } from './testing/start-app'
export { type GotoOptions, type TestPage, withPage, type WithPageOptions } from './testing/with-page'
