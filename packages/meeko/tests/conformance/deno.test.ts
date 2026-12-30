import { shutdownSuite } from '../helpers/shutdown-suite.ts'
import { workersSuite } from '../helpers/workers-suite.ts'
import { conformanceSuite } from './assertions.ts'
import { missingRuntime, runtimeCommand } from './harness.ts'

// Skipped with a message when `deno` (or MEEKO_DENO) is unavailable, unless
// MEEKO_CONFORMANCE_REQUIRE lists deno.
conformanceSuite('deno')
workersSuite('deno', { command: runtimeCommand('deno') ?? 'deno', args: ['run', '-A'], skip: missingRuntime('deno') })
shutdownSuite('deno')
