# Tasks and outbound links

Two server pieces of 2.0 for work that is not a request: periodic tasks and outbound links that record the click.

## Scheduled tasks

A file in `server/tasks` with `defineTask` is a task. Its name is the file name.

```ts
// server/tasks/purge-sessions.ts
import { defineTask } from "@meekojs/meeko/server";

export default defineTask({
  every: "1h",
  run: async ({ services, signal }) => {
    await services.db.query("delete from sessions where expires_at < now()", { signal });
  },
});
```

- `every` ranges from 1 second to 24 days (`"30s"`, `"1h"`). `runAtStart` also runs it at startup.
- A task never overlaps itself: if the previous run is still going, the next one waits.
- Each server instance runs its own tasks. If the work cannot run twice at once, protect it with a lock in the database.
- `run` receives `name`, `services` (those of `server/runtime.ts`), `platform` and a `signal` that aborts on shutdown. The server waits for running tasks: stop starting new work when `signal.aborted`.
- `MEEKO_TASKS=0` turns tasks off in a process, for example on replicas that only serve requests. They do not run on Cloudflare: use a Cron Trigger.

`meeko task <name> [folder] [--build]` runs one by hand, with the project's services:

```sh
meeko task purge-sessions
meeko task purge-sessions --build
```

## Outbound links

A link to another site that you want to count. `defineOutboundRedirect` mounts `/go/<slug>`, redirects to the stored destination with its source parameters and records the click without personal data. The request never chooses the URL: only the slug.

```ts
// server/middleware/go.ts
import { defineOutboundRedirect } from "@meekojs/meeko/server";
import { findLink, saveClick } from "../utils/links";

export default defineOutboundRedirect({
  links: (slug) => findLink(slug), // { url } or null
  allowedHosts: ["shop.example", "*.partner.example"],
  params: { utm_source: "my-site" },
  clickParam: "subid",
  onClick: (click) => saveClick(click),
});
```

- `links` is an object `{ slug: url }` or `{ slug: { url, params } }`, or a function that looks the destination up and returns `null` if it does not exist: the slug carries on and ends in the 404 page. With a function, `allowedHosts` is required.
- `allowedHosts` limits the outbound hosts: exact (`shop.example`) or their subdomains (`*.partner.example`). `path` changes `/go`.
- `params` is added to every destination that does not already have them, and `clickParam` adds the click ID to the destination so the partner can return it in their report.
- `onClick` receives the `OutboundClick` (`id`, `slug`, `host`, `at` and `source`, the `?from=` label, which the visitor writes and may be false). It is awaited for at most one second and its failure does not prevent the redirect. Anyone can request these URLs many times: aggregate or limit what you store.

The request only chooses the slug, never the URL: there is no open redirect. The response is neither cached nor indexed.

In the template, `outboundLink` from `@meekojs/meeko/framework` gives the `href` and `rel` of the link:

```ts
import { outboundLink } from "@meekojs/meeko/framework";

outboundLink({ url: "https://shop.example/desk", slug: "desk" }, { from: "home" });
// { href: "/go/desk?from=home", rel: "sponsored nofollow noopener" }
```
