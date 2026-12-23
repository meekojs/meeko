/** The Node executable, also when `bun test` runs the suite: for tests whose subject is Node itself. */
export const nodeCommand = process.versions.bun ? 'node' : process.execPath
