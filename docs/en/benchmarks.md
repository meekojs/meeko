---
source-hash: 3cce5b4762aed34b5fb923a16a92922b4a320b15afd438050cd98f32c20f82b8
---

# Reproducible comparison: Meeko and Vue

**Historical record:** the figures on this page come from local runs in October 2026 on the revisions identified below. They do not measure the current npm release (`1.9.0` as of November 5, 2026) or set a performance budget. To measure the current checkout, run the reproduction commands and retain the JSON with versions and revision.

This test uses the same functional case in both engines: a server-rendered button with initial value `0`, computed value `doble`, hydration and a click that updates both values. The Meeko example is [`Counter.meeko`](../../packages/meeko/examples/counter/Counter.meeko); its Vue counterpart is in [`benchmarks/vue-counter.ts`](../../packages/meeko/benchmarks/vue-counter.ts). Vue uses a handwritten `render` function and its production runtime, without a browser template compiler. Meeko uses the module produced by its compiler. Visible text is checked before and after each click.

## How to reproduce it

In PowerShell 7, with Node.js 24 or later, `pnpm install` and Google Chrome installed:

```powershell
pnpm run benchmark
$env:MEEKO_BENCH_ORDER = 'vue-first'
try { pnpm run benchmark } finally { Remove-Item Env:MEEKO_BENCH_ORDER }
```

The command builds Meeko, generates the example component, checks benchmark types and runs [`benchmarks/run.ts`](../../packages/meeko/benchmarks/run.ts). It does not download Chrome. Set `MEEKO_CHROME_PATH` to use another compatible executable. The full result is emitted as JSON to stdout and includes versions, CPU, execution order and Git status.

## Method

- **Size:** esbuild 0.28.2 bundles each client as ESM `es2022` with `minify`, `treeShaking` and `NODE_ENV=production`. Delivered JS and its gzip size are measured. HTML, CSS, HTTP headers and development dependencies are excluded.
- **SSR:** an instance is created per render. Meeko calls `renderToString`; Vue creates an SSR application and calls [`vue/server-renderer` `renderToString`](https://vuejs.org/api/ssr). There are two warm-up rounds and nine measured rounds of 500 renders. Each figure is the total round time divided by 500; `await` applies to both.
- **Loading:** headless Chrome navigates to two SSR pages served over HTTP on `127.0.0.1`. The time is Navigation Timing's `loadEventEnd - startTime`, with a warm cache after two warm-up navigations. Nine navigations are measured per engine. This local figure does not represent real network loading or Web Vitals.
- **Hydration:** each client measures `performance.now()` immediately before and after Meeko's `hydrate` or Vue's `createSSRApp(...).mount`. The same nine measured navigations are used.
- **Update:** the browser clicks 400 times per round and checks the text after each click. In Vue it waits for `nextTick()` before checking the DOM; Meeko updates without that wait. Two warm-up rounds, nine measured rounds; each result is divided by 400.
- **Memory:** GC is requested through Chrome DevTools Protocol, and the hydrated page's `JSHeapUsedSize` is read before the click test. This is a single total heap snapshot per page; it does not isolate the cost of an instance or measure peak memory.

Time columns show the **median** of nine rounds and, in parentheses, minimum–maximum. You can reverse the order with `MEEKO_BENCH_ORDER=vue-first` to detect bias from always running the same engine first.

## Local results from October 23, 2026

Windows 11 `10.0.26300`, Intel Core Ultra 9 285K, Node 24.21.0, Chrome 155.0.8059.85, Vue 3.5.44, esbuild 0.28.2. Base revision `02096fc` with local uncommitted changes; order for this run: Vue → Meeko. It was repeated with the final compiler and state transfer. A second run reversed the order: both engines recorded a 5.00 ms median load, so that difference is inconclusive.

| Metric                  |                        Meeko |                          Vue |
| ----------------------- | ---------------------------: | ---------------------------: |
| Minified JS             |                      3.522 B |                     80.359 B |
| JS gzip                 |                      1.586 B |                     32.166 B |
| SSR per instance        | 0,00306 ms (0,00266–0,02375) | 0,01040 ms (0,00717–0,03290) |
| Local HTTP load         |          5,00 ms (4,30–5,30) |          5,00 ms (4,70–5,30) |
| Hydration               |          0,10 ms (0,00–0,10) |          0,20 ms (0,10–0,40) |
| Click and update        | 0,00250 ms (0,00250–0,00300) | 0,00275 ms (0,00250–0,00350) |
| JS heap after hydration |                  1.287.168 B |                  1.517.856 B |

In this counter, the size difference is clear. Loading and update measurements overlap, and hydration is near timer resolution: they do not establish a practical advantage. Heap is indicative because it is a single snapshot. Vue includes mature features Meeko does not yet offer, and a compiled Vue template could produce different figures from its `render` function. As the [Vue performance guide](https://vuejs.org/guide/best-practices/performance) explains, cost depends on each application's architecture and actual work.

## Extended scenarios: tree, list and navigation

```powershell
pnpm run benchmark:scenarios
$env:MEEKO_BENCH_ORDER = 'vue-first'
try { pnpm run benchmark:scenarios } finally { Remove-Item Env:MEEKO_BENCH_ORDER }
```

To isolate a workload, set `MEEKO_BENCH_SCENARIO` to `tree`, `list`, `navigation` or `navigation-mount`. The [scenario runner](../../packages/meeko/benchmarks/scenarios.ts) checks SSR HTML, node content and identity after each step, and the navigation URL. The [Vue](../../packages/meeko/benchmarks/vue-scenarios.ts) implementations use handwritten `render` functions and its production runtime, without a browser template compiler.

| Case              | Verified operation                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Tree              | 16 branches × 8 interactive leaves (145 components including the root). The first leaf is incremented and all 128 are checked.              |
| List              | 1,000 rows with stable keys. The last is rotated to the beginning; cardinality and keys are checked.                                        |
| Navigation, reuse | Three views of 40 rows. Each change preserves the same `section` and rows, and updates text, attribute and URL through `history.pushState`. |
| Navigation, mount | The same views and URL; each change replaces the `section` and its 40 rows in both engines.                                                 |

There are two warm-up rounds and seven measured rounds. SSR creates a new instance per render: 30 renders per round for tree and list, 100 for each navigation. The browser performs seven measured loads per case and engine with a warm cache; it measures `loadEventEnd - startTime`, hydration with `performance.now()` and a heap snapshot after requesting GC. Updates average 100 steps per round for tree, 30 for list and 60 for each navigation. This includes the click, reaction and Vue's `nextTick()`; the DOM check happens after the timer. Each engine's bundle includes all four cases and is measured once; it excludes HTML, CSS and HTTP headers.

### Local results from October 23, 2026

Windows 11 `10.0.26300`, Intel Core Ultra 9 285K, Node 24.21.0, Chrome 155.0.8059.85, Vue 3.5.44 and esbuild 0.28.2. Base revision `8bb0da1` with local uncommitted changes. Meeko → Vue was run, followed by Vue → Meeko, without other concurrent benchmarks. The table contains medians from the first run. Times are in milliseconds; update is per step. Heap is in MiB and is only a snapshot.

| Case              | Metric          |    Meeko |      Vue |
| ----------------- | --------------- | -------: | -------: |
| Tree              | SSR             |    0,505 |    1,058 |
| Tree              | Local HTTP load |      7,3 |      7,3 |
| Tree              | Hydration       |      1,3 |      1,3 |
| Tree              | Update          |    0,003 |    0,003 |
| Tree              | Heap JS         | 1,80 MiB | 1,89 MiB |
| List              | SSR             |    0,638 |    0,526 |
| List              | Local HTTP load |     14,1 |     11,7 |
| List              | Hydration       |      3,3 |      1,9 |
| List              | Update          |    0,263 |    0,437 |
| List              | Heap JS         | 3,17 MiB | 2,15 MiB |
| Navigation, reuse | SSR             |    0,040 |    0,015 |
| Navigation, reuse | Hydration       |      0,5 |      0,3 |
| Navigation, reuse | Update          |    0,055 |    0,067 |
| Navigation, mount | SSR             |    0,029 |    0,013 |
| Navigation, mount | Hydration       |      0,5 |      0,3 |
| Navigation, mount | Update          |    0,283 |    0,075 |

Combined bundle: Meeko 19,617 B (6,254 B gzip); Vue 83,084 B (32,958 B gzip). Reversing the order gave list updates of 0.260 versus 0.433 ms; navigation reusing nodes, 0.055 versus 0.065 ms; and full mounting, 0.283 versus 0.070 ms. The new list algorithm improves updates, but hydration and heap remain above Vue in this case. Fully mounting a view also remains slower. The previous navigation comparison mixed mounting in Meeko with reuse in Vue; it was replaced by the two equivalent workloads.

These figures belong to one machine and two specific implementations. Local HTTP loading does not measure real networks or Web Vitals; small update differences approach timer resolution. A production application and a Vue counterpart with a compiled template still need validation.

### Development memory optimization in 0.0.3

On the same machine and with the same runner, after skipping redundant initial DOM writes and allocating subscriber sets and index signals only when used, the suite was repeated in both orders. The 1,000-row list went from **3.17 MiB** in the previous record to **2.87 MiB** of JS heap after hydration (3,007,284 and 3,007,096 B); Vue recorded 2.15 MiB (2,255,532 and 2,259,476 B). Its update went from 0.263 ms to 0.223 and 0.217 ms per step; Vue recorded 0.433 and 0.437 ms.

List hydration recorded 3.9 and 3.1 ms in Meeko versus 1.8 and 1.9 ms in Vue. Variation between runs prevents attributing a precise change to this optimization, and cost remains above Vue. Full navigation mounting recorded 0.252 and 0.230 ms per step in Meeko versus 0.077 and 0.072 ms in Vue. Heap snapshots and local medians remain scenario indicators, not production guarantees.

### List hydration: local results from November 30, 2026

Linux `6.18.58.1-microsoft-standard-WSL2` (WSL2), Intel Core Ultra 9 285K, Node 24.22.3, Chrome for Testing 159.0.8154.6, Vue 3.5.45 and esbuild 0.28.2. Base revision `6bd7daa` (1.14.0); "after" is the local changes on top of it, not yet committed. On Linux, without the `chrome` channel installed, the runner uses Playwright's Chrome:

```bash
MEEKO_CHROME_PATH=~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome pnpm run benchmark:scenarios
MEEKO_CHROME_PATH=… MEEKO_BENCH_ORDER=vue-first pnpm run benchmark:scenarios
```

The changes: a signal keeps its state (value and readers) in an object under a symbol-keyed property and shares its getter and setter (each one used to create two closures and an object with its own map, about 465 B); an effect keeps its first dependency without a `Set` and its methods live on the prototype; a root links its observers and creates its cleanup and context collections when it uses them; the marker search creates no closures; a list finds its end after its last row instead of walking every row before hydrating them; and an element whose only content is a text with a single expression (`<li>{item.label}</li>`) is written without the `<!--mt…-->…<!--/m-->` comments and hydrates through its `data-meeko`. Medians of the first run in each order (Meeko first / Vue first), in milliseconds; updates are per step:

| Case              | Metric          |        Meeko before |         Meeko after |           Vue after |
| ----------------- | --------------- | ------------------: | ------------------: | ------------------: |
| List              | Hydration       |           4.2 / 3.8 |           2.6 / 2.7 |           2.2 / 2.3 |
| List              | JS heap         | 3.18 MiB / 3.18 MiB | 2.37 MiB / 2.37 MiB | 2.16 MiB / 2.16 MiB |
| List              | Update          |       0.273 / 0.267 |       0.257 / 0.243 |       0.423 / 0.447 |
| List              | Local HTTP load |         13.6 / 13.0 |         11.6 / 12.3 |         11.7 / 11.4 |
| List              | SSR             |       0.475 / 0.487 |       0.431 / 0.436 |       0.912 / 0.831 |
| Navigation, mount | Update          |       0.252 / 0.240 |       0.167 / 0.262 |       0.080 / 0.083 |
| Tree              | JS heap         | 2.13 MiB / 2.13 MiB | 1.90 MiB / 1.90 MiB | 1.90 MiB / 1.90 MiB |
| Tree              | Hydration       |           2.0 / 1.9 |           1.6 / 1.7 |           1.5 / 1.5 |

The list heap went from 3,330,764 and 3,332,396 B to 2,484,320 and 2,481,464 B; Vue recorded 2,263,832 and 2,264,524 B. Meeko's combined bundle: 42,727 B (15,064 B gzip) before and 44,782 B (15,725 B gzip) after; Vue, 83,851 B (33,233 B gzip).

The machine shared its CPU with other processes (load average between 3.6 and 7) and Vue's figures also varied between runs: a second pair gave 3.5 and 2.9 ms of list hydration and 0.230 and 0.207 ms of full mounting in Meeko. To separate the change from the noise, the base revision's runtime was also measured against the new one in the same page, alternating, with the HTML of each compiler, over nine rounds: hydrating the list went from a mean of 2.29 to 0.97 ms (Vue 0.88); parsing its HTML, from 1.32 to 0.92 ms (Vue 0.51); hydrating the navigation, from 0.128 to 0.057 ms (Vue 0.020); full mounting without `history.pushState`, from 0.158 to 0.078 ms per step (Vue 0.020); the list update, from 0.350 to 0.250 ms (Vue 0.432); and the heap that hydrating the list retains, from 1,745,036 to 964,212 B (Vue 503,652 B).

A later review fixed two regressions of these changes without undoing them. The signal kept its value and readers on itself and its getter and setter wrote them through their receiver, so a read-only `Proxy` lost reactivity and `Object.freeze` prevented writing it; now the value and the readers live in a separate state object (about 24 B more per signal in Chrome), and the signal brand is a private field that `isSignal` checks without running any proxy trap. And updating `<li>{item.label}</li>` wrote `textContent`, erasing the children that other code adds to the element; now it only writes its own text node. Over ten runs alternating the revision with and without the fix (and the framework order), the list hydration median was 2.75 versus 2.70 ms and the update 0.237 versus 0.229 ms, within noise (Vue: 2.20 versus 2.15 ms); the list heap went from 2,476,772 to 2,529,586 B on average (2.36 to 2.41 MiB). Creating 1,000 signals with one effect each in Node costs the same or slightly less with the state object.

List hydration and memory get closer to Vue without reaching it. Full mounting remains clearly behind: Meeko renders the view as HTML, parses it and hydrates it, while Vue creates the nodes directly; closing that gap requires creating the DOM without going through HTML, not only making hydration cheaper.

## Consumer installed from npm

On October 23, 2026, `@meekojs/meeko@0.0.2` was installed twice from the public registry, each time in a temporary directory with an empty npm cache. A `.meeko` counter was compiled with the installed CLI, and seven separate Node processes importing the generated component and performing an SSR render were measured. Reproduce the test with `pwsh -NoProfile -File packages/meeko/benchmarks/measure-published-consumer.ps1 -Version 0.0.2`. Machine: Windows 11, Intel Core Ultra 9 285K, Node 24.21.0 and npm 11.19.0.

| Metric                            | First run |   Second run |
| --------------------------------- | --------: | -----------: |
| Installation with empty cache     |    7,98 s |       7,87 s |
| Files installed in `node_modules` |         — | 56.675.717 B |
| Files in `@meekojs/meeko`         |         — |    131.785 B |
| Counter compilation               |    745 ms |       721 ms |
| SSR process startup, median       |  65,42 ms |     65,26 ms |
| Component import, median          |  27,24 ms |     27,11 ms |
| First render, median              |  0,155 ms |     0,156 ms |

Installation includes downloading, resolving and extracting dependencies; its duration depends on the network and registry. Process time includes Node startup and module import. This is a single counter without an equivalent Vue counterpart or real deployment. The installed size, far larger than Meeko's own files, justifies evaluating a runtime/tooling split, but these data do not yet demonstrate that such a split improves a production consumer.
