# Analytics without cookies

Since 2.0, Meeko counts visits, events and feedback of an application with no cookies, no identifiers and without storing the IP or the user agent. There are two subpaths: `@meekojs/meeko/analytics` (browser) and `@meekojs/meeko/analytics/server` (server, on PostgreSQL). Only per-day totals are stored; no row is a visit.

## Recipe

1. **Create the tables when you deploy.** `migrateAnalytics(pool)` creates the `meeko_analytics_*` tables and records what it applied in `meeko_analytics_migrations`. Several instances may call it at once on startup; the role needs permission to create tables.

```ts
// scripts/migrate.ts
import { migrateAnalytics } from "@meekojs/meeko/analytics/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await migrateAnalytics(pool);
await pool.end();
```

2. **Create the analytics.** `createAnalytics(db)` accepts a `pg` `Pool` and returns `collect` (the endpoint handler), `summary` and `compact`.

```ts
// server/utils/analytics.ts
import { createAnalytics } from "@meekojs/meeko/analytics/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
export const analytics = createAnalytics(pool, { events: ["image_resize"] });
```

3. **Open the endpoint.** `analyticsInput` is the schema of what the browser sends and `analyticsRateLimit` the recommended limit (120 per minute per client).

```ts
// server/api/analytics.post.ts
import { analyticsInput, analyticsRateLimit } from "@meekojs/meeko/analytics/server";
import { analytics } from "../utils/analytics";

export default defineApiRoute({ body: analyticsInput, status: 204, rateLimit: analyticsRateLimit, handler: analytics.collect });
```

4. **Turn on the browser plugin.** `analyticsPlugin()` counts one view for every page that gets shown: the first one and each internal navigation that changes the route (not the query or the fragment). It also enables `trackEvent` and `sendFeedback`.

```ts
// app/plugins/analytics.client.ts
import { analyticsPlugin } from "@meekojs/meeko/analytics";

export default analyticsPlugin();
```

Options: `endpoint` (default `/api/analytics`), `enabled` (with `false` nothing is sent, for example `import.meta.env.PROD`) and `automated` (also counts automated browsers, such as a test's; off by default).

## Events

`trackEvent(name, params)` counts an event, such as the use of a tool. The name starts with a lowercase letter and has up to 64 letters, digits, `_`, `.`, `:` or `-`. Parameters are strings and booleans, up to 8. The total per day of each combination is stored, so parameters must have few values: an exact number can single out a person, which is why numbers go by ranges with `valueRange`.

```ts
import { trackEvent, valueRange } from "@meekojs/meeko/analytics";

trackEvent("image_resize", { format: "webp", width: valueRange(1280, [640, 1920]) });
// width: "640-1920"
```

`valueRange(value, limits)` returns `"<640"`, `"640-1920"` (includes 640 and not 1920) or `">=1920"`; it throws a `RangeError` if the limits are not in ascending order. `trackEvent` does nothing on the server or without the plugin, and never throws. With the `events` option of `createAnalytics`, only the events you list are accepted.

## Which page is counted: the `page` option

By default a view is counted under the pattern of the route that serves it (`/blog/[slug]`), so neither an identifier from the URL nor an invented path reaches the database, and a path that no page serves is not counted. To count each article, `page` receives the path and returns what to count it under, or `null` to skip it:

```ts
export const analytics = createAnalytics(pool, {
  page: async (path) => ((await articleExists(path)) ? path : null),
});
```

Return the path only if it exists and is public: anyone can send made-up data.

## Retention and `compact`

Daily totals and comments are kept `retentionDays` days (90 by default). After that, totals become monthly totals and comments are deleted; the cut goes by whole months, so a month is in the days or in the months, never in both. `maxPerDay` (2000 by default) limits the distinct pages, events and parameter combinations recorded in a day: past the cap only those already there keep adding. `collect` calls `compact()` once a day; you can call it yourself too, for example from a [scheduled task](framework-tasks.md). Pages and events have separate caps, and each monthly total keeps at most `maxPerDay` events, the most frequent ones.

If the database fails, `collect` does not throw: it warns once (`log`, `console.warn` by default, with only the error name) and the page carries on. The measure is lost, not the page.

## Summary screen

`analytics.summary({ from, to })` summarizes a range of UTC days (`YYYY-MM-DD`, both included, up to 400 days; otherwise it throws a `RangeError`). It returns the totals (`views`, `events`, `helpful`, `unhelpful`), views per day and per month, the 100 most viewed pages with their answers, the 100 most frequent events and the 100 most recent comments. It is business information: protect the route.

```ts
// server/api/analytics/summary.get.ts
import { analytics } from "../../utils/analytics";

export default defineApiRoute({
  auth: "required",
  handler: () => analytics.summary({ from: "2026-12-01", to: "2026-12-31" }),
});
```

With role permissions, add `authorize` as well as `auth: "required"`.

## Was this helpful?

`sendFeedback({ helpful, comment })` sends the answer for the current page and returns `true` if the server received it (it never throws). The comment has up to 2000 characters and is not stored if `isSensitiveText` takes it for personal data or a secret. `UIPageFeedback`, from `@meekojs/ui`, is the component that renders the question with yes, no and an optional comment:

```html
<UIPageFeedback />
```

## Privacy

- There are no cookies, browser storage or identifiers: the browser only sends the path, the event or the answer.
- The IP, the user agent and the time within the day are not stored. Each row is a total per day, page or event.
- Bots, prefetches and prerenders that perhaps nobody sees are not counted (`isBotRequest`).
- Parameters and comments that look like an email, a phone number, a key or a token are not stored. It is a heuristic: it reduces the risk, it does not remove it.
- Mention the analytics in your privacy policy, even though it uses no cookies.

## Performance and browser errors

Besides this, Meeko measures the performance of the application itself: see [Latency and Web Vitals per route](framework-server.md#latency-and-web-vitals-per-route).
