import { readFileSync } from 'node:fs'

/** Set to `1` to compare (or rewrite) the visual baselines in an environment that is not the one they come from. */
export const forceBaselinesVariable = 'MEEKO_VISUAL_BASELINES'

/** Whether Linux is the Windows Subsystem for Linux: its Chromium rasterizes text differently from a Linux runner's. */
export function isWsl(env: NodeJS.ProcessEnv = process.env, kernel: () => string = () => readFileSync('/proc/version', 'utf8')) {
	if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return true
	try {
		return /microsoft/i.test(kernel())
	} catch {
		return false
	}
}

/**
 * Why the visual baselines must not be compared here, or `false` when they can. They are the ones of Linux Chromium
 * on a CI-like host: another OS, or WSL, differs in fonts and hinting by a pixel of height and up to a third of the
 * pixels, which says nothing about the code under test.
 */
export function baselineSkipReason({ platform = process.platform, env = process.env, wsl = isWsl(env) }: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; wsl?: boolean } = {}) {
	if (env[forceBaselinesVariable] === '1') return false
	if (platform !== 'linux') return `the baselines are those of Linux Chromium (this is ${platform}); ${forceBaselinesVariable}=1 compares anyway`
	if (wsl) return `the baselines are those of Linux Chromium on a CI host, not of WSL; ${forceBaselinesVariable}=1 compares anyway`
	return false
}
