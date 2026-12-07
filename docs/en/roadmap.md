---
source-hash: 2f5d0a1ee26a45d8c5bc05f2e7a41d94c300c73c3a146a2a168d9bbf7ecba497
---

# Development roadmap

**Reviewed: December 7, 2026.** npm publishes `@meekojs/meeko@1.15.0` (`latest`, December 4), and this checkout declares the same version. The pending proposals have no committed dates; check them against the [CHANGELOG](../../packages/meeko/CHANGELOG.md) and the target version's source code before scheduling them.

This roadmap preserves the open proposals for the 1.x series and the history of the first stable release. The [stability policy](stability.md) governs compatible changes; the [CHANGELOG](../../packages/meeko/CHANGELOG.md) records what each version shipped.

## Pending

Both proposals are additive: they can ship in a minor release without breaking existing applications.

- **Full view mounting when navigating.** Meeko renders HTML, parses it and hydrates it instead of building the DOM directly, so mounting a new view is still slower than in Vue. In `1.15`, mounting without `history.pushState` dropped from 0.158 to 0.078 ms per step and hydrating a 1,000-row list from 2.29 to 0.97 ms, but Vue records 0.020 and 0.88 ms in the same test ([benchmarks](benchmarks.md#list-hydration-local-results-from-november-30-2026)). This is performance work: it does not change the API.
- **Extensions in stores.** The Visual Studio Marketplace, Open VSX and Chrome Web Store workflows are ready, but they are skipped until the accounts and secrets they need are set up ([releasing.md](releasing.md#publishing-to-extension-stores)).

## Shipped in 1.15

What this roadmap had in preparation shipped in `1.15.0`:

- **`earlyHead`** sends the start of the document before the loader on `render: "stream"` pages ([Route data](routing-data-reference.md)).
- **`render: "client"` pages on the `static` adapter**, with rewrite rules for dynamic routes ([Deployment](framework-deployment.md)).
- **List hydration** that is faster and uses less memory ([benchmarks](benchmarks.md)).
- **Layer middleware** by folder convention ([middleware](routing-middleware-reference.md)).
- **Content in `<component is>`** typed with `Component<Props, Snippets>`.

The same release also added `@meekojs/meeko/auth` (one-time tokens, TOTP, OAuth 2 and OpenID Connect, passkeys), per-user sessions, `useAuth()`, nested paths and arrays in forms, `defineLayout` and the forms panel in DevTools. The [CHANGELOG](../../packages/meeko/CHANGELOG.md#1150--2026-12-04) has the full list and the two breaking changes approved as exceptions.

## Shipped in 1.0

- **Component engine**:
  - parser with its own AST and diagnostics located in the `.meeko` file;
  - attributes, conditions, keyed lists and nested components;
  - `<style scoped>` with `:global(...)`;
  - SSR, hydration with state transfer and signals;
  - Vite plugin with HMR.

  The package root only exposes the documented public API.

- **Editor.** The language server (`meeko lsp --stdio`, `meeko-language-server`) provides the same diagnostics as `meeko check`, plus completion, navigation, cross-file renaming, formatting and quick fixes. The VS Code 1.0.0 extension is its client, and [editors.md](editors.md) documents Neovim, Helix, Zed, JetBrains and Sublime Text.
- **DevTools.** Protocol 1 is shared by the built-in panel and the Chrome 1.0.0 extension. You can edit signals and see where each one is read and written in the timeline ([devtools.md](devtools.md)).
- **Full-stack framework**:
  - file-based routing, layouts, middleware and auto-imports;
  - typed API, RPC and Socket with Standard Schema;
  - per-request state, sealed after rendering.
- **Rendering modes.** `"ssr"`, `"stream"` (streaming SSR with `defer`), `"prerender"` and `"client"`, with transactional navigation between them.
- **Portable server.** `@meekojs/meeko/server` only uses Web APIs. It comes with Node, Bun, Deno and Cloudflare Workers adapters, standalone build output for each adapter and a shared conformance suite that runs in CI.
- **Distributed sessions and Socket.** Revocation aborts in-flight requests and closes the family's sockets. Broadcasts are distributed with Redis or Durable Objects, with bounded queues per peer.
- **Publishing.** The package is published to npm with provenance (OIDC), and prereleases use the `next` dist-tag. There are workflows for Visual Studio Marketplace, Open VSX and Chrome Web Store.

## Earlier stages

Versions `0.0.1` through `0.1.0` built this scope in stages:

1. parser and diagnostics;
2. complete templates;
3. robust SSR and hydration;
4. typing and editor;
5. Vite integration and benchmarks;
6. DevTools;
7. full-stack framework.

The [CHANGELOG](../../packages/meeko/CHANGELOG.md) and the per-version sections of [releasing.md](releasing.md) record what each included and how it was verified.
