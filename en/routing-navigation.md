# Navigation

Meeko connects pages through real URLs, keeps shared layouts mounted and updates route state when navigation commits. For visual nesting, see [Layouts](routing-layouts.md).

## `<MeekoOutlet />` and `<MeekoLink>`

`<MeekoOutlet />` renders the nested layout or page. For a known URL, use a native `<a>`: Meeko also navigates without a reload when you click a same-origin internal link.

`<MeekoLink>` is optional. Use it when you want to build the URL from a typed route ID, pass parameters, or mark the active page automatically:

```html
<MeekoLink to="/users/[id]" bind:params="{ id: '42' }" match="prefix">User</MeekoLink>
```

Both render an `<a>` and share the same navigation. `to` is the route ID; `params` fills its segments. `match="prefix"` also marks an active section with `aria-current`. Pass the query through `bind:search`. With `@meekojs/ui`, `<UILink href="/path">` styles a normal link and `<UILink to="/path">` uses Meeko's typed route. [See props and link resolvers](routing-navigation-reference.md#meekooutlet--and-meekolink).

## Links, anchors and scrolling

An ordinary internal `<a href>` can also navigate without a reload. Modified clicks, downloads and external links keep browser behavior. A fragment-only change does not reload data; back and forward restore scroll, including that of an area marked with `data-meeko-scroll` (see [Shell with a scrolling area](routing-navigation-reference.md#links-anchors-and-scrolling)). [See the full rules](routing-navigation-reference.md#links-anchors-and-scrolling).

When you point at an internal link (cursor still for a moment, keyboard focus or the start of a touch), Meeko starts downloading the code for its page and its layouts, so the click finds it loaded. It runs no loaders and requests no data, and it does nothing with `saveData` or on 2G connections. Exclude a link with `data-meeko-prefetch="false"`. [See details](routing-navigation-reference.md#preloading-code-when-pointing-at-a-link).

Since `1.14`, a link with `data-meeko-prefetch="data"` (on `<a>` or on `<MeekoLink>`) also requests its page's data from the server ahead of time, with the same request the navigation will make; the click uses that response instead of waiting to request it. It is used only once, expires after 10 s and is dropped on an invalidation, a mutation, a form submission, a session change or a navigation to another URL. It runs no browser loaders. [See details](routing-navigation-reference.md#preloading-data-when-pointing-at-a-link).

## Native View Transitions

Set `viewTransitions: true` in `meeko.config.ts` to animate page changes in supporting browsers. Disable a particular navigation with `data-meeko-view-transition="false"` on a link. Reduced-motion preference takes priority. [See CSS and browser limits](routing-navigation-reference.md#native-view-transitions). If a named element exists on only one of the two pages and you disable its group's animation, give it a fade of its own: [see the `:only-child` pattern](routing-navigation-reference.md#elements-present-on-only-one-of-the-two-pages). If a named element exists on only one of the two pages and you turn off its group animation, give it a fade of its own: [see the `:only-child` pattern](routing-navigation-reference.md#elements-present-on-only-one-of-the-two-pages).

## Navigation state

`useNavigation().pending` reports that the next page is loading. In SSR it is `false`. `useNavigation()` exposes state only. [See when it changes](routing-navigation-reference.md#navigation-state).

## Navigating from code

Since `1.10`, `navigate({ to: '/users/[id]', params: { id }, search, hash })` navigates from a component or a composable through the same router as `<MeekoLink>`, with the same typed destination; it also accepts a URL as text and the `replace` and `viewTransition` options. It returns `Promise<boolean>`. It only works in the browser: on the server, use `redirect()`. [See the complete rules](routing-navigation-reference.md#programmatic-navigation).

`useSearchParam('tab', 'perfil')` returns a signal bound to a query parameter: reading it gives the URL's value (validated by an optional `schema`, or `initial`), and writing it navigates to the URL with the parameter changed and reloads the page's data. [See search parameters as state](routing-navigation-reference.md#search-parameters-as-state).

Since `1.10`, during that time `<html>` carries `data-navigating`, and the clicked link (`<MeekoLink>` or internal `<a>`), `data-pending`, so a progress bar or a dimmed link is written with CSS alone (`html[data-navigating]`, `a[data-pending]`). They never appear in the server HTML. [See the attributes](routing-navigation-reference.md#data-navigating-and-data-pending-attributes).

## Current route

`useRoute()` provides `url`, `path`, `id`, `params` and `search` signals, plus `isActive()`. It represents the **confirmed** route; while navigation is pending it keeps the previous one. Get the composable in the component script and use its result in event handlers. [See types, SSR and hydration](routing-navigation-reference.md#current-route).
