import { workersSuite } from '../helpers/workers-suite.ts'
import { conformanceSuite } from './assertions.ts'
import { missingRuntime, runtimeCommand } from './harness.ts'

// Skipped with a message when `bun` (or MEEKO_BUN) is unavailable, unless
// MEEKO_CONFORMANCE_REQUIRE lists bun.
conformanceSuite('bun')
workersSuite('bun', { command: runtimeCommand('bun') ?? 'bun', skip: missingRuntime('bun') })
