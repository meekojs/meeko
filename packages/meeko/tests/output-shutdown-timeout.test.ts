import { shutdownSuite } from './helpers/shutdown-suite.ts'

// Deno runs it with its conformance suite, the only job with that runtime.
shutdownSuite('node')
shutdownSuite('bun')
