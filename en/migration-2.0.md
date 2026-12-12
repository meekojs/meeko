# Upgrade to 2.0

Version 2.0 removes everything the 1.x series marked as deprecated and turns the warnings that announced it into errors. This guide walks through the migration from 1.18 in the order that avoids surprises. The full list of changes is in each package's changelog, and the compatibility guarantees are in [Stability](stability.md).

## Before upgrading

With 1.18 still installed, run `meeko check` and fix its warnings: `MEEK107`, `MEEK109`, `MEEK121`, `MEEK122`, `MEEK126`, `MEEK128`, `MEEK129`, `MEEK130` and `MEEK134`. All of them have a replacement in 1.18, so you can deploy that change before upgrading.

If you come from a version older than 1.18, go through [Upgrade to 1.15](migration-1.15.md) and [Upgrade to 1.10](migration-1.10.md) first.

## What `meeko check` does not detect

| Before                                                             | Now                                                      |
| ------------------------------------------------------------------ | -------------------------------------------------------- |
| `HOST` and `PUBLIC_ORIGIN` variables                               | `MEEKO_HOST` and `MEEKO_PUBLIC_ORIGIN` (`PORT` unchanged) |
| `api.users.byId.get({ params: { id } })`                           | `api.users({ id }).get()`                                |
| `useSocket(url, contract, options)` from `@meekojs/meeko/framework` | `useSocketClient`, with the same signature               |
| A folder with `app/pages` in `modules`                             | The same path in `layers`                                |
| `delay` on `UIPopover`, `UITooltip` and `UINavigationMenu`         | `openDelay`                                              |
| `UIModal` `dismiss` event                                          | `close`                                                  |
| Prettier `meekoSortClasses` and `meekoClassFunctions`              | `prettier-plugin-tailwindcss`                            |

If your deployment only defines `PUBLIC_ORIGIN`, rename it before upgrading: without a public origin, writes are rejected behind a TLS proxy.

## Upgrade the versions

Upgrade `@meekojs/meeko`, `@meekojs/ui`, `@meekojs/i18n` and `@meekojs/icon` to `^2.0.0` together: each requires a core `>=2 <3`. A module of yours or from a third party that declares `compatibility: { meeko: '<2' }` must widen it too.

## What is removed

| Removed                                                  | Replacement                                                                      |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `<MeekoPopover>`, `<MeekoSelect>`, `<MeekoThemeToggle>`  | `<UIPopover>`, `<UICombobox>`, `<UIThemeToggle>` from `@meekojs/ui` (`MEEK121`)  |
| `modules: [module, options]` or an imported module       | The package name or path; options go under its `meta.configKey` (`MEEK126`)      |
| `<FolderIndex>` for `Folder/Index.meeko`                 | `<Folder>` (`MEEK134` is gone)                                                   |
| `api.users.byId`                                         | `api.users({ id })`                                                              |
| `useSocket(url, contract, options)`                      | `useSocketClient`                                                                |
| `HOST` and `PUBLIC_ORIGIN`                               | `MEEKO_HOST` and `MEEKO_PUBLIC_ORIGIN`                                           |
| `html` and `bind:srcdoc` with an unmarked `string`       | A `TrustedHtml` (`MEEK107`); literals are still accepted                         |
| `definePage` and server imports in a component           | Move them to a page or to `server/` (`MEEK109`)                                  |
| An attribute value the standard does not allow           | Fix it (`MEEK122`); `check.attributeValues: "warn"` keeps the warning           |
| Wrong uses of `onCleanup`                                | Fix them (`MEEK128`, `MEEK129`, `MEEK130`)                                       |
| `meekoSortClasses` and `meekoClassFunctions`             | `prettier-plugin-tailwindcss`                                                    |

The `theme` option of `compile()` and the types `MeekoPopoverProps`, `MeekoSelectProps`, `MeekoThemeToggleProps`, `Popover*` and `Select*` are gone too. The theme system, `useTheme()` and `useThemeToggle()` stay in the core.

### Prettier

Remove `meekoSortClasses` and `meekoClassFunctions` (Prettier warns that it does not know them and ignores them), install `prettier-plugin-tailwindcss`, add it to `plugins` with `tailwindStylesheet: "./app/styles/main.css"` and move the names from `meekoClassFunctions` to `tailwindFunctions`. The plugin now also sorts the template of a `.meeko` file, in the CLI and in the editor. `meeko styles` is no longer needed before `prettier --check`.

## Defaults that change

- **`css.scopeAttribute` is `"matched"`.** Only elements that some selector can match receive the `<style scoped>` attribute, so the HTML is lighter. A class that the script adds with the DOM API (`classList`, `setAttribute`) to an element with no `ref:` or `on:` may end up unstyled: use `bind:class` or `ref:`, or go back to the old behavior with `css: { scopeAttribute: "all" }`. No diagnostic detects this: review the screens with `<style scoped>` that do it.
- **A border with no color class uses `--ui-border`** instead of `currentColor`. If you wanted that, write `border-current`.
- **The gap between the branches of `if`, `else-if` and `else` is no longer rendered.** If you relied on that space, write `{' '}`.
- **`useForm` with `action` and without `submit` compares its schema with the route `body`.** If they do not match, it is a type error: make the schemas match or write `submit`.
- **`sqlAuthSchema` adds `meeko_api_keys`, `meeko_mcp_clients` and `meeko_mcp_grants`.** They are only needed if you use API keys or `mcpOAuthServer`; if you do, apply the migration.
- **When the page closes, its local `api` and `rpc` calls are aborted during SSR.** Whatever must finish anyway goes in `waitUntil`.
- **Prettier attaches the function with a body of `on:*` to the quote.** Formatting the project may touch those lines.

## The `@meekojs/ui` interface

The `@meekojs/ui` 2.0 changes that break code:

- **`UIPage` is the root of every page and renders the only `<main>`; layouts stop rendering it.** In every page that lives inside a `UILayout*`, wrap the content in `<UIPage>`. Without it the document has no `<main>`.

  ```meeko
  <UIPage>
    <UIContainer>
      <h1>Dashboard</h1>
    </UIContainer>
  </UIPage>
  ```

- `<UIPage>` and `<UIPage layout="docs">` become `<UILayoutDocs>` with a `<UIPage>` inside. `layout="dashboard"` and `layout="landing"` are gone: use `UILayoutDashboard` and `UILayoutDefault`.
- `mainLang` is gone from layouts: use `<UIPage lang="en">`. `mainAs="div"` of `UILayoutDashboard` becomes `<UIPage as="div">`. If you change `mainId`, put the same value in the `id` of the `UIPage`.
- `UILayoutBlog` loses `as`, the `heading` snippet, `headingSpan` and their types: the title and the `<article>` go inside the page, with `UIBlogArticle` or `UIPageHeader`.
- **`UILayoutDefault` is the regular website and `UILayoutLanding` a sales page with no navigation.** `<UILayoutLanding>` with a header becomes `<UILayoutDefault>`, with the same `sticky`, `overlay` and snippets; in `ui.defaults`, `layoutLanding` becomes `layoutDefault`. If the header should scroll away with the page, set `bind:sticky="false"`.
- In `ui` and `ui.defaults`, the `main` slot of layouts is now the area around the page, a `<div>`. The `ui.defaults.page` keys of the column structure move to `ui.defaults.layoutDocs`.
- `@meekojs/ui/theme` replaces `pageColumnsTheme` with `layoutDocsColumnsTheme`; `UIPageLayout` is gone and the one of `UIPageHeader` is `UIPageHeaderLayout`.
- `delay` on `UIPopover`, `UITooltip` and `UINavigationMenu` becomes `openDelay`, and the `UIModal` `dismiss` event becomes `close`.

`UILayoutDashboard scroll="main"` returns to the top when the page changes with no change on your side: the scrolling area carries `data-meeko-scroll` and the router treats it like the window (it scrolls it to the top on navigation and restores its position on back, forward and reload). If you build your own shell with a scrolling area, put that attribute on it; the first one in the document counts.

## After migrating

1. Run `meeko check` with 2.0.
2. Review the screens with `<style scoped>` whose script adds classes with `classList` or `setAttribute`.
3. If you use `@meekojs/ui`, check that every page has its `<UIPage>`.

## What is new

MCP server and API keys ([MCP server and API keys](framework-mcp.md)), push notifications and PWA ([Push notifications and PWA](framework-push.md)), tasks and outbound links ([Tasks and outbound links](framework-tasks.md)), PostgreSQL migrations and collections ([PostgreSQL and collections](framework-data.md)), `writableComputed`, `optional: true` in `useApi` and `useRpcQuery`, `app.auth()` in plugins, `server.workers` on Bun and Deno, and the diagnostics `MEEK153` and `MEEK154`.
