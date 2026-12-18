import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Pinned like the workflows of this repository: the commit is what runs, the comment is for people. */
export const checkoutAction = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
export const setupNodeAction = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0'
export const setupPnpmAction = 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1'

/** Minutes a version must have been published before pnpm installs it (3 days): compromised releases are usually pulled within hours or a few days. */
const minimumReleaseAgeMinutes = 4320

/** Days Dependabot waits before proposing a new release; it matches {@link minimumReleaseAgeMinutes}. */
const dependabotCooldownDays = 3

/** Major version of pnpm that the generated workflow installs when `package.json` does not declare one. */
const pnpmMajorVersion = 12

/** `pnpm-workspace.yaml`: the settings are documented in https://pnpm.io/supply-chain-security. */
function pnpmWorkspace(meekoVersion: string): string {
	return `# Protección de la cadena de suministro (https://pnpm.io/supply-chain-security).
# pnpm no instala una versión hasta que lleva publicada este tiempo, en minutos (3 días). Si ninguna
# versión de un rango es tan antigua, la instalación falla en lugar de coger una más reciente.
minimumReleaseAge: ${minimumReleaseAgeMinutes}
# La versión de Meeko que fijó \`meeko init\` se instala sin esperar.
minimumReleaseAgeExclude:
  - '@meekojs/meeko@${meekoVersion}'
`
}

/** `.github/dependabot.yml`: one weekly pull request for Meeko, the rest of the dependencies and the pinned Actions. */
function dependabotConfig(): string {
	const schedule = `    schedule:
      interval: weekly
    cooldown:
      default-days: ${dependabotCooldownDays}
`
	return `# Actualizaciones de dependencias y de las Actions fijadas por SHA. Los paquetes @meekojs/* van en una sola PR.
version: 2
updates:
  - package-ecosystem: npm
    directory: /
${schedule}    groups:
      meeko:
        patterns:
          - '@meekojs/*'
  - package-ecosystem: github-actions
    directory: /
${schedule}`
}

/**
 * `.github/workflows/supply-chain.yml`: audits the production dependencies on every change and every week and, in a
 * Meeko Framework project, runs `meeko doctor --security`, whose checks only apply to the framework.
 */
function auditWorkflow(declaresPnpm: boolean, securityReview: boolean): string {
	return `name: Cadena de suministro

# Comprueba que las dependencias de producción no tienen avisos de seguridad conocidos. También corre cada
# semana: un aviso nuevo puede afectar a un proyecto que nadie ha tocado. Hace falta pnpm-lock.yaml en el repositorio.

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
    name: Auditoría
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: ${checkoutAction}
        with:
          persist-credentials: false
      - uses: ${setupPnpmAction}${declaresPnpm ? '' : `\n        with:\n          version: ${pnpmMajorVersion}`}
      - uses: ${setupNodeAction}
        with:
          node-version: '24'
      - name: Instalar dependencias
        run: pnpm install --frozen-lockfile
      - name: Auditar dependencias de producción
        run: pnpm audit --prod
${securityReview ? '      - name: Revisar la seguridad del proyecto\n        run: pnpm exec meeko doctor --security\n' : ''}`
}

/**
 * Writes the supply-chain protection of a new project: a release-age delay for pnpm, Dependabot
 * and a CI workflow that audits the production dependencies. A `pnpm-workspace.yaml` that is already
 * there (pnpm leaves one when it runs `meeko init` through `dlx`) is the user's and stays as it is.
 * @param target Folder of the project.
 * @param meekoVersion Version of `@meekojs/meeko` that `package.json` pins.
 * @param existingEntries Entries the destination already had.
 * @param packageManager The `packageManager` field of the final `package.json`, if it has one.
 * @param options `securityReview` adds `meeko doctor --security` to the workflow (Meeko Framework projects).
 */
export async function writeSupplyChainFiles(target: string, meekoVersion: string, existingEntries: readonly string[], packageManager: unknown, options: { readonly securityReview?: boolean } = {}): Promise<void> {
	const files: Record<string, string> = {
		'.github/dependabot.yml': dependabotConfig(),
		'.github/workflows/supply-chain.yml': auditWorkflow(typeof packageManager === 'string' && packageManager.startsWith('pnpm@'), options.securityReview === true),
	}
	if (!existingEntries.includes('pnpm-workspace.yaml')) files['pnpm-workspace.yaml'] = pnpmWorkspace(meekoVersion)
	for (const [filename, content] of Object.entries(files)) {
		const path = join(target, filename)
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, content, { encoding: 'utf8', flag: 'wx' })
	}
}
