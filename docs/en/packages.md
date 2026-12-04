---
source-hash: f2d26739d8709d8c0c06ba6f62fab5fca1c50eab76b7689c505a1e797a293026
---

# Workspace packages

`@meekojs/meeko` contains the compiler, signals, SSR, hydration, framework, routing and adapters. Optional features and tools have their own packages, each depending on the core:

- `packages/ui`: `@meekojs/ui`, visual controls and a styles module.
- `packages/i18n`: `@meekojs/i18n`, catalogs, runtime and a translation module.
- `packages/icon`: `@meekojs/icon`, typed Iconify icons and custom SVGs with `<UIIcon>`, resolved at compile time. Collections (`@iconify-json/<colección>`) are dependencies of the project that uses it.
- `packages/eslint-plugin`: `@meekojs/eslint-plugin`, component parser and rules.
- `packages/prettier-plugin`: `@meekojs/prettier-plugin`, component formatting.

From the root, `pnpm build` builds the packages in dependency order and `pnpm check` checks their types. The five packages are published to npm together with the core and share its version number since `1.8.0`, the first published release; the current one is `1.9.0`. All of them declare `@meekojs/meeko` `>=1.8 <2` in `peerDependencies`.

## Meeko 1.x compatibility

The `@meekojs/meeko/i18n`, `/i18n/module` and `/prettier` entry points retain their previous implementations for existing applications. New features belong in the new packages. This transitional compatibility avoids a runtime dependency from the core to optional packages; it will be removed with an explicit migration in a major version.

Since core 1.8, `MeekoSelect`, `MeekoPopover` and `MeekoThemeToggle` are deprecated (`MEEK121` warning) and will be removed in 2.0. UI 1.8 provides `UICombobox`, `UIPopover` and `UIThemeToggle` with the same contract and markup. `UISelect` is a different component, to choose a single option without search (a native `<select>` in UI 1.x; the same custom list since UI 2.0), which only a `<MeekoSelect>` without `multiple`, `searchable`, `filter` or `max` can move to. Enable the `@meekojs/ui` module; the theme system and `useThemeToggle()` remain in core. See [Migration to 1.8](migration-1.8.md).

## Tooling API and module types

Tools consume `@meekojs/meeko/parse` and `/compiler`, without importing private `dist` paths. The public parser exposes the SFC sections and template structure shared by the compiler and tools.

A module can call `meeko.addTypeTemplate('messages.d.ts', contents)`. Meeko writes the declaration to its own directory under `.meeko/types/modules`, includes it in its checks (including the `meeko.config.ts` check since 1.8) and removes it when you disable the module. It does not overwrite other files or follow links outside the project.

If the `setup` reads other files to generate that declaration (the catalogs of `@meekojs/i18n`, for example), since 1.15 it declares them with `meeko.addWatchFile(file)`: a path, a `file:` URL or a list, relative to `rootDir`, of files or folders. When one changes, is created or is deleted while `meeko dev` runs, dev runs the modules again, rewrites `.meeko/types/modules` (the editor sees the new keys without restarting dev) and rebuilds the app before reloading the page; changes in quick succession make one pass. If the `setup` fails, for example on a half-written JSON file, dev reports the error, keeps the previous app and retries on the next save. It takes no globs and no folder that holds the project, so it never walks `node_modules` or the disk. The module's Vite plugins stay those of startup, so they must read the file in `load`, not in `setup`. `meeko check` and `meeko build` ignore the list: they already run the modules with the files as they are.

The language server and extension keep their current organization. Their separation is deferred to a later release, after these shared APIs stabilize.

## Consumer ESLint configuration

The consumer uses `eslint.config.ts` and the plugin's typed helper:

```ts
import { defineEslint } from '@meekojs/eslint-plugin'

export default defineEslint({
	unusedImports: true,
	rules: {
		'meeko/button-has-type': 'error',
		'unused-imports/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
	},
})
```

The helper includes the JavaScript, TypeScript and Meeko base configurations. Install `eslint`, `jiti` and `@meekojs/eslint-plugin` as development dependencies; `jiti` lets ESLint load the TypeScript configuration. The plugin includes `@eslint/js` and the TypeScript 6 API required by TypeScript-ESLint. The application can continue to be checked with TypeScript 7.

Without the `perfectionist` option, the helper sorts only imports, in natural order and with warnings; `true` also sorts objects, types and more, and `false` sorts nothing. `unusedImports` is optional and disabled by default; the demo declares it to detect unused imports. Their dependencies are included in the plugin; consumers do not need to import them in their configuration. See the [ESLint guide](eslint.md).
