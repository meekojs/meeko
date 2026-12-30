import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { type PackageManager, packageManagerCommands, packageManagerField } from './package-managers'

/** Pinned like the workflows of this repository: the commit is what runs, the comment is for people. */
export const checkoutAction = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
export const setupNodeAction = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0'
export const setupBunAction = 'oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0'
export const setupPnpmAction = 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1'

/** Minutes a version must have been published before pnpm or Bun installs it (3 days): compromised releases are usually pulled within hours or a few days. */
const minimumReleaseAgeMinutes = 4320

/** Days Dependabot waits before proposing a new release; it matches {@link minimumReleaseAgeMinutes}. */
const dependabotCooldownDays = 3

/** Major version of pnpm that the generated workflow installs when `package.json` does not declare one. */
const pnpmMajorVersion = 12

/**
 * The file that makes the package manager wait before it installs a new release. npm and Yarn have none: npm 11.10
 * to 11.14 can wait but not exempt the pinned Meeko, so a project created within 3 days of a release would not
 * install; Yarn waits a day on its own since 4.12.
 */
function releaseDelayFile(manager: PackageManager, meekoVersion: string, pinned: readonly string[]): Record<string, string> {
	const reason = `# Supply-chain protection. A version installs only once it has been published for this long (3 days):
# compromised releases are usually withdrawn sooner. If no version of a range is that old, the install fails.
`
	const exempt = [`@meekojs/meeko@${meekoVersion}`, ...pinned]
	const exemptNote = pinned.length ? '# The versions of Meeko the project was created with install at once.' : '# The version of Meeko the project was created with installs at once.'
	switch (manager.name) {
		case 'pnpm':
			return { 'pnpm-workspace.yaml': `${reason}# In minutes: https://pnpm.io/supply-chain-security\nminimumReleaseAge: ${minimumReleaseAgeMinutes}\n${exemptNote}\nminimumReleaseAgeExclude:\n${exempt.map((spec) => `  - '${spec}'\n`).join('')}` }
		case 'bun':
			return { 'bunfig.toml': `[install]\n${reason}# In seconds: https://bun.com/docs/pm/cli/install#minimum-release-age\nminimumReleaseAge = ${minimumReleaseAgeMinutes * 60}\n${exemptNote}\nminimumReleaseAgeExcludes = [${exempt.map((spec) => `"${spec}"`).join(', ')}]\n` }
		default:
			return {}
	}
}

/** `.github/dependabot.yml`: one weekly pull request for Meeko, the rest of the dependencies and the pinned Actions. */
function dependabotConfig(manager: PackageManager): string {
	const schedule = `    schedule:
      interval: weekly
    cooldown:
      default-days: ${dependabotCooldownDays}
`
	return `# Updates of the dependencies and of the Actions, pinned by SHA. The @meekojs/* packages come in one pull request.
version: 2
updates:
  - package-ecosystem: ${manager.name === 'bun' ? 'bun' : 'npm'}
    directory: /
${schedule}    groups:
      meeko:
        patterns:
          - '@meekojs/*'
  - package-ecosystem: github-actions
    directory: /
${schedule}`
}

/** Steps of a workflow that leave Node and the package manager ready. Without a version in `package.json`, pnpm needs one here. */
function setupSteps(manager: PackageManager): string {
	const declared = packageManagerField(manager).packageManager !== undefined
	const setup = {
		npm: '',
		pnpm: `      - uses: ${setupPnpmAction}\n${declared ? '' : `        with:\n          version: ${pnpmMajorVersion}\n`}`,
		bun: `      - uses: ${setupBunAction}\n`,
		yarn: '',
	}[manager.name]
	const node = `      - uses: ${setupNodeAction}\n        with:\n          node-version: '24'\n`
	return `${setup}${node}${manager.name === 'yarn' ? '      - run: corepack enable\n' : ''}`
}

/**
 * `.github/workflows/supply-chain.yml`: audits the production dependencies on every change and every week and, in a
 * Meeko Framework project, runs `meeko doctor --security`, whose checks only apply to the framework.
 */
function auditWorkflow(manager: PackageManager, securityReview: boolean): string {
	const { audit, exec, frozenInstall, lockfile } = packageManagerCommands(manager)
	return `name: Supply chain

# Checks that the production dependencies have no known vulnerabilities. It also runs every week: a new
# advisory can affect a project that nobody has touched. It needs ${lockfile} in the repository.

on:
  push:
    branches: [main]
  pull_request:
  schedule:
    - cron: '17 6 * * 1'

permissions:
  contents: read

jobs:
  audit:
    name: Audit
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: ${checkoutAction}
        with:
          persist-credentials: false
${setupSteps(manager)}      - name: Install dependencies
        run: ${frozenInstall}
      - name: Audit production dependencies
        run: ${audit}
${securityReview ? `      - name: Review the security of the project\n        run: ${exec('meeko doctor --security')}\n` : ''}`
}

/**
 * Writes the supply-chain protection of a new project: a release-age delay for the managers that
 * have a safe one, Dependabot and a CI workflow that audits the production dependencies. A
 * `pnpm-workspace.yaml` that is already there (pnpm leaves one when it runs `meeko init` through
 * `dlx`) is the user's and stays as it is.
 * @param target Folder of the project.
 * @param meekoVersion Version of `@meekojs/meeko` that `package.json` pins.
 * @param existingEntries Entries the destination already had.
 * @param manager Package manager of the project; with its version only if `package.json` declares it.
 * @param options `securityReview` adds `meeko doctor --security` to the workflow (Meeko Framework projects);
 * `pinned` are other packages that `package.json` pins and that install without waiting, as `name@version`.
 */
export async function writeSupplyChainFiles(target: string, meekoVersion: string, existingEntries: readonly string[], manager: PackageManager, options: { readonly securityReview?: boolean; readonly pinned?: readonly string[] } = {}): Promise<void> {
	const files: Record<string, string> = {
		'.github/dependabot.yml': dependabotConfig(manager),
		'.github/workflows/supply-chain.yml': auditWorkflow(manager, options.securityReview === true),
		...releaseDelayFile(manager, meekoVersion, options.pinned ?? []),
	}
	for (const [filename, content] of Object.entries(files)) {
		if (existingEntries.includes(filename)) continue
		const path = join(target, filename)
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, content, { encoding: 'utf8', flag: 'wx' })
	}
}
