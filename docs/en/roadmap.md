---
source-hash: 68a11d2d9ec9b081997c5bb1ce63e5afffef1d8144cf24cf5266022563063a45
---

# Development roadmap

**Reviewed: November 5, 2026.** npm publishes `@meekojs/meeko@1.9.0`, while this checkout declares `1.8.0`. The proposals below come from the plan written after 1.0; check them against the [CHANGELOG](../../packages/meeko/CHANGELOG.md) and the target version's source code before scheduling them. No dates are committed.

This roadmap preserves proposals for the 1.x series and the history of the first stable release. The [stability policy](stability.md) governs compatible changes; the [CHANGELOG](../../packages/meeko/CHANGELOG.md) records what shipped.

## After 1.0

All these additions are additive. They can ship in a minor release without breaking existing applications.

- **Full view mounting.** The [comparison with Vue](benchmarks.md#extended-scenarios-tree-list-and-navigation) shows that mounting a new view when navigating is still slower than in Vue, because Meeko renders HTML, parses it and hydrates it instead of building the DOM directly. List hydration became faster in `1.15`, but it is still above Vue. This is performance work: it does not change the API.
- **Extensions in stores.** The accounts and secrets needed by the prepared workflows still need to be set up ([releasing.md](releasing.md#publishing-to-extension-stores)).

## In preparation for 1.15

- **Send HTML before the loader:** `earlyHead` on `render: "stream"` pages ([Route data](routing-data-reference.md)).
- **`render: "client"` pages on the `static` adapter**, with rewrite rules for dynamic routes ([Deployment](framework-deployment.md)).
- **List hydration** that is faster and uses less memory ([benchmarks](benchmarks.md)).
- **Layer middleware** by folder convention ([middleware](routing-middleware-reference.md)).
- **Content in `<component is>`** typed with `Component<Props, Snippets>`. Content between the tags already existed since `1.5`; what was missing was a way to type it in a prop.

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
