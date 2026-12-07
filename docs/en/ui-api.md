---
source-hash: ad17ab9801a92b93ff9befaf4deccd2de2a52ff93ff9a76d5d3fd5b966bbeae2
---

# Meeko UI API

Complete reference for `@meekojs/ui`. The [Meeko UI guide](ui.md) summarizes it, and the [Meeko UI site](https://ui.meekojs.com) has a demo of each component.

Visual components and styles for Meeko. It is a package of the same ecosystem, with its own version, enabled as a framework module.

## Installation

In an external Meeko application running Node.js 24 or later, install both published packages:

```sh
pnpm add @meekojs/meeko @meekojs/ui
```

Enable the module with the configuration below. Then, in `app/pages/index.meeko`, you can render `<UIButton>Save</UIButton>`; without `to` or `href`, it is a native button with type `button`. See the [application example](#usage) for a complete field and action.

UI requires Meeko `>=1.8 <2`. To contribute **inside this monorepo**, use `workspace:*` dependencies and run `pnpm install` from its root; that syntax does not belong in an external application.

## Configuration

```ts
// meeko.config.ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	theme: true,
})
```

The module registers the components with the `UI` prefix, the global base and `@tailwindcss/vite`. The application compiles the styles of UI with its own Tailwind 4, in a single pass with its classes: install `tailwindcss` and start `app/styles/main.css` with `@import 'tailwindcss';` and `@import '@meekojs/ui';`. That entry brings the tokens, the theme and the `@source` of the components; Vite processes it with the project's PostCSS and generates the build assets, and in development CSS changes use HMR. `theme: true` enables the framework's themes; the UI module can also be used without that option.

### Typed options and an existing brand

Register the module by its name and write its options under the `ui` key, typed without importing anything: Meeko loads its types in `.meeko/types/config.d.ts`. You do not need to copy the UI palette: its tokens can point to the variables your site already has.

```ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: {
		tokens: {
			primary: 'var(--pill)',
			primaryHover: 'var(--pill-hover)',
			onPrimary: 'var(--on-pill)',
			accent: 'var(--accent)',
			focus: 'var(--accent)',
			surface: 'var(--surface)',
			surfaceHover: 'var(--surface-2)',
			text: 'var(--ink)',
			muted: 'var(--muted)',
			border: 'var(--line)',
			font: 'var(--font-ui)',
		},
		defaults: {
			button: { radius: 'full' },
			link: { radius: 'full', variant: 'outline', color: 'neutral' },
			card: { variant: 'soft' },
		},
	},
})
```

`UIOptions`, `UITokens` and `UIDefaults` are exported as types from `@meekojs/ui`. Defaults are per application and per SSR request; there is no global mutable state. Explicit props win over `ui.defaults`, and those over the base values. Each component accepts `class` and `ui`, which add up to those of its instances, and a few accept variants: see [Default classes and variants](#default-classes-and-variants). Without options, the original configuration is kept and the defaults plugin is not installed.

`tokens` accepts `primary`, `primaryHover`, `onPrimary`, `accentSoft`, `accentText`, `surface`, `surfaceHover`, `text`, `textSoft`, `muted`, `border`, `borderStrong`, `danger`, `secondary`, `success`, `info`, `warning`, `ring`, `radius`, `font`, `controlHeight`, `controlPadding`, `controlWeight` and `controlFontSize`. Each key assigns `--ui-*` tokens: `primary` is `--ui-color-primary` and the step `--ui-color-primary-9` that a solid button paints with (`primaryHover`, step 10; `accentSoft` and `accentText`, steps 3 and 11; `danger`, steps 9 and 11 of its scale), `text` is `--ui-color-text`, `surface` covers both surfaces and controls, and `borderStrong` is the strong border of a panel and the one of form controls (`--ui-color-border-strong` and `--ui-color-control-border`, which is `--ui-border-strong` on the page). `var(...)` references follow the application's themes without duplicating their colors. A brand color (hex, `oklch()`, a `var(...)` or any CSS color) in `primary`, `secondary`, `success`, `info`, `warning` or `danger` is step 9 of that color and the browser derives the rest of its scale, in light and dark: see [Brand color](#brand-color).

`UIBadge`, `UIAlert`, `UIToast`, `UIAvatar`, `UISparkline`, the link of `UIStat`, the `danger` item of `UIMenu` and the highlighted label of `UINavigationTree` paint with the steps of their color's scale (`--ui-color-<color>-3` for the background, `-11` for the text and `-7` for the border), not with the semantic tokens `--ui-color-<color>-soft`, `-text` and `-border`: redefining those in a stylesheet does not change their color. `ui.tokens` does, because it also assigns the steps; in CSS, redefine the steps or give the component a class.

`base: false` omits the global UI base (see [Customization](#customization)).

Options are validated when the module loads. Tokens are added to the UI stylesheet before it goes through PostCSS; no inline styles or files in `node_modules` are generated. The application's stylesheets load afterwards and can override them.

### Texts and languages

`UIModal`, `UITable`, `UISelect` and `UIThemeToggle` render a few texts of their own. The package ships them in Spanish and English and chooses as follows:

1. **With `@meekojs/i18n`**, the language of the document (`useI18n().locale`), with nothing to configure. UI does not depend on that package: it reads its context if it exists.
2. **Without it**, `ui.locale`.
3. **Without either**, Spanish, as before.

```ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: {
		// Without @meekojs/i18n, the text language; with it, the fallback for a language without texts.
		locale: 'en',
		messages: {
			en: { table: { empty: 'Nothing here yet.' } },
			fr: {
				modal: { close: 'Fermer' },
				table: { empty: 'Aucune donnée.' },
				select: { empty: 'Aucun résultat', clear: 'Effacer la sélection' },
				themeToggle: {
					labels: { light: 'Clair', dark: 'Sombre', system: 'Système' },
					unknown: 'Changer de thème',
					group: 'Thème',
					cycle: 'Thème : {current}. Passer à {next}',
				},
			},
		},
	},
})
```

| Text                                                         | Spanish                                     | English                                       | Overridden in a component by                        |
| ------------------------------------------------------------ | ------------------------------------------- | --------------------------------------------- | --------------------------------------------------- |
| `modal.close`                                                | `Cerrar modal`                              | `Close modal`                                 | `closeLabel`                                        |
| `table.empty`                                                | `No hay datos.`                             | `No data.`                                    | `emptyText`, snippet `empty`                        |
| `select.empty`                                               | `Sin resultados`                            | `No results`                                  | snippet `empty`                                     |
| `select.clear`                                               | `Quitar selección`                          | `Clear selection`                             | `clearLabel`                                        |
| `themeToggle.labels`                                         | `Claro`, `Oscuro`, `Sistema`                | `Light`, `Dark`, `System`                     | `labels`                                            |
| `themeToggle.unknown`                                        | `Cambiar tema`                              | `Change theme`                                | `messages.unknown`                                  |
| `themeToggle.group`                                          | `Tema`                                      | `Theme`                                       | `messages.group`                                    |
| `themeToggle.cycle`                                          | `Tema: {current}. Cambiar a {next}`         | `Theme: {current}. Switch to {next}`          | `messages.cycle`                                    |
| `numberInput.decrease`, `numberInput.increase`               | `Disminuir`, `Aumentar`                     | `Decrease`, `Increase`                        | `decreaseLabel`, `increaseLabel` of `UINumberInput` |
| `composer.label`, `composer.send`, `composer.stop`           | `Mensaje`, `Enviar`, `Detener`              | `Message`, `Send`, `Stop`                     | `label`, `sendLabel`, `stopLabel` of `UIComposer`   |
| `splitView.back`                                             | `Volver`                                    | `Back`                                        | `backLabel` of `UISplitView`                        |
| `steps.complete`, `steps.current`                            | `Completado`, `Actual`                      | `Completed`, `Current`                        | — (hidden text of `UISteps`)                        |
| `textLink.external`                                          | `(se abre en una pestaña nueva)`            | `(opens in a new tab)`                        | `externalLabel` of `UITextLink`                     |
| `dateRange.from`, `dateRange.to`                             | `Desde`, `Hasta`                            | `From`, `To`                                  | `fromLabel`, `toLabel` of `UIDateRange`             |
| `dateRange.today`, `last7Days`, `thisMonth`, `previousMonth` | `Hoy`, `7 días`, `Este mes`, `Mes anterior` | `Today`, `7 days`, `This month`, `Last month` | `presets` of `UIDateRange`                          |

- **Priority.** A prop or a snippet of the component wins over everything else. After that, `ui.messages` wins over the package's texts in that language.
- **Languages.** `ui.locale` and the keys of `ui.messages` are validated on load and read in their canonical form: `EN` is `en` and `pt-br` is `pt-BR`. An invalid tag, such as `en-u`, is a configuration error.
- **What is missing** is taken from the base language (`pt` for `pt-BR`), from `ui.locale` and, finally, from Spanish. A language of `@meekojs/i18n` without UI texts, such as `ar`, is shown in the language of `ui.locale`, or in Spanish without it.
- **`themeToggle.cycle`** is a text template, because the options are serialized to the client: `{current}` and `{next}` are the labels in lowercase. For another form, use the component's `messages.cycle` function. `themeToggle.labels` also accepts the name of a custom theme.
- **Hydration.** The language comes from the URL or the configuration and does not change without a new document, so SSR, prerendering and hydration choose the same text. `document.lang` and `Accept-Language` play no part.

The types `UIMessages` and `UIMessageOverrides` are exported from `@meekojs/ui`. An unknown language, section or text, or an empty value, stops startup with a `ui:` error.

## Usage

```html
<script lang="ts">
	const name = signal('')
	const error = signal<string | undefined>(undefined)

	function save() {
		error.value = name.value.trim() ? undefined : 'Enter your name.'
	}
</script>

<template>
	<UIField
		id="user-name"
		label="Name"
		description="How it will appear in your profile."
		bind:error="error.value"
		required
	>
		<snippet
			name="default"
			params="id, describedBy"
		>
			<UIInput
				bind:id="id"
				bind:describedBy="describedBy"
				bind:invalid="Boolean(error.value)"
				model="name"
				required
			/>
		</snippet>
	</UIField>

	<UIButton on:click="save">Save</UIButton>
</template>
```

`UIField` passes the control's ID and the ID of its description or error to the snippet. Pass those values to the control, along with `invalid` and `required` when applicable: the field does not propagate them automatically.

## Components

### Container

`UIContainer` centers content with a maximum width and fluid gutters, from mobile to 4K. It is registered automatically with the module.

```html
<UIContainer
	as="section"
	size="4k"
	gutter="md"
	ariaLabel="Proyectos"
>
	<h2>Team projects</h2>
</UIContainer>
```

- `size`: `sm` (40rem), `md` (48rem), `lg` (64rem), `xl` (80rem, the default), `2xl` (96rem), `3xl` (120rem), `4k` (240rem) or `full` (no maximum).
- `gutter`: `none`, `sm`, `md` (the default) or `lg`. The side padding is included in the outer width and uses logical properties for RTL. `md` equals `clamp(1rem, 2vw, 4rem)`; `sm`, `clamp(0.75rem, 1vw, 1.5rem)`; `lg`, `clamp(1.5rem, 3vw, 6rem)`.
- `as`: `div` by default; also `section`, `main`, `article`, `header`, `footer`, `nav` and `aside`.
- `id`, `ariaLabel` and `class`: identity, accessible name and customization. Requires the `default` snippet.

With a 16px root, `4k` allows up to 3840 CSS pixels. It always respects the parent's width and centers on larger screens; `full` lets it take all the available space. For reading or forms use a smaller limit, or nest a container with `gutter="none"`. The component neither clips the content nor prevents its children from scrolling.

You can override `--ui-container-max-width` and `--ui-container-gutter` from a class of the container itself. The types `UIContainerSize`, `UIContainerGutter` and `UIContainerTag` are exported from `@meekojs/ui`. The public site uses Container in its structure and documents its API at `/container`.

### Basic controls

| Component     | API                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UIButton`    | Route (`to`, `params`, `search`), link (`href`, `target`, `rel`, `download`) or button (`type`, `disabled`, `pressed`); see [UIButton](#uibutton-route-link-or-button). Accepts `variant`, `color`, `size`, `radius`, `width`, `elevation`, `class`, `click` event and `default` snippet. By default `button`, `solid`, `primary`, `md` and radius `md`.                                                                                       |
| `UIInput`     | Text model with `model`. Props: `id`, `name`, `type`, `placeholder`, `required`, `disabled`, `invalid`, `describedBy`, `variant`, `color`, `size`, `radius` and `class`; see [Field look](#field-look). Accepted types: `text`, `email`, `password`, `search`, `url`, `tel`, `number`, `date`, `datetime-local`, `time` and `month`. By default it uses `text` and an empty value; see [Numbers, times and months](#numbers-times-and-months). |
| `UIDateRange` | Two native dates with `model:from` and `model:to`, shortcuts (`presets`, `today`), `min`, `max`, `maxDays` and a `change` event with a valid range; see [Date range](#date-range-uidaterange).                                                                                                                                                                                                                                                 |
| `UIField`     | Requires `id`, `label` and the `default(id, describedBy)` snippet. Optional props: `description`, `error`, `required`, `class`. The error takes priority over the description and is announced with `role="alert"`.                                                                                                                                                                                                                            |

It also includes `UIApp` and `UIModal` for [modals](#modals), `UITable` for [tables](#tables), `UICard` for [cards](#cards), and the navigation and label components below.

### Numbers, times and months

`UIInput` accepts `type="number"`, `"time"` and `"month"`, besides `date` and `datetime-local`. `min`, `max`, `step` and `inputmode` are the native attributes and reach the `<input>` as they are.

```html
<UIInput
	type="number"
	name="quantity"
	min="0"
	step="0.5"
	inputmode="decimal"
	model="quantity"
/>
<UIInput
	type="time"
	name="start"
	step="900"
	model="start"
/>
<UIInput
	type="month"
	name="period"
	min="2026-01"
	model="period"
/>
```

- **The model is text.** Also with `number`, the model is a `Signal<string>` with the text of the control (`'42'`, `'09:30'`, `'2026-11'`), as the `model` of a native `<input>`: an empty or half-typed field (`-`, `1e`) has no number, and a `number` would lose it. Convert it where you use it (`Number(quantity.value)`, or a `v.transform` in the schema of `useForm`); empty is `''`.
- **Look.** The figures of `number`, `time`, `month`, `date` and `datetime-local` have the same width (`tabular-nums`) and, in WebKit, the value of a date or a time aligns to the start. The pickers and the step buttons are the browser ones, with the `color-scheme` of the theme.

### Field look

`UIInput` is the `inputTheme` recipe of `@meekojs/ui/theme`, on the shared catalog: `variant` is the treatment (`outline`, `surface`, `soft` or `ghost`, only the bottom line) and `color`, the semantic color (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` or `danger`) of the background and the text. `size` goes from `xs` to `xl` on the `--ui-control-*` tokens and `radius`, from `none` to `full`. Without them it is the field of always: `outline`, `neutral`, `md` and radius `md`.

```html
<UIInput
	name="q"
	type="search"
	variant="soft"
	color="primary"
	size="lg"
	radius="full"
	model="query"
/>
```

- **Border and error.** Whatever its color, the border is the one of the controls (`--ui-color-control-border`, with a 3:1 contrast), and `invalid` turns it to the danger one.
- **Size.** Each `size` is as tall as its `--ui-control-height-*` token, like a `UIButton` of the same size: `xs` and `sm` also take the text of that button (12px and 14px, in `--ui-input-font-size-xs` and `-sm`) and a thinner vertical padding; from `md` up the text is `--ui-input-font-size`. With a touch pointer (`pointer: coarse`) all three are 16px, so iOS does not zoom in when the field is focused, and the field grows past `--ui-control-height-*` as much as that line needs. `size` is the variant, not the native attribute: it no longer reaches the `<input>`, so set a width in characters with a class (`class="w-48"` or `class="max-w-[20ch]"`).
- **Per application.** `ui.defaults.input` accepts `variant`, `color`, `size`, `radius` and `class`; the prop of the instance wins.
- **From the previous API.** The `appearance` prop is gone: its keys are props (`bind:appearance="{ variant: 'soft' }"` is `variant="soft"`), and `color` now takes the seven colors. `<UIInput size="20">` no longer sets the native width: use a class.
- **Types.** `UIInputVariant`, `UIInputColor`, `UIInputSize` and `UIInputRadius` are imported from `@meekojs/ui/runtime`; `InputThemeProps`, from `@meekojs/ui/theme`.

### Date range: UIDateRange

`UIDateRange` groups two native `<input type="date">`, “From” and “To”, in a named `<fieldset>`, with shortcuts and the validation of the range: what a filter page builds by hand with two `UIInput type="date"`.

```html
<script lang="ts">
	import type { UIDateRangeValue } from '@meekojs/ui/runtime'

	const from = signal('')
	const to = signal('')
	function load(range: UIDateRangeValue) {
		// Only a complete and valid range arrives.
	}
</script>

<template>
	<UIDateRange
		label="Period"
		model:from="from"
		model:to="to"
		fromName="from"
		toName="to"
		today="2026-11-24"
		min="2020-01-01"
		bind:maxDays="366"
		on:change="load"
	/>
</template>
```

- **Models.** `model:from` and `model:to`, two `Signal<string>` with `YYYY-MM-DD` or `''`, like the `model` of `UIInput type="date"`. They follow what the user types, also an invalid or half range, so the field never undoes an edit. They also accept `bind:from` and `on:update:from`.
- **`change`.** It receives `{ from, to }` only when the user (typing or with a shortcut) leaves a complete, valid range different from the last one in place, whether that is the last one emitted or one the parent wrote. A reversed range, one too long, out of bounds or with a half-typed date does not emit it: load the data on `change`, not by watching the models.
- **Shortcuts.** `presets` is a list of `{ label, range(today) }`, where `today` is `YYYY-MM-DD` and `range` returns `{ from, to }`. By default: “Today”, “7 days” (today and the six before), “This month” (from the 1st to today) and “Last month” (all of it; in January, December of the year before), with the texts `dateRange.today`, `last7Days`, `thisMonth` and `previousMonth`. `bind:presets="[]"` removes them. The one that matches the range has `aria-pressed="true"`; they are `type="button"` buttons in a group named `dateRange.presets` (“Shortcuts”).
- **“Today”, SSR and hydration.** The component never reads the clock while rendering. With `today` (pass it from the server, in the business time zone) the HTML already brings the shortcuts active and the hydration finds the same. Without `today`, the shortcuts render disabled on the server and on hydration, and turn on when mounted with the local date of the browser: there is no mismatch. Dates are computed as calendar days in UTC, independent of the time zone, with month ends and leap years.
- **Validation.** `min` and `max` (`YYYY-MM-DD`) reach both fields and are checked on each date, even while the other is missing. `maxDays` counts both ends: with `366` a whole leap year fits. An invalid range marks the culprit dates with `aria-invalid` (and the danger border), and a message with `role="alert"`, referenced by their `aria-describedby`, gives the reason: `dateRange.order`, `tooLong` (`{days}`), `beforeMin` (`{min}`) or `afterMax` (`{max}`), with the dates formatted in the language of the document. An empty date is not an error; use `required` to demand them. `invalid` marks both dates for a validation of your own, without a message.
- **Name and `UIField`.** `label` renders a visible `<legend>`; `ariaLabel` names the group without it. Inside `UIField`, pass it `bind:id="id"` and `bind:describedBy="describedBy"`: the group takes its name from the label of the field (`aria-labelledby="<id>-label"`; `UIField` gives that `id` to its `<label>`) and both dates its description. Without any of that, the group is named `dateRange.label` (“Date range”). The labels of the dates are `fromLabel` and `toLabel`, or `dateRange.from` and `dateRange.to`.
- **Forms.** `fromName`, `toName`, `form`, `required` and `disabled` (which also disables the shortcuts, as it is the one of the `<fieldset>`).
- **Look.** It is the `dateRangeTheme` recipe of `@meekojs/ui/theme`, without variants. The dates have the look of `UIInput type="date"` (`inputTheme`), and the shortcuts that of an `outline` `neutral` `sm` `UIButton` (`buttonTheme`), with the soft primary accent when pressed. Both dates share a row and stack when they do not fit. `class` reaches the `<fieldset>` and `ui`, `base`, `legend`, `presets`, `preset`, `fields`, `field`, `fieldLabel`, `input` and `error`; `ui.defaults.dateRange` takes `class` and `ui`.
- **Types.** `UIDateRangeProps`, `UIDateRangeValue`, `UIDateRangePreset` and `UIDateRangeIssue`, from `@meekojs/ui/runtime`.

### UIButton: route, link or button

`UIButton` renders the element that matches what it does, with the same appearance (that of `variant`, `color`, `size` and `radius`, plus your `class`), also on hover, on focus and with the application's link styles:

- **With `to`**, a `<MeekoLink>`: a link to a route of the application that navigates without reloading. `to` only accepts routes that exist; `params` is required on a dynamic route, with its keys, and not accepted on a static one; `search` is the query string.
- **With `href`**, an `<a>` to any URL, with `target`, `rel` and `download`. With `target="_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.
- **With neither**, a `<button>` with `type` (`button` by default, so it never submits a form without being asked to) and `disabled`.
- **Toggle with text.** Since `1.11`, `pressed` makes the `<button>` a toggle, as in `UIIconButton`: it renders `aria-pressed` (`"true"` or `"false"`) and the active look of its `variant`. Without `pressed` it has no `aria-pressed`, and on a link or a route it is a type error: `<UIButton variant="outline" bind:pressed="paid.value" on:click="() => (paid.value = !paid.value)">Paid</UIButton>`.

```html
<UIButton
	to="/users/[id]"
	bind:params="{ id: user.id }"
	bind:search="{ tab: 'actividad' }"
>
	Profile
</UIButton>
<UIButton
	href="https://github.com/meekojs/meeko"
	target="_blank"
	variant="outline"
	color="neutral"
>
	GitHub
</UIButton>
<UIButton
	type="submit"
	bind:disabled="saving.value"
	on:click="save"
>
	Save
</UIButton>
```

- **Invalid combinations.** `to` with `href`, `type` or `disabled` on a link, `target`, `rel`, `download` or `hreflang` on a button, `resolve` without `to`, a route that does not exist and `params` that are not the route's are type errors in `meeko check` and in the editor.
- **A link cannot be disabled.** `<a>` has no native `disabled`, and emulating it with `aria-disabled` leaves the `href` navigable with the keyboard, the middle click or without JavaScript; removing the `href` takes it out of the tab order. That is why `disabled` only exists without `to` or `href`: if the action is unavailable, do not render the link, or use a disabled button.
- **Attributes.** `id`, `title`, `lang`, `tabindex`, `aria-*` and `data-*` reach the element in all three forms (`UIForwardedAttributes`: those common to `<a>` and `<button>`). A link, with `to` or with `href`, also accepts `target`, `rel`, `download` and the attributes of `<a>` itself (`UIAnchorAttributes`: `hreflang`, `ping`, `referrerpolicy`…). `on:click` receives the `MouseEvent` in all three; on a link, `event.preventDefault()` cancels the navigation.
- **Localized links.** With `to`, the `href` goes through the application's link resolvers, like `<MeekoLink>`: with `@meekojs/i18n`, `<UIButton to="/guide">` points to `/en/guide` on a page in English, `hreflang="es"` chooses another language and `bind:resolve="false"` leaves the route as it is.
- **Look.** It is the `buttonTheme` recipe of `@meekojs/ui/theme`, on the shared catalog: `variant` is the treatment (`solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` or `link`) and `color`, the semantic color (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` or `danger`); each pair paints with the steps of its scale. `size` goes from `xs` to `xl` on the `--ui-control-*` tokens, `radius` from `none` to `full`, `width` is `auto` or `full` and `elevation` adds a shadow. Without them it is `solid`, `primary`, `md` and radius `md`. `class` is merged with Tailwind Merge: a utility of yours wins over the one of the recipe that sets the same property (`class="rounded-none"` removes the radius). A `neutral` `outline` keeps the border of the controls (`--ui-color-control-border`), with a 3:1 contrast.
- **From the previous API.** `tone`, `shape` and the `primary` and `secondary` values of `variant` are gone: `variant="primary"` is `variant="solid" color="primary"` (the default look); `variant="secondary"`, `variant="surface" color="neutral"`; `variant="outline"` and `variant="ghost"`, the same with `color="neutral"`; `tone="danger"`, `color="danger"`, and `shape="pill"`, `radius="full"`. The `appearance` prop is gone: its keys are props.
- **Types.** `UIButtonProps`, `UILinkProps`, `UIRouteTarget`, `UIForwardedAttributes`, `UIAnchorAttributes`, `UIActionAppearance` and the values of the look (`UIButtonVariant`, `UIButtonColor`, `UIButtonSize`, `UIButtonRadius`, `UIButtonWidth` and `UIButtonElevation`) are imported from `@meekojs/ui/runtime`.

### UIIconButton and UIHint

`UIIconButton` is an icon-only action with the three forms of `UIButton` (`to`, `href` or a `<button>`), its `variant` (but `link`), `color`, `size`, `radius`, `elevation`, `loading`, `disabled`, `type` and `click` event. It is square, `ghost` and `neutral` by default. `label` is required: it is its accessible name (`aria-label`) and the text of its `UITooltip`, which is not announced as a description so that it is not read twice; `tooltip="false"` removes it when the context already explains the action. The icon is `icon`, the name of an icon of the package (`UIIconName`: `close`, `menu`, `check`, `info`…) or the `d` stroke of a `<path>` on a 16 by 16 grid, or the `default` snippet, with your own `<svg aria-hidden="true">`.

```html
<UIIconButton
	label="Close"
	icon="close"
	on:click="close"
/>
<UIIconButton
	label="Pin the panel"
	variant="outline"
	bind:pressed="pinned.value"
	on:click="() => (pinned.value = !pinned.value)"
>
	<svg
		viewBox="0 0 16 16"
		aria-hidden="true"
	>
		<path d="M8 2v12" />
	</svg>
</UIIconButton>
<UIIconButton
	label="Settings"
	to="/settings"
	icon="menu"
/>
```

`UIHint` is an ⓘ with a help text in a tooltip, to place next to a text or inside a heading. It takes the size and colour of the text around it (`em`), is reachable with the keyboard and opens the help with the pointer, with the focus and when pressed, also on touch screens. It is a `<button>` named by `label` (by default the `hint.label` text of the messages, "More information") and described by the help (`aria-describedby`). The help is `text` or the `default` snippet; `placement` says where it opens (`top` by default).

```html
<h2>Revenue <UIHint text="Amount collected, before taxes and refunds." /></h2>
<p>
	Gross margin
	<UIHint
		label="What the margin is"
		placement="right"
	>
		Revenue minus the
		<em>direct costs</em>
	</UIHint>
</p>
```

- **Phrasing content.** Both render only a button or a link and a `<span>` with `popover`, so they fit inside `<p>`, `<h2>` or `<label>` without breaking hydration.
- **Toggles.** `pressed` only exists on a `<button>`: it renders `aria-pressed` and the active look. A link with `pressed` is a type error.
- **Disabled.** A `<button disabled>` takes no focus and some browsers give it no pointer events, so its tooltip may not open: if the reason matters, explain it outside the button.
- **Defaults.** `ui.defaults.iconButton` accepts `variant`, `color`, `size`, `radius`, `class` and the `base`, `icon` and `tooltip` slots; `ui.defaults.hint`, `class` and the same slots.
- **Types.** `UIIconButtonProps`, `UIIconName`, `UIHintProps` and `HintSnippets` are imported from `@meekojs/ui/runtime`.

### Text and inline code

- `UIText` paints a text with the element of `as` (`span` by default; `p`, `h1`…`h6`, `label`, `time`, `strong`, `blockquote`, `figcaption`…) and the scale of UI. Each prop sets only its own and without it the text inherits: `size` is a step of the scale (`xs`…`6xl`, with its line height and tracking) or a role (`body`, `lead`, `heading-sm`, `heading-md`, `heading-lg`, `heading-xl`, `display`) that reads `--ui-text-<role>-size`, `-line-height` and `-tracking`; `color` is `default`, `muted` or the step 11 of a tone (`auto`, `primary`, `secondary`, `success`, `info`, `warning`, `danger`); `weight` (`normal`, `medium`, `semibold`, `bold`), `font` (`sans`, `mono`, `display`, which reads `--ui-font-display`), `align`, `wrap` (`normal`, `balance`, `pretty`) and `truncate`. The other attributes reach the element. Recipe `textTheme`; `ui.defaults.text` takes `class`.
- `UICode` is inline code, a `<code>` with the colors of the code of UI (`color="code"`, the default) or of a tone of the catalog, `variant` `soft` (the default), `outline` or `plain`, and `size` `inherit` (the default, `--ui-prose-code-size` of the text around it), `xs`, `sm` or `md`. Recipe `codeTheme`; `ui.defaults.code` takes `class`, `variant`, `color` and `size`. For a block, `UICodeBlock`.

```html
<UIText as="h2" size="heading-md" weight="semibold" wrap="balance">Products</UIText>
<UIText as="p" color="muted">Edit <UICode>meeko.config.ts</UICode> and restart the server.</UIText>
```

An application gives its scale to every text by redefining the tokens in its stylesheet, on `:root, [data-theme]` as the others:

```css
:root,
[data-theme] {
	--ui-font-display: 'Onest', var(--ui-font-sans);
	--ui-text-heading-md-size: clamp(1.5rem, 1.25rem + 0.8vw, 2.25rem);
	--ui-text-heading-md-tracking: -0.025em;
}
```

Utilities such as `text-ui-xs` or `text-ui-sm` that an application defines are unknown to the class merging of UI, which takes them for a color: in the `class` or `ui` of a UI component they remove its text color. Use the steps of UI (`text-xs`, `text-sm`…) or `text-(length:--my-token)`.

### Navigation and labels

- `UILink` gives a real `<a>` the appearance of an action, with the defaults of `ui.defaults.link`. It receives `href` (any URL) or `to` (a route of the application with typed `params` and `search`, as in `UIButton`, with client navigation and the `href` localized with `@meekojs/i18n`); one of the two, not both. With either it accepts `target`, `rel`, `download`, `hreflang` and `lang`. It shares `variant`, `color`, `size`, `radius`, `width` and `elevation` with `UIButton`, and accepts `ariaLabel`, `class`, `id`, `title`, `aria-*`, `data-*` and the `click` event. It does not simulate buttons or use artificial roles. For `target="_blank"` it adds `noopener noreferrer` if `rel` is not specified.
- `UILinkCard` is a linked surface: it requires `title` and a destination, `href` (any URL) or `to` (a route of the application with `params`, `search` and `resolve`, as in `UILink`, with client navigation and the `href` localized with `@meekojs/i18n`), with optional `description`, `class` and `default` snippet. Its look is the `linkCardTheme` recipe, with the `variant`, `color`, `radius` and `elevation` of `UICard` and its defaults, plus the pointer states; `ui.defaults.linkCard` accepts those four. It accepts `target`, `rel`, `download`, `hreflang`, `lang`, `id`, `aria-*`, `data-*` and the `click` event; `title` is the card's text, not the HTML attribute. The content must not include other links or buttons, because the whole card is a single link.
- `UITextLink` (since `1.16`) is the text link, the one of `UIProse` as a component: an `<a>` (with `href`) or a `<MeekoLink>` (with `to`, `params`, `search`, `resolve` and `match`) without the box of a control, with the accent of the surface and underlined. `color` (`auto` by default, `default`, `muted`, `inherit`, `primary`, `secondary`, `success`, `info`, `warning` or `danger`), `underline` (`always` by default, `hover` or `none`), `size` (`inherit` by default, `xs`, `sm`, `md` or `lg`) and `weight` (`inherit`, `medium` or `semibold`). An `href` that starts with `http://` or `https://` opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), with an icon and the `textLink.external` notice for screen readers (or `externalLabel`); `bind:external="false"` avoids it and `external` forces it. Icons go in the `start` and `end` snippets, or as an `<svg>` in the content, with the size of the letters. It forwards `target`, `rel`, `download`, `hreflang`, `lang`, `id`, `aria-*`, `data-*` and the `click` event. Its look is the `textLinkTheme` recipe (slots `base`, `start`, `end` and `icon`) and it takes `ui.defaults.textLink` with `color` and `underline`. For a link with the look of a button, `UILink`.
- `UIBadge` shows metadata with the `badgeTheme` recipe: `variant` (`soft` by default, `solid`, `surface` or `outline`), `color` (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` or `danger`; `neutral` by default) and `radius` (from `none` to `full`; `full` by default), with `dot`, `class`, `ui` (`base`, `dot`) and a required `default` snippet. `ui.defaults.badge` accepts `variant`, `color`, `radius`, `class` and `ui`. It keeps text semantics; it adds no announcements or interaction. `tone` and `appearance` are gone: `tone="success"` is `color="success"`, `tone="accent"` is `color="primary"`, and the keys of `appearance` are props. The values `UIBadgeVariant`, `UIBadgeColor` and `UIBadgeRadius` are imported from `@meekojs/ui/runtime`.

```html
<UILink
	to="/docs"
	variant="solid"
	color="primary"
>
	Get started
</UILink>
<UILinkCard
	to="/docs/framework"
	title="Framework"
	description="Routes, SSR and data."
/>
<UIBadge color="info">Feature</UIBadge>
```

The public site `apps/meeko` uses these actions in its home page, header and errors; `UILinkCard` makes up the documentation index and `UIBadge` the reference metadata. Its `meeko.config.ts` links the tokens to the current palette, including the neutral actions and the blue focus.

Since UI 1.8, `UIPopover`, `UISelect`, `UICombobox` and `UIThemeToggle` belong to the UI module. `MeekoPopover`, `MeekoSelect` and `MeekoThemeToggle` were deprecated in core 1.8 and are due for removal in 2.0. To replace `MeekoSelect`, use `UISelect` to choose one option or `UICombobox` for search or multiple selection; they do not share the same contract. See [Migration to 1.8](migration-1.8.md).

## Customization

[`DESIGN.md`](../../packages/ui/DESIGN.md) is the visual contract: which token to use for each thing, sizes, typography and states. The module's stylesheets load before `app/styles/main.css`. Override the CSS variables from that stylesheet of the application:

```css
:root {
	--ui-color-primary-9: #6750a4;
	--ui-color-primary-10: #503d85;
	--ui-radius-md: 0.75rem;
}

:root[data-theme='dark'] {
	--ui-color-primary-9: #7c5cff;
	--ui-color-primary-10: #8a6eff;
}
```

The dark theme uses `data-theme="dark"` on the root element.

The module also loads the global base in the `ui-base` layer: the root's [fluid scale](../../packages/ui/DESIGN.md#escala-fluida), reset, `body` with background, text and font, `color-scheme`, `::selection`, scrollbars and focus. It also serves Inter at `/_meeko-ui/fonts/`, with its `preload` and, since `1.13`, with a long-lived cache (`immutable`) because its content hash is in the name, so the application does not need to copy the font. Any rule of the application wins over that layer; `ui: { base: false }` omits it entirely.

### Classes per slot

The components are painted with Tailwind 4 classes that your application compiles together with its own in `app/styles/main.css` (see [Start in an application](ui.md#start-in-an-application)): it needs `tailwindcss` installed. They read the `--ui-*` tokens, so `ui.tokens`, the dark theme and redefining a token also change the components.

To adjust a particular component, give it your classes:

- **`class`** reaches the root element, as always. In `UITable` it reaches the `<table>`.
- **`ui`** adds classes to each part, by the name of its slot. `class` is the same as `ui.base` and goes after it. Only components with several parts have it; `UIButton`, `UILink`, `UIInput`, `UITextarea` and `UIContainer` use `class`.

```html
<UICard
	title="Plan Pro"
	class="pricing-card"
	bind:ui="{ header: 'pricing-header', title: 'pricing-title', footer: 'pricing-footer' }"
>
	…
</UICard>
<UIField
	id="email"
	label="Correo"
	bind:ui="{ label: 'form-label', error: 'form-error' }"
>
	…
</UIField>
<UIBadge
	color="success"
	dot
	bind:ui="{ dot: 'pulse' }"
>
	Publicado
</UIBadge>
```

```ts
useToast().add({ text: 'Guardado', ui: { base: 'toast-wide' } })
```

The slot names are in the JSDoc of each props type (`UICardProps`, `UIFieldProps`…), and the editor completes them. `UIThemeProps` and `UIVariantSlots`, from `@meekojs/ui/runtime`, describe the props of a component with its variants and its `ui`.

**What wins.** Your classes are merged with those of the component with Tailwind Merge, in every component: a utility of yours replaces the recipe's one that sets the same property with the same modifiers (`class="bg-amber-500"` on `UIInput` removes `bg-control`, but not `not-disabled:hover:bg-control-hover`), and the other classes stay. It holds for `class`, for each slot of `ui` and for `ui.defaults`, whose classes go before those of the instance, which win. A class that is not Tailwind's (`pricing-title`) conflicts with none and is added. A font size (`text-sm`) does not remove the recipe's line height (`leading-*`): in Tailwind 4 they add up in any order. Where the recipe keeps the line height of the parent (`text-sm/[inherit]`, such as the label of `UIField`), your `text-lg` replaces it and brings Tailwind's line height for that size; add a `leading-*` if you want another one. `mergeClasses` and `themeMergeConfig`, from `@meekojs/ui/theme`, are that same merge, for your own recipes. The styles of UI follow Tailwind's layers, because your `app/styles/main.css` compiles them together with yours (`@import 'tailwindcss';` and `@import '@meekojs/ui';`): `ui-base` (the global base, in its own stylesheet) sits right above the preflight (`base`), what is still written by hand, such as the View Transitions, goes in `components`, and the utilities of UI go in `utilities`, next to those of your application; between two conflicting utilities it is not the layer that decides but the merge, which keeps only yours. So any unlayered rule of your CSS wins over all of them, whatever its specificity, and the preflight does not remove the components' borders, padding or background. A rule on an element, such as `a { color: … }`, also wins over a UI link: scope it to your content if you do not want to change the components.

```css
/* app/styles/main.css, sin @layer */
.pricing-title {
	color: var(--ui-color-primary-text);
}
.form-error {
	font-weight: var(--ui-font-weight-semibold);
}
```

### Default classes and variants

`ui.defaults` gives every instance of a component the same classes, without repeating them on each one: this is how an application changes the density of its whole dashboard. The key is the name of the component in camelCase without the `UI` prefix (`card`, `table`, `stat`, `alert`, `descriptionList`, `modal`, `drawer`…), and every component that accepts `class` or `ui` accepts both here:

```ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: {
		defaults: {
			card: { padding: 'sm', ui: { header: 'panel-card-header' } },
			table: { density: 'compact', class: 'panel-table' },
			stat: { ui: { value: 'panel-stat-value' } },
		},
	},
})
```

- **`class` and `ui` add up.** The classes of `ui.defaults` are added to those of each instance, they do not replace them: first those of the component, then those of `ui.defaults` and last those of the instance. `class` reaches where the prop of the instance does: in `UITable`, the `<table>`. Without class merging, the cascade decides a conflict, as [What wins](#classes-per-slot) explains: an unlayered rule of your application wins over those of UI, and between two rules of yours their specificity and their order in your stylesheet decide, not the order of the classes in the attribute.
- **Variants.** A few accept a base value: `variant`, `color`, `size` and `radius` in `button`, `link`, `iconButton`, `copyButton` and `input`; `size`, `variant`, `color` and `radius` in `avatar`; `variant`, `color` and `radius` in `badge`; `variant`, `color`, `radius`, `elevation`, `padding`, `density` and `actionsWrap` in `card`; `variant`, `color`, `radius` and `elevation` in `linkCard`; `size` in `segmentedControl` and `numberInput`; `size` and `radius` in `composer`; `gap` in `fieldGroup`; `variant`, `color` and `size` in `code`; `color` and `underline` in `textLink`; `color`, `size` and `variant` in `progress`; `color` and `size` in `statusDot`; `variant`, `orientation`, `size` and `color` in `steps`, and `density` in `table`. The explicit prop of the instance always wins. In `card`, a `padding` or a `density` of the instance wins over both of `ui.defaults`, and at each level `padding` wins over `density`. The other variants have no default because they depend on each instance: the `variant` and `color` of `UIAlert` or `UIToast` say what the message is, and `layout`, `side`, `sticky`, the `size` of `UIModal` or `columns` follow the structure and the content of each page. Adjust their look with `class` and `ui`.
- **Components.** `UIButton`, `UILink`, `UIInput`, `UITextarea`, `UIContainer`, `UIProse`, `UIPopover` and `UITooltip` have no slots: they only accept `class`. `toast` only accepts `ui`, and it also applies to the notices of `useToast()`. `markdownEditor` is `UIMarkdownEditor`, from `@meekojs/ui/editor`. The `UIDefaults` type describes each component with its real slots, and the editor completes them.
- **Validation.** An unknown component, option or slot, an empty class or a variant value that does not exist make the module fail to load with an error that says what is accepted, such as `ui: unknown slot head in defaults.card.ui; its slots are base, header, title, description, actions, body, footer`.
- **Client.** The defaults travel with the JavaScript of every page, as a plain copy of the validated values: put classes there, not data.

### Migrating from the removed classes

The components used to carry `.meeko-ui-*` classes and `data-*` attributes that only served to style them, and an application could select them in its CSS. They no longer exist: a rule such as `.meeko-ui-card-title { … }` or `.meeko-ui-button[data-variant='outline'] { … }` stops applying without any error. To migrate:

1. Search your stylesheets and templates for `meeko-ui-` and for attribute selectors on UI components (`[data-variant]`, `[data-tone]`, `[data-size]`…).
2. Give the component a name of your own, with `class` or with the matching part of `ui`, following the table.
3. Change the selector of your rule to that name. If the rule depended on a variant (`[data-variant='outline']`), put the class only where you use that variant, or pass it from the same place as the prop.
4. Leave your rule without `@layer`: that way it wins over UI's.

| Removed class or attribute                                                                                                                             | Now                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.meeko-ui-button` and its `data-variant`, `data-size`, `data-shape`, `data-tone`                                                                      | `class` of `UIButton` or `UILink`; the variant, with the `variant`, `color`, `size` and `radius` props.                                                   |
| `.meeko-ui-badge`, `-badge-dot`                                                                                                                        | `UIBadge`: `class` (or `ui.base`) and `ui.dot`.                                                                                                           |
| `.meeko-ui-input`, `-textarea`                                                                                                                         | `class` of `UIInput` or `UITextarea`.                                                                                                                     |
| `.meeko-ui-field`, `-field-label`, `-field-description`, `-field-error`, `-field-meta`, `-counter`                                                     | `UIField`: `ui.base`, `ui.label`, `ui.description`, `ui.error`, `ui.meta`, `ui.counter`.                                                                  |
| `.meeko-ui-choice`, `-choice-content`, `-choice-description`, `-switch`                                                                                | `UICheckbox` or `UISwitch`: `ui.base`, `ui.content`, `ui.description`; the control, `ui.input`.                                                           |
| `.meeko-ui-radio-group`, `-radio-options` and its `data-variant`                                                                                       | `UIRadioGroup`: `ui.base`, `ui.options`, `ui.option`, `ui.legend`, `ui.input`; the `variant` prop.                                                        |
| `.meeko-ui-slider`                                                                                                                                     | `UISlider`: `ui.base` and `ui.input`.                                                                                                                     |
| `.meeko-ui-card`, `-card-header`, `-card-title`, `-card-description`, `-card-actions`, `-card-body`, `-card-footer` and `data-variant`, `data-padding` | `UICard`: `ui.base`, `ui.header`, `ui.title`, `ui.description`, `ui.actions`, `ui.body`, `ui.footer`; the `variant`, `color` and `padding` props.         |
| `.meeko-ui-link-card`, `-link-card-title`, `-link-card-description`                                                                                    | `UILinkCard`: `ui.base`, `ui.title`, `ui.description`.                                                                                                    |
| `.meeko-ui-table-scroll`, `.meeko-ui-table`, `-table-empty` and `data-layout`, `data-density`, `data-numeric`                                          | `UITable`: `ui.base` (the container), `class` or `ui.table`, `ui.empty`, `ui.headerCell`, `ui.cell`, `ui.footerCell`, `ui.bodyRow`.                       |
| `--table-border`, `--table-background`, `--table-hover`                                                                                                | A rule of your own on `ui.table`, `ui.cell` or `ui.bodyRow`.                                                                                              |
| `.meeko-ui-stat`, `-stat-value`, `-stat-detail`                                                                                                        | `UIStat`: `ui.base`, `ui.label`, `ui.value`, `ui.detail`.                                                                                                 |
| `.meeko-ui-description-list` and `data-columns`                                                                                                        | `UIDescriptionList`: `ui.base`, `ui.item`, `ui.label`, `ui.value`, `ui.code`, `ui.detail`; the `columns` prop.                                            |
| `.meeko-ui-modal`, `-modal-heading`, `-modal-body`, `-modal-footer`, `-modal-close` and `data-size`                                                    | `UIModal`: `ui.base`, `ui.heading`, `ui.title`, `ui.description`, `ui.body`, `ui.footer`, `ui.close`; the `size` prop.                                    |
| `.meeko-ui-drawer`, `-drawer-trigger`, `-drawer-panel`, `-drawer-heading`, `-drawer-body`, `-drawer-footer`, `-drawer-close` and `data-side`           | `UIDrawer`: `ui.base`, `ui.trigger`, `ui.panel`, `ui.heading`, `ui.title`, `ui.body`, `ui.footer`, `ui.close`.                                            |
| `.meeko-ui-alert`, `-alert-icon`, `-alert-content`, `-alert-title`, `-alert-description`, `-feedback-actions`, `-dismiss` and `data-tone`              | `UIAlert`: `ui.base`, `ui.icon`, `ui.content`, `ui.title`, `ui.description`, `ui.actions`, `ui.dismiss`; the `variant` and `color` props.                 |
| `.meeko-ui-toast`, `-toast-content`, `-toast-message`                                                                                                  | `UIToast` or `useToast().add()`: `ui.base`, `ui.content`, `ui.message`, `ui.actions`, `ui.dismiss`.                                                       |
| `.meeko-ui-empty`, `-empty-title`, `-empty-description`                                                                                                | `UIEmpty`: `ui.base`, `ui.title`, `ui.description`, `ui.actions`.                                                                                         |
| `.meeko-ui-skeleton`; `.meeko-ui-disclosure`, `-disclosure-body`                                                                                       | `UISkeleton`: `ui.base`, `ui.line`. `UIDisclosure`: `ui.base`, `ui.summary`, `ui.body`.                                                                   |
| `.meeko-ui-tabs`, `-tabs-list`, `-tabs-tab`, `-tabs-panel`, `-tabs-indicator`                                                                          | `UITabs`: `ui.base`, `ui.list`, `ui.tab`, `ui.panel`, `ui.indicator`.                                                                                     |
| `.meeko-ui-page`, `-page-body`, `-page-sidebar`, `-page-main`, `-page-aside`, `-page-bar`, `-page-notices`, `-skip-link`                               | `UIPage`: `ui.base`, `ui.body`, `ui.sidebar`, `ui.main`, `ui.aside`, `ui.bar`, `ui.notices`, `ui.skip`.                                                   |
| `.meeko-ui-page-header`, `-page-header-row`, `-page-header-text`, `-page-header-actions`                                                               | `UIPageHeader`: `ui.base`, `ui.row`, `ui.text`, `ui.title`, `ui.description`, `ui.actions`.                                                               |
| `.meeko-ui-container` and `data-size`, `data-gutter`                                                                                                   | `class` of `UIContainer`; the `size` and `gutter` props.                                                                                                  |
| `.meeko-ui-header`, `-header-bar`, `-header-nav`, `-header-actions`, `-header-toggle`, `-header-menu` and `data-sticky`                                | `UIHeader`: `ui.base`, `ui.bar`, `ui.nav`, `ui.link`, `ui.actions`, `ui.toggle`, `ui.menu`; the `sticky` prop.                                            |
| `.meeko-ui-footer`, `-footer-inner`, `-footer-about`, `-footer-groups`, `-footer-title`, `-footer-actions`, `-footer-legal`                            | `UIFooter`: `ui.base`, `ui.inner`, `ui.about`, `ui.groups`, `ui.title`, `ui.list`, `ui.link`, `ui.actions`, `ui.legal`.                                   |
| `.meeko-ui-nav-tree`, `-nav-group`, `-nav-group-title`, `-nav-link`, `-nav-label`, `-nav-chevron`, `-nav-empty`                                        | `UINavigationTree`: `ui.base`, `ui.group`, `ui.title`, `ui.link`, `ui.label`, `ui.chevron`, `ui.empty`.                                                   |
| `.meeko-ui-nav-tabs`, `-nav-tabs-indicator` and its `data-variant`                                                                                     | `UINavigationTabs`: `ui.base`, `ui.link`, `ui.indicator`; the `variant` prop.                                                                             |
| `.meeko-ui-breadcrumb`; `.meeko-ui-pagination`, `-pagination-count`; `.meeko-ui-page-nav`, `-page-nav-link`                                            | `UIBreadcrumb`: `ui.base`, `ui.list`, `ui.item`, `ui.link`. `UIPagination`: `ui.base`, `ui.count`, `ui.action`. `UIPageNavigation`: `ui.base`, `ui.link`. |
| `.meeko-ui-toc`, `-toc-title`, `-toc-collapsible` and `data-nested`, `data-tracking`                                                                   | `UITableOfContents`: `ui.base`, `ui.title`, `ui.list`, `ui.link`, `ui.collapsible`.                                                                       |
| `.meeko-ui-locale-switcher`; `.meeko-ui-locale-suggestion`, `-locale-suggestion-actions`                                                               | `UILocaleSwitcher`: `ui.base`, `ui.link`. `UILocaleSuggestion`: `ui.base`, `ui.message`, `ui.actions`.                                                    |
| `.meeko-ui-command`, `-command-trigger`, `-command-field`, `-command-icon`, `-command-close`, `-command-status`, `-command-list`, `-command-row`       | `UICommandPalette`: `ui.base` (the dialog), `ui.trigger`, `ui.field`, `ui.icon`, `ui.input`, `ui.close`, `ui.status`, `ui.list`, `ui.row`.                |
| `.meeko-ui-command-excerpt`; `[data-active]` on a palette row                                                                                          | A `<small>` in your `item` snippet; `[aria-selected='true']`.                                                                                             |
| `.meeko-ui-tooltip`, `-tooltip-trigger` and `data-placement`, `data-match-width`                                                                       | `class` and `triggerClass` of `UITooltip` or `UIPopover`; the `placement` and `matchWidth` props.                                                         |
| `data-clearable` of `UISelect` and `UICombobox`                                                                                                        | `UISelect` or `UICombobox`: `class` (the root), `ui.trigger`, `ui.clear` and the rest of their slots.                                                     |

The attributes that JavaScript reads are still there and you can keep using them in a selector: `data-meeko-*` (`data-meeko-popover`, `data-meeko-select-trigger`…), the `data-open` of a popover's content, the states of `UIModal` and `UIToast`, and every ARIA attribute (`aria-current`, `aria-selected`, `aria-expanded`, `aria-invalid`…).

`MeekoSelect`, `MeekoPopover` and `MeekoThemeToggle`, deprecated in the core, no longer get their look from the UI stylesheet: replace them with `UISelect` or `UICombobox`, `UIPopover` and `UIThemeToggle` ([Migration to 1.8](migration-1.8.md)).

`UICodeBlock`, `UIDiff`, the icons and the frame of `UIMarkdownEditor` also drop their classes (`.meeko-ui-code-block` and the `.meeko-ui-code-*` ones, `.meeko-ui-diff*`, `.meeko-ui-icon` and the `ui-markdown-editor-*` ones of the frame) and their styling `data-*`: customize them with `class` and `ui`. The `meeko-ui-prose` class, which dresses Markdown on any element, and the `meeko-ui-sr-only` utility stay public API, since they do not depend on Tailwind's classes; so do `data-kind` on each line of `UIDiff` and the `ui-markdown-editor` class, which the Crepe theme hangs from.

## Contextual color

A primary button has no fixed color: it has the one its surface asks for. On the page it is violet; on a `solid` card it is the color of that card's text; on a `soft` one, its own scale. Every surface declares a set of CSS variables with its colors and what is inside inherits them, so nesting does not need a rule per combination. The [interactive guide](https://ui.meekojs.com/en/colors) tests them and measures the contrast of every sample in your browser; [`DESIGN.md`](../../packages/ui/DESIGN.md#color) is the contract.

### The four levels

Every level consumes the previous one, and only the third changes from one surface to another:

1. **Sources:** the background and the text of the page (`--ui-color-surface-1` and `-12`) and step 9 of each semantic color (`--ui-color-primary-9`, `secondary`, `info`, `success`, `warning`, `danger`; plus `cyan` and `orange`, for code and the editor), once per theme (`palette.css`), and the optional Radix hues (`@meekojs/ui/hues`).
2. **Semantic:** `--ui-color-<color>-<1..12>`, `--ui-color-<color>-contrast(-hover)`, `--ui-color-bg`, `--ui-color-text`… The browser derives them from the sources (steps 1-8, 10, 11 and 12 and the contrast) and they are what `ui.tokens` overrides. Components do not read them except to declare a context.
3. **Contextual:** the page and every surface declare them and their descendants inherit them. They are the ones you read in your rules.
4. **Component:** the local _tone_ of a control (`tone-*`) and the `--ui-<component>-*` families.

### Contextual tokens

`:root`, any `[data-theme]` and every surface declare them. Tailwind exposes them with `@theme inline`, so a utility reads the value of the nearest surface and not that of the page.

| Token                                                   | Tailwind utility                                                          | For                                             | Minimum       |
| ------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------- | ------------- |
| `--ui-surface`                                          | `bg-ui-surface`                                                           | Background of the current surface               | -             |
| `--ui-foreground`                                       | `text-ui-foreground`                                                      | Text                                            | 4.5:1         |
| `--ui-foreground-muted`                                 | `text-ui-muted`                                                           | Secondary text                                  | 4.5:1         |
| `--ui-foreground-subtle`                                | `text-ui-subtle`                                                          | Icons and decoration                            | 3:1           |
| `--ui-placeholder`                                      | `placeholder:text-ui-placeholder`                                         | Placeholder, on `--ui-control`                  | 4.5:1         |
| `--ui-border`                                           | `border-ui-border`                                                        | Separators and decorative borders               | -             |
| `--ui-border-strong`                                    | `border-ui-border-strong`                                                 | Border of a form control                        | 3:1           |
| `--ui-control`, `-hover`, `-active`                     | `bg-ui-control`, `bg-ui-control-hover`, `bg-ui-control-active`            | Background of fields and neutral controls       | -             |
| `--ui-hover`, `--ui-active`, `--ui-selected`            | `bg-ui-hover`, `bg-ui-active`, `bg-ui-selected`                           | Background of neutral rows, options and items   | -             |
| `--ui-focus`                                            | `outline-ui-focus`, `ring-ui-focus/25`, `border-ui-focus`                 | Focus line, halo and border                     | 3:1           |
| `--ui-accent-1` … `-12`, `--ui-accent-contrast(-hover)` | `bg-ui-accent` (9), `-hover` (10), `text-ui-accent-text` (11)             | The accent scale: what `color="auto"` paints    | that of Radix |
| `--ui-accent-3`, `-4`, `-7`                             | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`, `border-ui-accent-border` | Soft background, hover and border of the accent | -             |
| `--ui-accent-contrast`                                  | `text-ui-accent-foreground`                                               | Text on `bg-ui-accent`                          | 4.5:1         |
| `--ui-autofill`                                         | `bg-ui-autofill`                                                          | Tint of an autofilled field                     | -             |
| `--ui-invalid`                                          | `border-ui-invalid`                                                       | Border of an invalid control (`danger`)         | 3:1           |

A page without colored surfaces looks exactly as before: in the neutral context these tokens equal the semantic ones (`--ui-foreground` is `--ui-color-text`, `--ui-accent-9` is `--ui-color-primary-9`…) and `ui.tokens` still reaches it. There is no `--ui-inverse`: an inverted box paints its background with `--ui-foreground` and its text with `--ui-surface`. Disabled is still an opacity (`--ui-opacity-disabled`), not a color.

A custom property that uses `var()` is resolved on the element that declares it, and its descendants inherit the value already computed. That is why every surface declares the whole set again, and why you must not derive a color from the context in `:root` of your stylesheet: write it at the point of use (`color-mix(in oklab, var(--ui-foreground) 10%, transparent)`) or declare the variable on every surface too.

### Tones

A _tone_ is a CSS class that declares on the element the scale its variants paint with: `--ui-tone-1` … `--ui-tone-12`, `--ui-tone-contrast` and `--ui-tone-contrast-hover`. Tailwind exposes them as `bg-tone-9`, `text-tone-contrast`, `border-tone-7`…

| Class                                                                                                        | Scale                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `tone-primary`, `tone-secondary`, `tone-neutral`, `tone-success`, `tone-info`, `tone-warning`, `tone-danger` | `--ui-color-<color>-<n>`, The color and its scale derived from its step 9, with the context |
| `tone-auto`                                                                                                  | The accent of the nearest surface (`--ui-accent-<n>`)                                       |
| `tone-<name>`                                                                                                | The 31 Radix hues, with `@meekojs/ui/hues`                                                  |
| `tone-custom`                                                                                                | A scale synthesized from `--ui-tone-source`, any CSS color                                  |

A tone is **one source** (its step 9) plus the background and the text of its context: the browser derives the rest with the same mixes as the palette (see [Brand color](#brand-color)). That is why it reacts to the surface it is on (see [Explicit colors on colored surfaces](#explicit-colors-on-colored-surfaces)).

The `color` and `variant` props already do it for you: `color` adds `tone-<color>` and `variant`, the classes of its treatment (`bg-tone-9 text-tone-contrast not-disabled:hover:bg-tone-10` in `solid`). No recipe generates a color × variant combination anymore.

### Surfaces and the `surface` prop

A surface paints `background-color: var(--ui-surface)` and `color: var(--ui-foreground)` and declares all the contextual tokens again for its content. The families derive from the tone the same element declares (`ui-surface-*`) or, split into paint and context, the element that holds them (`ui-paint-*` and `ui-context-*`, below):

| Class                                                                 | Background                                        | Foreground                                           |
| --------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------- |
| `ui-surface-solid` (`ui-context-solid`)                               | `tone-9`                                          | `tone-contrast`; the rest, mixes of it over `tone-9` |
| `ui-surface-soft`, `ui-surface-subtle` (`ui-context-soft`, `-subtle`) | `tone-3`, `tone-2`                                | `tone-12` and `tone-11`; borders `tone-6`            |
| `ui-surface-neutral`, `ui-surface-raised`                             | `--ui-color-surface`, `--ui-color-surface-raised` | The neutral context; the accent is `primary`         |
| `ui-surface`                                                          | `--ui-surface-source`                             | A solid of any color                                 |

`UICard` and `UILinkCard` (by their `variant`), `UIAlert`, `UIToast`, `UIModal`, `UIDrawer`, `UICommandPalette`, `UIPopover` (and so `UITooltip`, `UIMenu` and the lists of `UISelect` and `UICombobox`), `UILocaleSuggestion`, `UIHeader`, the sidebar bar of `UIPage`, `UITable` and `UIEmpty` are surfaces. The transparent variants (`outline`, `ghost`, `plain`, `link` and `glass`) do not create one: they consume the one around them.

The components that paint a surface accept `surface`, any CSS color. It becomes a solid surface of that color, and the text, borders and `color="auto"` of its content come from it:

```html
<UICard surface="#7c3aed" title="Pro plan">
	<UIButton color="auto">Choose</UIButton>
</UICard>
```

With `surface`, `color` and `variant` do not paint the background: `UICard`, `UILinkCard`, `UIAlert` and `UIToast` paint as their `solid` variant with the `tone-custom` tone of that color. In a container of your own, use the class and the variable:

```html
<section
	class="ui-surface p-6"
	style="--ui-surface-source: #0f766e"
>
	<UIButton color="auto">Save</UIButton>
</section>
```

For a surface in a palette color, declare its tone and its family: `class="tone-warning ui-surface-solid"` (or `-soft`, `-subtle`). With `tone-custom` and `--ui-tone-source` you get the scale of a color of your own without the surface.

**Paint and context.** `UICard`, `UILinkCard`, `UIAlert` and `UIToast` are a tone (`color`) and a surface at once, and with `color="auto"` their tone is the accent of their parent (`--ui-tone-9: var(--ui-accent-9)`). One element cannot read that accent and declare the one of its content from it (`--ui-accent-9: var(--ui-tone-contrast)`): both variables would form a cycle and the box would paint nothing. So their root only paints itself with its tone (`ui-paint-solid`, `-soft` or `-subtle`, which declare no token, so its border and its focus ring are those of the surface around it) and the elements inside it (the header, body and footer of a card; the content, icon and close button of an alert) declare the context with `ui-context-solid`, `-soft` or `-subtle`, the same declarations as `ui-surface-*`, from the `--ui-tone-*` they inherit. In a component of your own with `color`, do the same:

```html
<article bind:class="['tone-' + props.color, 'ui-paint-soft']">
	<div class="ui-context-soft p-4"><render snippet="snippets.default" /></div>
</article>
```

The other components with a surface have no `color` and keep `ui-surface-*` on their root.

### `color="auto"`

`color="auto"` is the accent of the current surface, and every component that already has `color` accepts it (`UIButton`, `UIIconButton`, `UICopyButton`, `UICard`, `UILinkCard`, `UIAlert`, `UIToast`, `UIBadge`, `UIAvatar`, `UIInput` and `UISparkline`). Its default does not change.

- On the page, on a neutral surface or in a popover it equals `primary`.
- On a solid surface it inverts: the button is the contrast color of the surface and its text is the color of its background.
- On a soft surface it uses the scale of that surface.

It is resolved on the control itself (`tone-auto` reads the `--ui-accent-*` it inherits), so changing the theme or moving the button to another surface changes its color without remounting anything.

On a card, a link card, an alert or a toast, `auto` paints the box with the accent of its parent and turns it into a surface of that color: on the page, a `primary` card; inside a primary `solid` card, an inverted card (white, written with the color of the outer one darkened a quarter so that its fields and fills read it); inside a `soft` one, the scale of that card. It nests: an `auto` card inside another one inverts again.

### Writing a component with context

A _consumer_ does not declare colors: it reads the context. A _producer_ is a surface: it declares its own. Most components are consumers.

```html
<!-- app/components/Plan.meeko: a consumer, it works on any surface -->
<script lang="ts">
	const props = defineProps<{ name: string; price: string }>()
</script>

<template>
	<article class="rounded-lg border border-ui-border p-4">
		<h3 class="text-ui-foreground">{props.name}</h3>
		<p class="text-ui-muted">{props.price}</p>
		<button
			type="button"
			class="tone-auto rounded-md bg-tone-9 px-3 py-1.5 text-tone-contrast not-disabled:hover:bg-tone-10 focus-visible:outline-2 focus-visible:outline-ui-focus focus-visible:ring-4 focus-visible:ring-ui-focus/25"
		>
			Choose
		</button>
	</article>
</template>
```

On the page the button is violet with white text; inside `<UICard variant="solid" color="danger">` it is the color of the card's text and its text is red. Not one class per theme or per surface. A summary of the rules:

- Text: `text-ui-foreground`, `text-ui-muted` (4.5:1) and `text-ui-subtle` (3:1, icons and decoration only).
- An accent: `tone-auto` with `bg-tone-9 text-tone-contrast`, or `bg-ui-accent text-ui-accent-foreground` if you do not need more steps.
- Fields and neutral controls: `bg-ui-control`, `border-ui-border-strong`, `placeholder:text-ui-placeholder`.
- Rows and options: `hover:bg-ui-hover`, `bg-ui-active`, `bg-ui-selected`.
- Focus: the line `focus-visible:outline-2 focus-visible:outline-ui-focus` (3:1) and the halo `focus-visible:ring-ui-focus/25` (the mix is computed on the element); in a field, also `border-ui-focus`. In CSS, `outline: var(--ui-focus-ring)` and `box-shadow: var(--ui-focus-halo)`.
- An invalid control: `aria-[invalid=true]:border-ui-invalid`.
- A color with a meaning of its own that is neither accent nor surface (the `danger` of a menu item, the delta of a `UIStat`, the error of a field): `tone-danger` and `text-tone-11`, `border-tone-7` or `bg-tone-3`, not `text-danger-11`. The tone is computed with the background and the text of its context (see [Explicit colors on colored surfaces](#explicit-colors-on-colored-surfaces)), so on a solid card it takes the text of that card and has its contrast; `text-danger-11` is the step of the page and does not react to the surface. Pair it with something that is not color (a sign, an arrow, a word).

A _producer_ is a surface class with its tone, and if it paints an opaque background on which other components can go, it accepts `surface`:

```html
<!-- app/components/Notice.meeko -->
<script lang="ts">
	const props = defineProps<{ color?: 'info' | 'warning' | 'danger'; surface?: string }>({ color: 'info' })
	const snippets = defineSnippets<{ default: [] }>()
</script>

<template>
	<aside
		bind:class="props.surface ? 'ui-surface' : ['ui-surface-soft', 'tone-' + props.color]"
		bind:style="props.surface ? '--ui-surface-source: ' + props.surface : undefined"
	>
		<render snippet="snippets.default" />
	</aside>
</template>
```

UI components merge their classes with Tailwind Merge: a `tone-*` replaces another, a `ui-surface-*`, `ui-paint-*` or `ui-context-*` family another of the same kind, and `ui-surface` and a tone, a family or a paint replace each other (the last one wins), so a `class` of yours with another tone replaces the one of the recipe.

### Explicit colors on colored surfaces

An explicit color (`color="danger"` or `tone-danger` on an `outline` button, a green or red `UIStat`, the error of a `UIField`) is computed with the background and the text of the context it is in: `tone-<color>` mixes its source (step 9) with the surface and leaves the text at a fixed lightness, and the surface declares its own background and text. Nothing is precomputed.

- **On the page and on neutral surfaces** the tone is its usual scale.
- **Inside a colored surface** (solid, soft or subtle) the tone takes the text, the fills and the borders from that surface (`--ui-tone-on-*`): it loses its hue (a red error inside a purple card is the color of the text of the card) but keeps its contrast. Only its solid (step 9) keeps the hue, and on a solid surface it is mixed towards the text so that its edge stands out from the surface.
- **On its own surface** (a `soft` `warning` card) the tone is painted with the palette of the page: the card is the color you gave it and what is inside reacts to it.
- **`--ui-invalid`**, the border of an invalid control, is `danger` on the page and, on a colored surface, `danger` mixed towards the text: a lighter or darker red that stands out from the surface.
- **The Radix hues** (`@meekojs/ui/hues`) keep their fixed steps on any surface; they do not react to it.

### Brand color

Each theme declares one color per role (`palette.css`): the background and the text of the page and step 9 of each semantic color. The rest is the browser's, with `color-mix()` and relative color:

- **Steps 1-8 (fills and borders):** the source mixed in OKLCH with the background, with a different share per step and per theme and the chroma raised (`--ui-tint-chroma`) so that a pale tint keeps its color.
- **Step 10 (the hover of the solid):** moves away from the text of the solid, so the text does not change when the pointer passes over it (`-contrast-hover` is equal to `-contrast`).
- **Steps 11 and 12 (text):** the source at a fixed OKLCH lightness per theme (`--ui-text-l-11`, `--ui-text-l-12`), which brings the text to 4.5:1 on the light steps of any hue.
- **`-contrast`:** `contrast-color()`, white or black.
- **Neutral:** mixes the text of the page into its background.

Changing a source changes its whole scale. That is why `ui.tokens` no longer generates anything when the configuration loads: a brand color (hex, `oklch()`, a `var(...)` or any CSS color) is step 9 and the whole scale follows it in the browser, in both themes:

```ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui'],
	ui: { tokens: { primary: '#2563eb' } },
})
```

- `primary`, `secondary`, `success`, `info`, `warning` and `danger` replace the source (`--ui-color-<color>-9`), the same in both themes; if you need a value per theme, redefine `--ui-color-<color>-9` in `:root, [data-theme='light']` and in `:root[data-theme='dark'], [data-theme='dark']`.
- `primaryHover`, `onPrimary`, `accentSoft` and `accentText` replace the derived step (10, the contrast, 3 and 11) and are written as they are in every theme.
- A `var(...)` follows your application's themes: the scale is derived from the value it has at each moment.
- A literal color that is badly written or translucent is still an error when the module loads (`ui: tokens.primary: the color must be opaque: #2563eb80`).
- There is no `pink` scale: `secondary` has its own source.

### Top layer and portals

`::backdrop` and the top-layer nodes (`popover`, `<dialog>`) are still descendants of the DOM where they are written, so they inherit the context of that place: a `UIPopover` inside a `solid` card opens with the colors of that card. There are two exceptions, because they are painted inside `UIApp` and not where they are called: `UIToast` (`useToast()`) and the programmatic modals (`useModal().confirm()`). They take the context of the application root, not that of the card they are opened from; if you need another, pass them `color` or `surface`.

### Nested themes

`data-theme="light"` and `data-theme="dark"` work on any element, not only on `<html>`: the palettes, the semantic tokens and the context of the page are declared again inside it, and `color-scheme` changes with them. A dark island inside a light application is a container with the attribute and a surface that paints:

```html
<section
	data-theme="dark"
	class="bg-ui-surface text-ui-foreground p-6"
>
	<UIButton color="auto">Save</UIButton>
</section>
```

`[data-theme]` declares everything again, so a rule of yours that redefines a token for a theme must be written `:root, [data-theme]` (and `:root[data-theme='dark'], [data-theme='dark']` for the dark one): an inner `[data-theme]` resolves the UI tokens again.

### Browser requirements

The palette and the tones use `contrast-color()`, relative color (`oklch(from …)`) and `color-mix()`. `contrast-color()` is in Chrome 147, Firefox 146 and Safari 26 (Baseline since April 2026). There is no fallback for a browser without them: the approximation with `pow()` and `--ui-surface-foreground` no longer exist. Firefox does not support `if()`, so no UI rule uses it.

### Accessibility: what is guaranteed and what is not

- **Guaranteed:** `--ui-foreground`, `--ui-foreground-muted` and `--ui-placeholder` reach 4.5:1 on their surface, and `--ui-foreground-subtle`, `--ui-border-strong` and `--ui-focus`, 3:1. The text of a color (steps 11 and 12) comes from the source at a fixed OKLCH lightness per theme and reaches 4.5:1 on the light fills of the scale, and `-contrast` is `contrast-color()`, the white or black with more contrast.
- **Measured in a real browser:** `tests/color-context.e2e.mjs` paints every surface family (the page, `ui-surface-raised`, `ui-surface-neutral`, `solid`, `soft` and `subtle` of the semantic colors and custom colors, from white to almost black), nested and sibling surfaces and `color="auto"` in `UICard`, `UILinkCard`, `UIAlert` and `UIToast`, and measures in Chromium, Firefox and WebKit, in light and dark, the effective contrast after mixes and transparencies. The [`/colors`](https://ui.meekojs.com/colors) guide shows the one of each sample.
- **How a solid surface gets there:** a solid and its contrast color are a pair of 4.6:1 at worst, so its secondary text is the same text (there is no room for a softer step) and the icons and borders mix the contrast at 75%. Fields, rows and the soft fills of the accent move away from the text where the pair is tight and approach it only on an almost black or almost white solid. The solid of `color="auto"` writes with the solid a quarter towards the opposite side (two fifths under the pointer).
- **Explicit colors:** inside a colored surface, an explicit color takes the text, the fills and the borders of that surface (see [Explicit colors on colored surfaces](#explicit-colors-on-colored-surfaces)): it loses its hue but has the contrast of the surface, and only its solid keeps it.
- **Accepted trade-offs:** the `warning` source in light is a vivid amber (`#ffc53d`) with black text: its tints are yellow, but its solid and a checked control end up at about 1.6:1 on light backgrounds (WCAG asks 3:1 of a control); a dark gold met it but gave beige tints. In dark, the source is mixed at a fixed lightness, so the fills of every color have the same lightness, and the text keeps only the chroma that fits in sRGB: everything there reaches its contrast.
- **The checked segment** of `UISegmentedControl` and `UIRadioGroup layout="segmented"` has an inner frame of `--ui-border-strong` (4.07:1 on the track at worst) besides its fill and its weight, which did not reach 1.1:1 on the track; it is the only change of color of a page without colored surfaces. Under `forced-colors` an `outline` replaces it.
- **The focus** is a solid 2px line of `--ui-focus`, measured at 3:1 on the surface around it in every context and engine (4.54:1 at worst), with a halo of the same color at 25 % outside it; on a field the border also becomes `--ui-focus`. An `auto` card, link card or alert declares no context on its root, so its own ring is the one of the surface it is on.
- **An invalid control** has the border `--ui-invalid`: red on the page and on neutral surfaces, and on a colored one `danger` mixed towards the text of the surface, a lighter or darker red that stands out from it. `aria-invalid` and the message say it besides the color.
- **Outside the guarantee:** a background with transparency, an image or a gradient behind the content do not establish a context (the text does not know what is underneath), nor does a color utility of your app (`bg-red-500`) inside a surface. Put an opaque surface under the text. An explicit color on a colored surface loses its hue (it goes back to the text of the surface) except in its solid. The tones of `@meekojs/ui/hues` do not react to the surface and are not measured on `soft` surfaces.
- **Preferences:** with `prefers-contrast: more`, `--ui-border` becomes `--ui-border-strong`. With `forced-colors: active`, the borders of fields and `outline` buttons, the focus `outline` and that of the checked segment are still there (the halo, a shadow, goes away), and checkboxes go back to the native ones of the system.
- **Disabled** is an opacity (`--ui-opacity-disabled`): WCAG exempts disabled controls.

### Migrating from the previous utilities and recipes

The migration is a breaking change: there is a single implementation. The props of the components and their defaults do not change, and a page without colored surfaces looks the same.

| Before                                                                           | After                                                                                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `text-text`                                                                      | `text-ui-foreground`                                                                                                                       |
| `text-text-soft`                                                                 | `text-ui-muted` (text), `text-ui-subtle` (icons and decoration), `placeholder:text-ui-placeholder`                                         |
| `border-border`                                                                  | `border-ui-border`                                                                                                                         |
| `border-border-strong`, `border-control-border`                                  | `border-ui-border-strong`                                                                                                                  |
| `bg-control`, `bg-control-hover`, `bg-control-active` on fields and controls     | `bg-ui-control`, `bg-ui-control-hover`, `bg-ui-control-active`                                                                             |
| `hover:bg-control-hover` on rows, options and items                              | `hover:bg-ui-hover`; active or selected, `bg-ui-active` or `bg-ui-selected`                                                                |
| `bg-surface`, `bg-surface-raised`, `bg-bg` on a component that paints a surface  | A surface class (`ui-surface-neutral`, `ui-surface-raised`…) with `bg-ui-surface text-ui-foreground`                                       |
| `bg-primary`, `bg-primary-9`, `text-primary-contrast` as an accent               | `bg-ui-accent`, `text-ui-accent-foreground`                                                                                                |
| `text-primary-text`, `text-primary-11` as an accent                              | `text-ui-accent-text`                                                                                                                      |
| `bg-primary-soft`, `bg-primary-3`, `bg-primary-soft-hover`                       | `bg-ui-accent-soft`, `bg-ui-accent-soft-hover`                                                                                             |
| `border-primary-border`, `border-primary-7`                                      | `border-ui-accent-border`                                                                                                                  |
| `outline-ring`, `outline-(color:--ui-focus-ring-color)`, `border-ring`           | `outline-ui-focus` with the halo `ring-ui-focus/25`, `border-ui-focus`                                                                     |
| `var(--ui-color-text)`, `var(--ui-color-border)`… in a component rule            | `var(--ui-foreground)`, `var(--ui-border)`…                                                                                                |
| `--ui-focus-ring`, `--ui-option-active-ring` on `:root`; `--ui-focus-ring-color` | They belong to the context: declared on every surface, they follow its `--ui-focus`; `--ui-focus-ring-color` is removed (use `--ui-focus`) |
| `--ui-color-autofill` in fields                                                  | `--ui-autofill` (`--ui-accent-2`); `--ui-color-autofill` is removed                                                                        |
| `bg-primary-9` with `color`/`variant` as color × variant compounds               | `tone-primary bg-tone-9`: the color adds its tone class and the variant, its classes                                                       |
| `colorCompoundVariants`, `hueCompoundVariants`, `AppearanceCompound`             | Removed; `appearance()` no longer returns `compoundVariants`                                                                               |
| `hues` of `@meekojs/ui/theme/hues` with its compounds                            | `{ names }`; the tones are the `tone-<name>` classes of `@meekojs/ui/hues`                                                                 |
| `pressedSolid`, `pressedSoft` and `softBorders` as matrices                      | One entry per variant with `tone-*`                                                                                                        |

The old utilities still exist in `theme.css` for your application until every component has migrated, and will be removed afterwards. The concrete values of each change are in the [`CHANGELOG`](../../packages/ui/CHANGELOG.md).

## Modals

The module installs an independent manager per application (and per SSR request). Mount a single `UIApp`, preferably in `app/app.meeko`, to keep the host during navigations. It can also go in each root layout: when navigating from one to another, the new `UIApp` takes over from the previous one and the open modals move to it, but the content of the layouts is created again. Two `UIApp` at once are an error in SSR or when nested, and a `console.error` in the browser:

```html
<template>
	<UIApp><MeekoOutlet /></UIApp>
</template>
```

Components opened by name must start with `Modal`; for example, `app/components/Modal/UserCreate.meeko` is registered as `ModalUserCreate`.

```ts
const modal = useModal()

async function createUser() {
	const user = await modal.open<User>('ModalUserCreate', { organizationId: 1 })
	if (user !== undefined) users.value = [...users.value, user]
}
```

Inside the modal component, use `UIModal` and the context of its instance:

```html
<script lang="ts">
	const props = defineProps<{ organizationId: number }>()
	const modal = useModalInstance<boolean>()
</script>

<template>
	<UIModal
		title="Create user"
		description="Confirm creation in this organization."
	>
		<p>Organization {props.organizationId}</p>
		<snippet name="footer">
			<UIButton
				variant="surface"
				color="neutral"
				on:click="() => modal.dismiss()"
			>
				Cancel
			</UIButton>
			<UIButton on:click="() => modal.close(true)">Confirm</UIButton>
		</snippet>
	</UIModal>
</template>
```

This last example returns `boolean`; whoever opens it must use `open<boolean>`. Names and props are inferred from the generated registry. The result `R` is a contract declared by the consumer and is not inferred from the component: it must match `useModalInstance<R>()`.

`open<R>()` returns `Promise<R | undefined>`. Cancel, Escape, a click on the backdrop or unmounting the host resolve with `undefined`; load errors reject the promise. `undefined` is reserved for cancellation. `useModal()` exposes `instances` as a signal of a read-only map, `dismiss(id)` and `dismissAll()`. Concurrent loads keep the opening order; a cancelled load mounts no content when it finishes. The resolvers are private.

When stacking modals, only the top one paints the dark backdrop: the intensity does not build up as more instances open. When the top one closes, the previous one gets the backdrop back; focus, Escape and interaction blocking remain native. This behavior also works when combining declarative and programmatic modals.

Opening takes 220 ms and closing 160 ms, with opacity, translation and scale. Dialogs in the back keep their DOM and state, shrink slightly and receive no interaction; on returning to the front they recover their size and focus. The component unmounts and `open()` resolves when the exit ends. The manager keeps the first result if closing is repeated. Unmounting the host or disposing of the provider immediately cancels those pending. Declarative modals can be reopened during the exit without unmounting. With reduced motion these animations do not run. The example at `/modals` opens an `lg → md → sm` stack so you can watch each layer.

Only `useModal` and `useModalInstance` are auto-imported in components and application code. For explicit imports use `@meekojs/ui/runtime`, which does not load the module's configuration tools. The public types `ModalContext`, `ModalInstanceContext` and `ModalDismissReason` require an explicit `import type`; they are not added to the globals. Call the composables during setup, before any `await`. Opening modals during SSR or without a mounted `UIApp` produces an explicit rejection.

`useModal().confirm(options)` asks for a decision with a `UIModal` of the package, without registering any component, and returns `Promise<boolean>`: `true` only with the accepting button, `false` with cancel, Escape, the backdrop or the close button. Its options are `title` (required), `description`, `confirmLabel`, `cancelLabel`, `color` (that of `UIButton` for the accepting button, `primary` by default; with `danger` the focus starts on the rejecting one), `size` (`sm`, `md` or `lg`) and `surface`. The dialog is painted by `UIApp`, not where you call `confirm()`, so it does not know which surface you were on: it inherits the context of the application (the page). To carry another one, pass `surface`, any CSS color (`modal.confirm({ title: 'Activate the plan?', surface: '#7c3aed' })`): the dialog is painted as a solid of that color, with the text that contrasts most with it, and its content takes colors derived from it. With `color: 'auto'`, the accepting button takes the accent of that surface. The `UIConfirmOptions` type is exported from `@meekojs/ui/runtime`.

`UIModal` also works without the manager with `model="opened"`, where `opened` is a boolean signal. It accepts:

| Prop                               | Behavior                                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `title`                            | Required; provides the dialog's accessible name.                                                         |
| `description`                      | Optional accessible description.                                                                         |
| `size`                             | `sm`, `md` (the default) or `lg`.                                                                        |
| `closeOnEscape`, `closeOnBackdrop` | Allow cancelling with the keyboard or the backdrop; both `true` by default.                              |
| `closeButton`, `closeLabel`        | Close button visible by default, with `modal.close` from [the texts](#texts-and-languages) as its label. |
| `class`                            | Additional classes of the dialog.                                                                        |

The `default` snippet is required and `footer` is optional. The `dismiss` event receives `escape`, `backdrop`, `button` or `native`; changing the model to `false` closes without emitting that event. If you disable the ways to cancel, provide an explicit close action. The base uses `<dialog>` and `showModal()`, with native accessible name, focus and modal layer. `components/internal/ModalInstance.meeko` is host infrastructure and is only imported explicitly: it is not part of the registry and generates no global component or prop names.

`provideModal`, the manager, the resolvers and the auxiliary types belong to the internal implementation and have no public package entry. The static plugin `app/plugins/modal.ts` imports them directly. The auxiliary types that describe public return values are still distributed in the TypeScript declarations, without becoming named exports of `runtime` or auto-imports.

## Tables

`UITable` generates the header, rows and footer from `columns` and `rows`. The row type is inferred from the props; `TableColumn<T>` checks the keys and the type of the value each formatter receives. Its types are imported explicitly from `@meekojs/ui/runtime`.

```html
<script lang="ts">
	import type { TableColumn } from '@meekojs/ui/runtime'

	interface User {
		id: number
		name: string
		age: number
	}

	const users = signal<User[]>([{ id: 1, name: 'Ana', age: 28 }])
	const columns = [
		{ key: 'name', label: 'Name', footer: 'Total' },
		{
			key: 'age',
			label: 'Edad',
			format: (value) => value.toFixed(0), // value: number
			footer: (rows) => rows.length + ' usuarios',
		},
	] satisfies TableColumn<User>[]
</script>

<template>
	<UITable
		caption="Users"
		bind:columns="columns"
		bind:rows="users.value"
		rowKey="id"
		layout="grid"
		gridColumns="minmax(180px, 2fr) 120px"
	/>
</template>
```

| Prop          | Behavior                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `rows`        | Array of rows; accepts read-only arrays. Required.                                                                                             |
| `columns`     | Array of `TableColumn<T>`, required. Each column defines `key`, `label`, and optionally `format(value, row)` and `footer`.                     |
| `rowKey`      | Row property whose value is `string` or `number`, or a function `(row) => string \| number`. Required and unique per row to keep its identity. |
| `layout`      | `native` by default; `grid` uses CSS subgrid and keeps the native mode if it is not available.                                                 |
| `gridColumns` | CSS column definition for grid; by default it generates one `minmax(var(--ui-table-column-min), 1fr)` column for each entry of `columns`.      |
| `caption`     | Visible title and name of the scrollable region, optional.                                                                                     |
| `hideHeader`  | Hides the header; `false` by default.                                                                                                          |
| `emptyText`   | Message when `rows` is empty; by default, `table.empty` from [the texts](#texts-and-languages).                                                |
| `class`       | Additional classes on `<table>`.                                                                                                               |

`format` returns text, a number, a boolean or an empty value (`null`/`undefined`). Without a formatter, values are converted to text and empty ones are shown as an empty string. The content is escaped like any Meeko interpolation. For objects or dates, provide a formatter. `footer` accepts the same values or a function that receives all the rows; the footer appears when some column defines it.

The snippets are optional and customize the **content** of each cell; the table keeps the tags and their accessible roles:

| Snippet          | Parameters                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `cell-<clave>`   | `row: T`, `value: T[clave]`: the value with the exact type of that column. Since Meeko `1.8`. |
| `header-<clave>` | `column: TableColumn<T>`: the header of that column. Since Meeko `1.8`.                       |
| `header`         | `column: TableColumn<T>`                                                                      |
| `cell`           | `row: T`, `column: TableColumn<T>`, `value: T[keyof T]`, `index: number`                      |
| `footer`         | `column: TableColumn<T>`, `rows: readonly T[]`; forces the footer to appear.                  |
| `empty`          | No parameters; replaces `emptyText`.                                                          |
| `caption`        | No parameters; replaces `caption` and also gives the name of the scrollable region.           |

Each key of the row has its own snippets, `cell-<clave>` and `header-<clave>`. A key the row does not have (`name="cell-email"` with rows without `email`) is a type error, as are extra `params`. In each cell `cell-<clave>` wins, then `cell` and finally the column's `format`; in the header, `header-<clave>`, then `header` and finally `label`.

```html
<UITable
	bind:columns="columns"
	bind:rows="projects.value"
	rowKey="id"
>
	<!-- value is string: the type of Project['status']. -->
	<snippet
		name="cell-status"
		params="row, value"
	>
		<UIBadge bind:color="value === 'Publicado' ? 'success' : 'neutral'">{value}</UIBadge>
	</snippet>
	<snippet
		name="header-name"
		params="column"
	>
		<abbr title="Project name">{column.label}</abbr>
	</snippet>
</UITable>
```

The generic `cell` snippet still works for all the columns at once:

```html
<UITable
	bind:columns="columns"
	bind:rows="users.value"
	rowKey="id"
>
	<snippet
		name="cell"
		params="row, column, value"
	>
		<strong if:when="column.key === 'name'">{row.name}</strong>
		<span if:when="column.key !== 'name'">{String(value)}</span>
	</snippet>
</UITable>
```

The `cell` snippet replaces the formatter and receives the original value. Its value is the union of the row's field types; for a value with the type of its column use `cell-<clave>`, `row.age` or that column's `format`. Per-column snippets require `@meekojs/meeko` `1.8` or later. Do not write `<tr>` or `<td>` in these snippets.

The container supports focus and horizontal scrolling with the keyboard. `class` reaches the `<table>`; the other parts are customized with the `ui` prop: `base` (the container that scrolls), `table`, `caption`, `section`, `row`, `bodyRow`, `headerCell`, `cell`, `footerCell` and `empty` (see [Classes per slot](#classes-per-slot)). Define the columns with `gridColumns`. The `/tables` guide shows both layouts, formatters, calculated footers, custom cells and the empty state.

## Cards

`UICard` composes a header, a body and a footer with the look of the `cardTheme` recipe of `@meekojs/ui/theme`. The body is the `default` snippet, required; `header` and `footer` are optional.

```html
<UICard
	title="Project details"
	description="Information shared with your team."
	variant="soft"
	color="primary"
>
	<p>Card content.</p>
	<snippet name="footer">
		<UIButton on:click="save">Save</UIButton>
	</snippet>
</UICard>
```

| Prop                  | Behavior                                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `variant`             | `surface` by default, `outline`, `soft`, `subtle`, `solid`, `glass` or `plain`.                           |
| `color`               | `neutral` by default, `primary`, `secondary`, `success`, `info`, `warning` or `danger`.                   |
| `radius`              | From `none` to `full`; `lg` by default.                                                                   |
| `elevation`           | Shadow, from `none` to `2xl`; none without it.                                                            |
| `padding` / `density` | `none`, `sm`, `md` (default) or `lg`; `density` (`compact`, `normal`, `comfortable`) gives it if missing. |
| `title`               | Optional title, rendered as `<h2>` and accessible name of the section.                                    |
| `description`         | Optional text under the title.                                                                            |
| `headingId`           | `id` of the title, which receives `tabindex="-1"` so code can move focus to it.                           |
| `actionsWrap`         | Where the actions go: `inline` by default, `below` or `auto`.                                             |
| `class`               | Additional classes on the section, merged with Tailwind Merge: they win over the utility of the recipe.   |

Other attributes, such as `id` or `aria-label`, reach the `<section>`. The `actions` snippet goes next to the title, and a `UITable` alone in the body reaches the edge of the card, which frames it.

`actionsWrap` decides where those actions go. With `inline`, the default, they take a column next to the title and the description; with `below` they always go underneath, in a row of their own; with `auto` they stay beside the title while they fit and move under it when the card's header is narrower than `24rem`, the theme's `card-narrow` container size. `auto` looks at the width of the card through a container query on its header, not at the window, so a narrow card on a wide screen also moves them down. It is pure CSS: the server HTML already has its final shape and nothing jumps on hydration. The DOM order does not change (title, description and actions), and neither do the focus and reading orders. With `auto`, the header adds no intrinsic width to the card, which takes its width from its container or its body. `ui.defaults.card.actionsWrap` sets the value for the whole application, and the prop of the instance wins over it.

```html
<UICard
	title="Orders"
	description="The last 30 days."
	actionsWrap="auto"
>
	<snippet name="actions">
		<UIButton variant="surface" color="neutral">Export</UIButton>
		<UIButton>New order</UIButton>
	</snippet>
	<p>Card content.</p>
</UICard>
```

- **Look.** `variant` is the treatment and `color`, the semantic color; each pair paints the `<section>` with the steps of its scale, from the shared catalog, as in `UIButton`, but without the pointer states: a card is not a control. `surface` is a surface with a border; `outline`, only the border; `soft` and `subtle`, a faint background with no visible border; `solid`, the full color and its contrast text; `glass`, the alpha gray (`bg-gray-a3`, `border-gray-a6`) with a backdrop blur, and `plain` paints no background, border or color. All of them have the same border, transparent where it does not show, so they do not change size. A `neutral` card reads the semantic tokens (`--ui-color-surface`, `--ui-color-border`, `--ui-color-text`, `--ui-color-text-soft` and, in `soft`, `--ui-color-control-hover`), so it follows `ui.tokens`. `radius` goes from `none` to `full` (`lg` by default) and `elevation` adds a theme shadow (`shadow-md` reads `--ui-shadow-md`). `class` is merged with Tailwind Merge: `class="rounded-none shadow-xl"` wins over the recipe. `--card-padding` lets you adjust the inner spacing through a class. `ui.defaults.card` accepts `variant`, `color`, `radius`, `elevation`, `padding`, `density` and `actionsWrap`.
- **From the previous API.** Without `variant` or `color` the card looks as before. The removed values are type errors and `ui.defaults` errors:

| Before                                                      | Now                                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `variant="outline"` (the default look)                      | No `variant` (`surface`). `outline` is now only the border, without a background.                                         |
| `variant="soft"`                                            | `variant="soft"`, the same.                                                                                               |
| `variant="solid"`                                           | `variant="solid" color="primary"`; without `color` it is `neutral`.                                                       |
| `variant="elevated"`                                        | `elevation="md"`; the background is `--ui-color-surface` instead of `--ui-color-surface-raised`.                          |
| `bind:appearance="{ variant, color, radius, elevation }"`   | The same keys as props: `variant="glass" color="primary" radius="xl"`.                                                    |
| `cardAppearance`, `CardAppearance` from `@meekojs/ui/theme` | `cardTheme` and `CardThemeProps`.                                                                                         |
| —                                                           | New types `UICardVariant`, `UICardColor`, `UICardRadius`, `UICardElevation` and `UICardPadding` in `@meekojs/ui/runtime`. |
| `--ui-card-shadow`                                          | `elevation` or a `shadow-*` class.                                                                                        |
| `ui.defaults.card.variant: 'elevated'`                      | `ui.defaults.card.elevation: 'md'`.                                                                                       |

The `header` snippet entirely replaces `title` and `description`; provide a heading at the right level for your page if you use it. The footer only appears when you supply `footer`. Without a title, description or header snippet, the `<header>` is not generated. The container keeps its section semantics and adds no button behavior: use links and buttons in its content for actions. The `/cards` guide shows the variants and the composition.

## Markdown editor

`<UIMarkdownEditor>` edits Markdown with [Crepe](https://milkdown.dev) and a code mode. It lives in its own module, `@meekojs/ui/editor`, because Crepe weighs 347 KB of gzipped JS: Meeko's component registry generates an `import()` for each component, and inside the main module it would be a chunk of every site.

```sh
pnpm add @milkdown/crepe @milkdown/kit @codemirror/language @codemirror/view @codemirror/lang-javascript @codemirror/lang-html @codemirror/lang-css @codemirror/lang-json @lezer/highlight
```

```ts
// meeko.config.ts
export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/ui/editor'],
})
```

```html
<UIMarkdownEditor
	label="Content"
	model="markdown"
	model:mode="mode"
/>
```

They are optional dependencies of `@meekojs/ui`: an application without the module does not install them. Crepe's JavaScript loads with `import()` in the browser, when the component mounts, and never enters the server bundle. Until then, the server's HTML renders a placeholder with the final height.

| Prop          | Type      | Purpose                                                                    |
| ------------- | --------- | -------------------------------------------------------------------------- |
| `label`       | `string`  | Visible label and accessible name. Required.                               |
| `id`          | `string`  | `id` of the text area of the code mode.                                    |
| `readonly`    | `boolean` | It can be read and selected, but not changed.                              |
| `disabled`    | `boolean` | Like `readonly`, and it also looks disabled.                               |
| `describedBy` | `string`  | `id` of the text that describes it.                                        |
| `placeholder` | `string`  | Text of the empty document, if you do not want the one from `ui.messages`. |
| `class`       | `string`  | Class of the root.                                                         |

- **Models:** `model` is the text and `model:mode`, `'visual'` or `'code'`. If the parent writes another text, the editor starts over with it.
- **Snippet:** `tools` goes in the bar, between the label and the switcher.
- **Height:** `--ui-markdown-editor-height`. The content scrolls inside.
- **Texts:** `ui.messages.<idioma>.markdownEditor`, including those of Crepe's menus.

### Block-based saving

Crepe serializes a document in its own format, so saving its output would rewrite tables and blank lines nobody touched. That is why the model only changes with a real edit, and then keeps the bytes of the original outside the edited blocks:

- Without editing, `model` remains the received text, byte for byte. Typing and undoing, or pressing Enter without typing, also leaves it so.
- An edited block comes out of Crepe. A list is a single block: changing a word in a long list rewrites all of it.
- CRLF line breaks become LF only if the document is edited.
- The frontmatter never reaches Crepe: it is kept as it is.
- The event waits for a pause in typing, and fires earlier on leaving the editor, before a click on "save" reads the model.
- If a document does not match its serialization block by block, it opens in code mode with a notice. No document in `docs/` needs it.

Code blocks keep their `meta` (` ```ts bad `), also when copied. Pasted images are ignored: with no destination, they would be saved as a `blob:` address of the tab. There is no LaTeX or image block.

`splitMarkdownSource` and `createMarkdownSplicer` are exported from `@meekojs/ui/editor`, without Crepe, for anyone who needs them separately.

## Development

From the root of the monorepo:

```sh
pnpm build
pnpm -F @meekojs/ui run check
pnpm dev:ui
```

The sources of the module's application are organized like this:

```text
src/
  app/
    components/
      App/
        Index.meeko
        internal/
          ModalInstance.meeko
      Modal/
        Index.meeko
        theme.ts
        types.ts
    composables/
      useModal.ts
    plugins/
      modal.ts
    utils/
      modal-dialog.ts
    styles/
      main.css
      tokens.css
  index.ts
  module.ts
  runtime.ts
```

The UI build generates ESM, TypeScript declarations and the components with their adjacent declarations in `dist/app/components`. The module registers the static plugin `dist/app/plugins/modal.js` and links its private alias `virtual:meeko-ui-components` to the component registry Meeko generates for the consumer; UI writes no plugin in `.meeko/generated`. UI does not publish a precompiled stylesheet: it exports its CSS entry, `src/app/styles/main.css`, which the application compiles with its own Tailwind 4 by importing it after `@import 'tailwindcss'`. Its `@source` rules take the classes from the components, the variants and the recipes, from `src/` in the workspace and from `dist/` in the published package. The module registers `@tailwindcss/vite`, which steps aside if the application already registers one, and in development each edit recompiles the stylesheet through HMR. Consumers do not need to generate files inside `node_modules`.

More information in the [UI guide](ui.md) and on the [public Meeko UI site](https://ui.meekojs.com), with installation, customization, API and interactive examples. In the monorepo it starts with `pnpm dev:ui`.

## UIPopover

Content in the browser's top layer (the `popover` API), anchored to its trigger with _CSS anchor positioning_:

```html
<script lang="ts">
	const open = signal(false)
</script>
<template>
	<UIPopover
		placement="bottom-start"
		bind:offset="8"
		model="open"
		role="menu"
		on:toggle="(event) => console.log(event.open)"
	>
		<snippet name="trigger">Options ▾</snippet>
		<button
			role="menuitem"
			on:click="rename"
		>
			Rename
		</button>
		<button
			role="menuitem"
			on:click="duplicate"
		>
			Duplicate
		</button>
		<button
			role="menuitem"
			on:click="remove"
		>
			Delete
		</button>
	</UIPopover>
</template>
```

Meeko renders a `<button>` with `popovertarget`, `aria-expanded`, `aria-controls` and `aria-haspopup` (depending on `role`), whose content is the `trigger` snippet, and the loose content inside an element with `popover` and `data-meeko-popover`. The button looks like a control and elements with `role="menuitem"`, like a menu option: `triggerClass`, `class` or any rule of your CSS replace them. With `popovertarget`, the button opens and closes the content even before hydration.

| Prop                    | Default          | What it does                                                                                                                            |
| ----------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                  | `"auto"`         | `"auto"` closes on a press outside and with `Esc`; `"manual"` only from the trigger, `Esc` or the model; `"hint"` is a tooltip (below). |
| `placement`             | `"bottom-start"` | `top`, `bottom`, `left` or `right`, with `-start` or `-end` to align it with an edge of the trigger.                                    |
| `offset`                | `0`              | Distance in pixels from the trigger.                                                                                                    |
| `role`                  | —                | `"menu"`, `"dialog"` or `"tooltip"` (the default with `mode="hint"`): the ARIA pattern of the content.                                  |
| `label`                 | —                | `aria-label` of the content; without it, a menu or a dialog is named by the trigger (`aria-labelledby`).                                |
| `class`, `triggerClass` | —                | Classes of the content and of the button.                                                                                               |
| `triggerId`             | `useId`          | `id` of the trigger; with a custom trigger, the `id` it carries.                                                                        |
| `matchWidth`            | `false`          | The content measures at least as much as the trigger (`anchor-size(width)`).                                                            |
| `delay`, `closeDelay`   | `300`, `150`     | With `mode="hint"`, milliseconds before opening and closing with the pointer.                                                           |

`model` (the default model) is the opening signal: assigning it opens or closes the content, and the user changes it on opening or closing. `on:toggle` emits `{ open }` (type `PopoverToggleEvent`) on each change. A `ref:` receives `show()`, `hide()` and `toggle()`.

**Keyboard and focus.**

- `Esc` closes and returns focus to the trigger. A press outside closes a `mode="auto"` without moving focus.
- With `role="menu"`, the content follows the menu pattern: `Enter`, `Space` or `↓` on the trigger open the menu with focus on the first `menuitem` (`↑`, on the last); the arrows move it (wrapping around), `Home` and `End` go to the ends and the first letters search for an element. Elements with `disabled` or `aria-disabled="true"` are skipped. Choosing a `role="menuitem"` closes the menu and returns focus; a `menuitemcheckbox` or `menuitemradio` leaves it open. `Tab` closes the menu. Mark the elements with `role="menuitem"`: Meeko does not change the role of its content.
- With `role="dialog"`, focus enters the first control (or the element with `autofocus`) on opening.

**Tooltip.** `mode="hint"` uses `popover="hint"`: it opens when the pointer hovers (after `delay`) or when the trigger gets focus, stays open while the pointer is over it or over the content, closes with `Esc` or on losing focus, and never takes focus. The trigger carries `aria-describedby` with the content, which is `role="tooltip"`. On touch it is not reliable: depending on the browser, it appears on a tap, only while pressed, or not at all, so do not put anything essential in it.

An enabled `<button>` or a link with `href` also carries `interestfor`: where the browser has Interest Invokers (Chromium 142 or later; not yet Firefox or Safari, as of November 2026), the browser itself opens and closes the tooltip, without JavaScript timers and also before hydration. In any other case `<UIPopover>` does it. `delay`, `closeDelay`, the model, `Esc`, touch and `aria-describedby` work the same on both paths, with two differences on the native one: on losing focus it closes after `closeDelay`, not at once, and a click before `delay` does not open it sooner.

```html
<UIPopover mode="hint">
	<snippet name="trigger">?</snippet>
	The code is on the back of the card.
</UIPopover>
```

**Position.** The content uses `position-anchor: auto`, `position-area` and `position-try-fallbacks: flip-block, flip-inline`, so it moves to the other side if it does not fit, without JavaScript. Those rules are Tailwind utilities in the `utilities` layer, so any unlayered rule of your CSS wins. A browser without anchor positioning opens it unanchored. Open content carries `data-open`.

**Custom trigger.** The `anchor` snippet replaces the button: it receives in `trigger` (type `PopoverTrigger`) the attributes the trigger must carry, with each attribute's name as the key, so [`bind="trigger"`](api.md) is enough. `<UIPopover>` finds the element by its `id` on mounting and adds the keyboard handling and anchoring:

```html
<UIPopover role="menu">
	<snippet
		name="anchor"
		params="trigger"
	>
		<button
			type="button"
			class="avatar"
			bind="trigger"
		>
			<img
				src="/me.png"
				alt="My account"
			/>
		</button>
	</snippet>
	<a
		role="menuitem"
		href="/perfil"
	>
		Profile
	</a>
</UIPopover>
```

With a component of your own, `<AppButton bind="trigger">` passes it those keys as props: the component must declare them (for example, `defineProps<Partial<PopoverTrigger> & { variant?: "ghost" }>()`) and put them on its `<button>`, which is the element that carries the `id`.

With `mode="hint"`, a trigger without `interestfor`, such as a `<span>` or a component that does not forward it, keeps working with the JavaScript of `<UIPopover>`. An SVG `<a>` cannot be the trigger of a tooltip: `showPopover` does not accept it as a source, and it does not open.

A trigger that is not a `<button>` (without `popovertarget`) opens the content with the model: `on:click="() => open.value = !open.value"`.

The props of `UIPopover`, with their types, defaults, snippets and events, are in [UIPopover props](#uipopover-props), in the generated reference at the end of this guide. Its public types are exported from `@meekojs/ui/runtime`.

## UIMenu

`<UIMenu>` is an action menu with the APG _Menu Button_ pattern, on top of `<UIPopover role="menu">`: the trigger carries `aria-haspopup="menu"`, `aria-expanded` and `popovertarget`, so it opens the list without JavaScript, and the list (`role="menu"`) is anchored with CSS in the top layer. The arrows move through the items and skip the disabled ones, `Home` and `End` go to the ends, a letter jumps to the item that starts with it, `Esc` closes, `Tab` leaves and the focus returns to the trigger on closing or choosing.

```html
<UIMenu
	triggerLabel="Actions"
	bind:items="[
		{ label: 'Rename', shortcut: 'F2', onSelect: rename },
		{ label: 'Settings', to: '/settings' },
		{ separator: true },
		{ label: 'Delete', color: 'danger', onSelect: remove },
	]"
	on:select="(item) => log(item.label)"
/>
```

**A panel that is not a menu.** Notifications, the user account or a set of filters hold controls, links or text, not a list of actions: they do not belong in `UIMenu`, whose `role="menu"` makes every element a `menuitem` and takes away navigation with `Tab`. Use `<UIPopover role="dialog" label="Notifications">` with the trigger you want (for example a `UIIconButton` in the `anchor` snippet): the focus moves into the panel, `Tab` goes through its controls and `Esc` closes it and gives the focus back.

Each entry of `items` (`UIMenuEntry`) is an action (`UIMenuAction`: a `<button role="menuitem">` with `onSelect`), a link (`UIMenuLink`: an `<a role="menuitem">` with `href`, or with typed `to`, `params` and `search`, which navigates with `<MeekoLink>`) or a separator (`{ separator: true }`, with `role="separator"`). An item also takes `value`, `color` (`neutral` by default or `danger`, which replaces `tone: 'danger'`), `disabled` (still visible, with `aria-disabled`, and not choosable), `icon` (a 16 by 16 SVG path) and `shortcut` (a reminder after the text; the application implements the shortcut). The `select` event receives the chosen item, after its `onSelect`.

Without `triggerLabel` or a `trigger` snippet, the trigger is an icon-only button with three dots, for a row menu, named with `menu.trigger` of the messages (“Más acciones”, “More actions”) unless `ariaLabel` is given. The snippets are `trigger` (content of the button), `anchor` (a custom trigger, as in `UIPopover`), `item` (inside of each item of `items`) and `default` (custom items with `role="menuitem"` after those of `items`). The list only paints phrasing content, so the component is valid inside a `<p>`.

| Prop           | Type                     | Description                                                                                           |
| -------------- | ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `items`        | `readonly UIMenuEntry[]` | Items and separators, in order.                                                                       |
| `triggerLabel` | `string`                 | Text of the trigger, followed by a chevron.                                                           |
| `ariaLabel`    | `string`                 | Accessible name of the trigger; on the icon-only one, “More actions” by default.                      |
| `label`        | `string`                 | `aria-label` of the list. Without it, the menu is named by its trigger.                               |
| `variant`      | `UIButtonVariant`        | Treatment of the trigger, that of `UIButton`: `"surface"` by default, `"ghost"` on the icon-only one. |
| `color`        | `UIButtonColor`          | Color of the trigger; `"neutral"` by default.                                                         |
| `size`         | `UIButtonSize`           | Size of the trigger; `"md"` by default.                                                               |
| `disabled`     | `boolean`                | Disables the trigger.                                                                                 |
| `placement`    | `PopoverPlacement`       | Where it opens; `"bottom-start"` by default.                                                          |
| `offset`       | `number`                 | Distance in pixels from the trigger; `4` by default.                                                  |
| `triggerId`    | `string`                 | `id` of the trigger; by default, one from `useId`.                                                    |
| `class`        | `string`                 | Classes of the list; same as `ui.base`.                                                               |
| `ui`           | object                   | Classes per slot: `base`, `trigger`, `chevron`, `item`, `icon`, `label`, `shortcut` and `separator`.  |

The default model (`model="open"`) is whether it is open. `ui.defaults.menu` takes `class` and `ui`. The types `UIMenuProps`, `UIMenuEntry`, `UIMenuItem`, `UIMenuAction`, `UIMenuLink`, `UIMenuSeparator` and `MenuSnippets` are exported from `@meekojs/ui/runtime`.

## UISelect

A button that opens a list of its own (`role="listbox"`) on top of `<UIPopover>`, with the select-only combobox pattern: it looks and behaves the same in every browser, with the UI tokens, and an `<input type="hidden">` sends its value with the `<form>`. It shares the list, the keyboard and the `data-meeko-select-*` markup with [`UICombobox`](#uicombobox), which adds search, filtering on a server and multiple selection; `multiple`, `searchable`, `filter` and `max` on `UISelect` are a type error that says so.

```html
<UISelect
	id="owner"
	name="owner"
	by="id"
	labelBy="name"
	groupBy="team"
	placeholder="Assign a person"
	clearable
	model="owner"
	bind:options="members"
>
	<snippet
		name="option"
		params="member, state"
	>
		{member.name}
		<small if:when="state.disabled">Unavailable</small>
	</snippet>
	<snippet
		name="value"
		params="member"
	>
		{member.name} · {member.team}
	</snippet>
	<snippet
		name="group"
		params="team"
	>
		{team} team
	</snippet>
</UISelect>
```

It accepts `options`, `by`, `labelBy`, `disabledBy`, `groupBy`, `placeholder`, `name`, `required`, `disabled`, `clearable`, `clearLabel`, `field`, `id`, `label`, `describedBy`, `invalid`, `class`, `listClass`, `placement`, `offset` and `ui`; it emits `change`. The snippets are `option` (`[option, state]`, with `selected` and `disabled`), `value` (`[option]`, how the value looks in the trigger) and `group` (`[name]`, the heading of a group), and they paint the same in every browser. The model is the whole option or `null` (`SelectModel<T>`).

- **Trigger.** A `<button role="combobox">` with `aria-haspopup="listbox"`, `aria-expanded`, `aria-controls` and `aria-activedescendant`, with the look of a field and an arrow that turns while the list is open. It shows the `value` snippet, or the label of the chosen option, or the `placeholder`. A `<label for>` names it by its `id`; a click on that label activates the button and opens the list.
- **List.** A `role="listbox"` of `role="option"` with `aria-selected` and `aria-disabled`, grouped in `role="group"` with `groupBy`. The chosen option is bold and carries a mark at its end. It opens where `placement` says (`bottom-start` by default, and on the other side if it does not fit), `offset` pixels away (4 by default), is at least as wide as the trigger and enters with an animation that respects `prefers-reduced-motion`.
- **Keyboard.** That of [`UICombobox`](#uicombobox) without search, with the focus always on the trigger. `↓`, `↑`, `Enter` or `Space` open the list on the chosen option (or the first); `Home` and `End` open at one end, and a letter opens and searches. With the list open, the arrows, `Home`, `End`, `PageUp` and `PageDown` move the active option, without wrapping and skipping the disabled ones; typing jumps to the option that starts with that text, ignoring accents; `Enter` or `Space` choose and close; `Esc` and `Tab` close without choosing. Choosing with the mouse gives the focus back to the trigger.
- **Options on opening.** A closed list has no options in the DOM, nor in the server HTML: they are created the first time it opens and kept after it closes. The trigger opens its popover with `popovertarget` before the JavaScript arrives, and a list opened that way stays open on hydration, now with its options; while it has none it does not paint its box. Without JavaScript nothing can be chosen, but the form sends the value the page was served with. Tests that look for a `role="option"` must open the list first.
- **Nothing chosen and foreign values.** Without a value it shows the `placeholder`. A value no longer in `options` stays in the model, in the trigger and in the form. The initial value `""` of a field counts as "no value", unless an option is `""`.
- **Form.** With `name` (or `field`), an `<input type="hidden">` sends the `by` key of the option, the primitive itself or its label, and an empty text with nothing chosen; with `disabled` it sends nothing. With `required`, a form without a value is not submitted: the trigger receives focus and `aria-invalid="true"` until an option is chosen, without the browser's notice. A `reset` of the form takes the select back to the value it was mounted with and emits `change`.
- **Look.** The trigger takes the field look of `inputControlTheme`, and the rest is the `selectTheme` recipe of `@meekojs/ui/theme`. `ui` adds classes to each part: `base` (the root), `trigger`, `value`, `placeholder`, `chevron` (the arrow), `list` (the `role="listbox"`), `group`, `groupLabel`, `option`, `indicator` (the mark of the chosen option) and `clear`. `listClass` goes on the floating box of the list, the content of the `<UIPopover>`. The options carry `data-active`, `data-selected` and `data-disabled`, and the root (`data-meeko-select`), `data-disabled`.

## UICombobox

What [`UISelect`](#uiselect) does not cover: searching, filtering on a server and choosing several options. It is the same list on top of `<UIPopover>`, with a search field as its trigger: use it if you need `searchable`, `filter`, `multiple` or `max`. `model` is the value and its type comes from `options`:

```html
<script lang="ts">
	interface User {
		id: number
		name: string
		team: string
	}
	const colors = ['Rojo', 'Verde', 'Azul']
	const color = signal<string | null>(null)
	const users = signal<User[]>([])
	const user = signal<User | null>(null)
	const tags = signal<string[]>([])
</script>
<template>
	<label for="color">Color</label>
	<UICombobox
		id="color"
		model="color"
		bind:options="colors"
		placeholder="Choose a color"
		name="color"
	/>

	<UICombobox
		model="user"
		bind:options="users.value"
		by="id"
		label="Assignee"
	>
		<snippet
			name="option"
			params="user, state"
		>
			{user.name}
			<span if:when="state.selected">✓</span>
		</snippet>
		<snippet
			name="value"
			params="user"
		>
			{user.name}
		</snippet>
	</UICombobox>

	<UICombobox
		model="tags"
		multiple
		searchable
		bind:options="colors"
		bind:max="2"
		name="tags"
	/>
</template>
```

| Prop                                        | What it does                                                                                                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `options`                                   | The options, primitives or objects. It is reactive.                                                                                                                                            |
| `multiple`                                  | The model is an array and each option toggles.                                                                                                                                                 |
| `by`                                        | How an option is compared with the value: a key (`by="id"`) or a function `(a, b) => boolean`. By default, `Object.is`.                                                                        |
| `labelBy`, `disabledBy`, `groupBy`          | The label (by default, the primitive's text or the object's `label`/`name`), whether it is disabled (by default, `disabled: true`) and the group of each option: a key or a function.          |
| `placeholder`                               | Text with no value chosen.                                                                                                                                                                     |
| `name`                                      | `name` of the `<input type="hidden">` sent with the `<form>`.                                                                                                                                  |
| `required`, `disabled`                      | As in a native control.                                                                                                                                                                        |
| `searchable`                                | The trigger is an `<input>` that filters the options.                                                                                                                                          |
| `clearable`, `clearLabel`                   | Button next to the trigger that removes the selection (`null`, or `[]` with `multiple`); `clearLabel` is its `aria-label` (by default, `select.clear` from [the texts](#texts-and-languages)). |
| `filter`                                    | Custom search, synchronous or asynchronous.                                                                                                                                                    |
| `max`                                       | With `multiple`, how many options can be chosen at most.                                                                                                                                       |
| `field`                                     | The field from `useForm`: `bind:field="form.field('color')"`.                                                                                                                                  |
| `id`, `label`, `describedBy`, `invalid`     | `id` of the trigger (for `<label for>`), its `aria-label`, `aria-describedby` and `aria-invalid`.                                                                                              |
| `class`, `listClass`, `placement`, `offset` | Classes of the root and of the list, and the position of the list.                                                                                                                             |

`on:change` emits the new value with each user choice. The snippets are `option` (`[option, state]`, with `state.selected`, `state.active` and `state.disabled`), `value` (how each chosen value looks in the trigger; without it, the labels separated by commas), `group` (the heading of a group), `empty` (no options; by default, `select.empty` from [the texts](#texts-and-languages)) and `loading` (while an asynchronous search loads).

**Types.** `meeko check` and the editor infer from the tag the type of the options (`T`) and whether it is multiple: the model of a single select is a `Signal<T | null>` and that of a multiple one, `Signal<T[]>`; `by`, `labelBy` and `groupBy` only accept keys of `T`, and the snippets' parameters have type `T`. The type `ComboboxModel<T, Multiple>` describes the value.

**ARIA and keyboard.** The trigger is a `role="combobox"` (a `<button>` or, with `searchable`, an `<input>` with `aria-autocomplete="list"`) with `aria-expanded`, `aria-controls`, `aria-haspopup="listbox"` and `aria-activedescendant`: focus never leaves it. The list is a `role="listbox"` (with `aria-multiselectable` in a multiple select) of `role="option"` with `aria-selected` and `aria-disabled`, grouped in `role="group"` with `groupBy`. An external `<label for>` names the trigger by its `id`. The ARIA combobox pattern does not define how to empty the selection, so `clearable` adds, outside the combobox, a `<button type="button">` with `aria-label` ("Quitar selección"): it enters the tab order right after the trigger, only exists while something is chosen, and activating it closes the list, emits `change` with `null` (or `[]`) and returns focus to the trigger.

**Options on opening.** A closed list has no options in the DOM, nor in the server HTML: they are created the first time it opens and kept after it closes. The trigger, the form's `<input type="hidden">`, typeahead and `aria-controls` do not need them, so a page with many long lists no longer sends and hydrates every option of every closed list. Without JavaScript the list of `UICombobox` does not open, so nothing is lost. Tests that look for a `role="option"` must open the list first.

- `↓`, `↑`, `Enter` or `Space` open the list on the chosen option (or the first); `Home` and `End` open at an end; letters open and search.
- With the list open, the arrows, `Home`, `End`, `PageUp` and `PageDown` move the active option (without wrapping around, skipping disabled ones) and scroll it into view; letters search by the start of the label, ignoring accents.
- `Enter` chooses the active option; `Space` does too, except with `searchable`, where it types a space. In a single select, choosing closes the list; in a multiple one, it toggles the option and the list stays open. `Alt+↑` chooses and closes.
- `Esc` closes without changing the value and `Tab` closes. A press outside or moving focus outside also close it.
- With the mouse, a click on an option chooses it; hovering makes it active. Pressing in the list does not take focus away from the trigger.

With `max`, as soon as `max` options are chosen the rest become `aria-disabled="true"` and `data-disabled` until one is removed.

**State attributes.** The options carry `data-active`, `data-selected` and `data-disabled`, and the root (`data-meeko-select`) carries `data-open`, `data-multiple`, `data-disabled` and `data-loading`. The list measures at least as much as the trigger (`anchor-size(width)`), has a maximum height and scrolls; your CSS replaces them:

```css
[data-meeko-select] [role='option'][data-active] {
	background: var(--hover);
}
[data-meeko-select] [role='option'][data-selected]::after {
	content: ' ✓';
}
[data-meeko-select] [data-meeko-popover] {
	max-height: 16rem;
}
```

**Search.** With `searchable`, typing filters the options whose label contains the text, ignoring case and accents ("amb" finds "Ámbar"). `filter(query, { options, signal })` replaces that filter: it returns the options to show or a promise of them to search on the server. While the promise is unresolved, the root carries `data-loading`, the list `aria-busy="true"` and the `loading` snippet is shown; a new search aborts the previous one (`signal`) and discards its response. With an empty search, `options` are shown without calling `filter`, so the search never runs on the server.

```html
<script lang="ts">
	interface City {
		code: string
		name: string
	}
	const city = signal<City | null>(null)
	const search = (query: string, { signal }: { signal: AbortSignal }): Promise<City[]> => fetch(`/api/cities?q=${encodeURIComponent(query)}`, { signal }).then((response) => response.json())
</script>
<template>
	<UICombobox
		model="city"
		bind:options="[]"
		by="code"
		searchable
		bind:filter="search"
		placeholder="Search for a city"
	>
		<snippet name="loading">Searching…</snippet>
		<snippet name="empty">No city with that name</snippet>
	</UICombobox>
</template>
```

**Forms.** With `name`, one `<input type="hidden">` per value sends the selection: an empty one in a single select with nothing chosen and none in an empty multiple one; with `disabled` it sends nothing. The value of each option is its `by` key, the primitive itself or its label. `required` prevents submitting the `<form>` without a value: the trigger receives focus and `aria-invalid="true"` until an option is chosen. With `useForm`, `model="form.fields.color"` works as in any control, and `bind:field="form.field('color')"` also gives the value, the field's `id` (for its `<label for>`), the `name`, `aria-invalid` and `aria-describedby` with the error message; `focusInvalid` moves focus to the select when validation fails. The initial value `""` of a field counts as "no value" (unless an option is `""`).

```html
<form
	on:submit="form.submit"
	novalidate
>
	<label bind:for="form.field('country').id">Country</label>
	<UICombobox
		bind:field="form.field('country')"
		bind:options="countries"
		placeholder="Choose a country"
	/>
	<p
		if:when="form.errors.value.country"
		bind:id="form.field('country').errorId"
	>
		{form.errors.value.country}
	</p>
	<button>Save</button>
</form>
```

**Long lists.** `<UICombobox>` renders all the options (in the server's HTML too). For thousands of options, use `searchable` with a `filter` that returns only the first matches; a virtual list that only renders the visible ones (`virtual`) is not available in UI `1.8`.

**Native alternative.** For a simple case, with no search or options with custom content, an HTML `<select>` with `model` remains the lightest option, without `UISelect`. In browsers that support it, `appearance: base-select` lets you style it completely and keeps the browser's keyboard, accessibility and form submission:

```css
select,
::picker(select) {
	appearance: base-select;
}
```

The props of `UICombobox`, with their types, defaults, snippets and events, are in [UICombobox props](#uicombobox-props), in the generated reference at the end of this guide. Its public types are exported from `@meekojs/ui/runtime`.

## UIThemeToggle

Since UI `1.8`, with the UI module active and `theme` in `meeko.config.ts`, `UIThemeToggle` lets you change the theme. It requires core `1.8` and uses its public API `useThemeToggle()`.

With `icons`, the button renders an icon for `light`, `dark` and `system` instead of its name, which stays in the `aria-label`: `<UIThemeToggle icons />`. A snippet with the name of the choice wins over the icon, and another theme shows its name. It is what the headers of the Meeko sites use.

```html
<UIThemeToggle>
	<snippet name="light"><IconSun /></snippet>
	<snippet name="dark"><IconMoon /></snippet>
	<snippet name="system"><IconMonitor /></snippet>
</UIThemeToggle>
<UIThemeToggle mode="select" />
<UIThemeToggle
	bind:themes="['light', 'dark']"
	bind:labels="{ light: 'Light', dark: 'Dark', system: 'System' }"
	class="toggle"
/>
```

| Prop          | Default                   | What it does                                                                                                                                                         |
| ------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`        | `"cycle"`                 | `"cycle"`: a button that moves to the next choice in the list. `"select"`: a group of radios.                                                                        |
| `themes`      | the themes and `"system"` | The choices and their order (`bind:themes="['light', 'dark']"`).                                                                                                     |
| `labels`      | those of `ui.messages`    | The name of each choice; a custom theme, with no label, is named like the theme.                                                                                     |
| `messages`    | those of `ui.messages`    | The accessible texts: `cycle(current, next)` (the button's `aria-label`), `unknown` and `group`, over [the texts](#texts-and-languages). Type `ThemeToggleMessages`. |
| `class`, `id` | —                         | Of the root `<form>`. Other attributes do not pass: wrap the tag if you need them.                                                                                   |

Each snippet (`light`, `dark`, `system` or the name of a custom theme) is the icon of that choice; without a snippet its label is rendered. `meeko check` and the editor type the snippets, `themes` and `labels` with the themes of `meeko.config.ts` (`system` only if active) and `mode` as `"cycle" | "select"`; the editor completes the tag, its props and its snippets, and its hover shows the tag's card. The type of its props is `UIThemeToggleProps`, exported from `@meekojs/ui/runtime`. It has no visual styles of its own: the button and the radios are native elements the application styles (`.toggle button`, `[role="radio"][aria-checked="true"]`, `[data-meeko-theme-option="dark"]`). To mark the chosen radio also before hydration, when the choice is unknown and there is no `aria-checked`, use `data-theme-choice`, as the icons do: `[data-theme-choice="dark"] [data-meeko-theme-option="dark"]`.

**Icons that never jump.** The component renders all the icons, each one in `<span data-meeko-theme-icon="light|dark|system|…">`, and chooses none: with `theme` active, Meeko adds to `<head>` a minimal CSS rule, only `display: none`, that hides all except the one of `data-theme-choice`. Since the `<head>` script writes that attribute before the first paint, the icon is right from the first frame in every case (with a cookie, in `"system"` without a cookie or client hint, on a prerendered page or in `static`), with no JavaScript in the component, and hydrating changes no node of the component. A list without `system` (`bind:themes="['light', 'dark']"`) shows in system mode the icon of the effective theme, according to `prefers-color-scheme`, as the script does. In `mode="select"` each radio carries its icon and all are visible.

**Accessibility.** In `mode="cycle"` it is a `<button>` whose `aria-label` states the choice and the next one, "Tema: oscuro. Cambiar a sistema", and updates with each change. When the HTML is generated without knowing the choice (without the cookie, a prerendered page), the `aria-label` is neutral, "Cambiar tema", until hydration ends: this way it neither announces something false nor causes a hydration mismatch, because hydration renders the same as the server. In `mode="select"` it is a `role="radiogroup"` with an `aria-label` ("Tema") and one `role="radio"` button per choice with `aria-checked` and the choice's name. When the HTML does not know the choice, no radio carries `aria-checked`, neither `"true"` nor `"false"`: a group with all at `"false"` would say none is checked, and checking the one of `default` would say something false to whoever chose another theme, because the prerendered page is the same for everyone. When hydration ends each radio receives its `aria-checked` only once, and the CSS with `data-theme-choice` gives the visual state earlier; with JavaScript, the arrows, `Home` and `End` move focus and the choice, with a roving `tabindex`, like a native radio group. Without JavaScript each radio is a button reached with the Tab key.

**Without JavaScript (progressive enhancement).** The component is a `<form method="post" action="/_meeko/theme">`: the `"cycle"` button sends the next choice and each radio, its own, along with the page's URL (`return`). With JavaScript, the submission is intercepted and the change is immediate, with `useTheme().set()`, without navigating. Without it, the server handles the form:

- `POST /_meeko/theme` only exists with `theme` active (other methods respond `405`).
- It only accepts `application/x-www-form-urlencoded` of up to 2 KB; `theme` must be a theme from `themes` or `"system"` (with system mode active); otherwise, `400 INVALID_THEME`, writing nothing.
- It writes the cookie as the browser runtime does (`Path=/`, one year, `SameSite=Lax`, `Secure` on HTTPS) and responds `303` to `return`, which must be a path of this origin (`/docs?tab=a`). An absolute URL, `//otro.sitio`, a backslash or control characters go back to `/`: there is never an open redirect. The next SSR document already has the new theme.
- **CSRF.** It uses neither the session nor the CSRF token (`x-meeko-csrf`, which only exists with JavaScript): it only changes the theme cookie. Like `origin: "required"` on an API route, it requires an `Origin` equal to that of the request, which after `createServerApp` is the configured `publicOrigin`; an absent or `null` `Origin`, or one from another site, responds `403 INVALID_ORIGIN` before reading the body. Browsers send `Origin` on every `POST`; a page with `Referrer-Policy: no-referrer` sends it as `null`, so there the form without JavaScript does not work (with JavaScript it does). Behind a proxy, configure the public origin, as for mutations with a session.
- **Prerender with Node.** The endpoint also exists on the server of an application whose pages are prerendered, and it writes the cookie; but the prerendered HTML is the same for everyone and, without JavaScript, does not apply the cookie (the `<head>` script does), so the page keeps showing the default theme. Without JavaScript, the change is only visible on SSR pages.
- **`static` adapter.** There is no server: the form is rendered the same (the HTML is what the prerender generated, common to all adapters) and works with JavaScript, but without it the `POST` reaches the hosting, which rejects it. It is a documented limitation; on a static site, the selector needs JavaScript.

Using `<UIThemeToggle>` without `theme` produces `MEEK111` on rendering, through `useThemeToggle()`. Conflicts with your own components named `UIThemeToggle` are resolved like those of the other components registered by modules.

**Events.** It declares no component events; the change updates the shared state of `useTheme()`. The snippets are named by choice (`light`, `dark`, `system` or a custom theme). `ThemeToggleMessages` and `ThemeToggleSnippets` remain in `@meekojs/meeko/framework`.

## Structure and navigation

Components for the frame of a site and its navigation, with native HTML and CSS: the links, the menus, the side panel and the index work without hydrating. Their default texts are in `ui.messages`, in Spanish and English. The types are imported from `@meekojs/ui/runtime`.

Every link in a list accepts `href` (any URL) or `to` (a route with typed `params` and `search`), as well as `target`, `rel`, `download`, `hreflang`, `lang` and `title`. With `to` it navigates with `<MeekoLink>`, goes through the link resolvers (with `@meekojs/i18n` it points to the language of the document or that of `hreflang`) and the active route decides `aria-current`; `match: 'prefix'` also marks its child routes and `resolve: false` leaves the `href` as it is. With `href`, the link is the current one if it matches the component's `current` prop. In both cases the link's own `current` rules: `true` marks it and `false` unmarks it.

```html
<UIPage layout="docs">
	<snippet name="header">
		<UIHeader
			bind:brand="brand"
			bind:items="items"
		>
			<snippet name="actions"><UILocaleSwitcher bind:items="locales" /></snippet>
		</UIHeader>
	</snippet>
	<snippet name="bar">
		<UIDrawer
			title="Contenidos"
			triggerLabel="Contenidos"
		>
			<UINavigationTree bind:groups="groups" />
		</UIDrawer>
	</snippet>
	<snippet name="sidebar"><UINavigationTree bind:groups="groups" /></snippet>
	<snippet name="aside"><UITableOfContents bind:entries="toc" /></snippet>
	<UITableOfContents
		bind:entries="toc"
		layout="collapsible"
	/>
	<UIPageHeader
		title="Installation"
		description="Add the package to your application."
	/>
	<UIProse
		as="article"
		bind:html="doc.html"
	/>
	<UIPageNavigation bind:next="{ label: 'Rutas', to: '/routes' }" />
	<snippet name="footer"><UIFooter bind:brand="brand" /></snippet>
</UIPage>
```

The props, models, snippets and events of each one are in the [Props reference](#props-reference), generated from their JSDoc.

- **`UIPage`** renders a single focusable `<main>` and the link to skip to it, and places `sidebar` and `aside` in columns fixed while scrolling. Below 75rem it hides `aside`, and below 54rem it hides `sidebar` and shows `bar`, where the `UIDrawer` goes. With a fixed `UIHeader`, anchors leave its height free.
- **`notices`** of `UIPage` goes under the header, with the page's width, and takes no space if its content renders nothing.
- **`UILayoutDefault`** (since `1.15`) is the shell of an application as wide as the window: `header`, a single focusable `<main>` with its skip link and `footer`, which stays at the bottom even on a short page. Unlike `UIPage`, it has no columns or maximum width: each page decides the width of its content, with `UIContainer` for example. The `header` and `footer` zones are `<div>`, with no landmark of their own: put a `UIHeader` and a `UIFooter` inside, or your own `<header>` and `<footer>`. In an application layout, the content is `<MeekoOutlet />`. `ui` adds classes to `base`, `skip`, `header`, `main` and `footer`, and `ui.defaults.layoutDefault` gives them to every instance.
- **`UILayoutDashboard`** (since `1.16`) is the shell of an admin panel: the `sidebar` zone (a `UISidebar`, a direct child of the row) at the full height of the window, a top bar over the content column and a single focusable `<main>`. The `header` snippet is the content of the bar, and the layout paints the `<header>` itself. `scroll` chooses what scrolls: `page` (the default) is the document, with a `sticky` top bar and a sidebar that sticks by itself, so the router keeps its scroll restoration; `main` makes the shell as tall as the window and only `<main>` scrolls, for tables or chats (the router then does not scroll back to the top on navigation). `width` and `gutter` are those of `UIContainer` and `flush` leaves the content at the edges and at the full height. `sidebarId` (the `id` of `<UISidebar id="…" bind:bar="false">`) paints in the top bar, only on a narrow screen, the button that opens its panel. `ui.defaults.layoutDashboard` gives classes to all its instances.
- **`UILayoutAuth`** (since `1.16`) is the shell of the access screens (sign in, sign up, password recovery, verification): a page as tall as the window with a single focusable `<main>`, with its skip link, that centers the form in a narrow column (`--ui-layout-auth-width`, 26rem by default, or `width`, the one of `UIContainer`). The snippets are `brand`, `heading`, the form as the default, `footer` and `header` (a strip on top, with no landmark of its own). `variant="card"` puts the brand, the heading and the form on the recipe of `UICard` and the page on the muted surface, with the footer outside the card. With `layout="split"` and the `aside` snippet, from `desktop` there are two full-height halves, the panel at `asideSide` (`end` by default) and stuck to the height of the window; below it, it is hidden. `align` aligns the brand, the heading and the footer. `ui.defaults.layoutAuth` gives classes to all its instances.
- **`UILayoutBlog`** (since `1.16`) is the shell of the pages of a blog or of any editorial content, an entry and also its list: a `UILayoutLanding` without `overlay` (`header`, a single focusable `<main>` with its skip link and `footer`) whose `<main>` holds a centered reading column (`width`, `md` by default, and `gutter`, those of `UIContainer`). `heading` is the heading of the content (title, date, author, cover), the default snippet is the body (a `UIProse`, or the list of entries) and `after` goes after the body, outside the `<article>` (previous and next, related, comments). `as` sets the element that wraps `heading` and the body: `article` (the default) for an entry, `div` for a list. With the `aside` snippet (a `UITableOfContents`, the author) there is a side column of width `--ui-page-aside-width`, stuck under the header, at `asideSide` (`end` by default) from the `desktop` breakpoint; below it, it is hidden, and the index is shown with a `UITableOfContents layout="collapsible"` inside `heading`. `headingSpan="full"` stretches the heading over both columns. The order of the document does not change with `asideSide`. `ui.defaults.layoutBlog` gives classes to all its instances.
- **`UILayoutChat`** (since `1.16`) is the shell of a conversation screen: it is exactly as tall as the window and does not scroll by itself. The `sidebar` zone (a `UISidebar` with the conversations, a direct child of the row), the top bar (`header`, which the layout paints), the messages zone (the default snippet, which fills the rest: a `UIMessageScroller` or an empty state goes inside) and `composer`, the box to write in, anchored at the bottom with a padding that respects `env(safe-area-inset-bottom)`. Without `embedded`, the zone is the only `<main>` with its skip link; with `embedded` it fills its parent and is a `<section>` (named by `label`), to put it inside a `UILayoutDashboard scroll="main" flush` or a panel. `width` (`md` by default) and `gutter` give the reading width of the messages and of the composer without wrapping the scroller, so its scroll bar stays at the edge of the column: the layout computes `--ui-layout-chat-margin` and the list of `UIMessageScroller` reads it through `--ui-message-scroller-padding-inline`. `sidebarId` paints, below the `sidebar` breakpoint, the button that opens the sidebar, as in `UILayoutDashboard`. `ui.defaults.layoutChat` gives classes to all its instances.
- **`UILayoutLanding`** (since `1.16`) is the shell of a landing or marketing site as wide as the window: `header`, a single focusable full-bleed `<main>` with its skip link and `footer`, which stays at the bottom even on a short page. The `<main>` has neither a maximum width nor padding: each section sets its own with `UISection`. The zones are `<div>` with no landmark of their own: put a `UIHeader` and a `UIFooter` inside, or your own `<header>` and `<footer>`. `sticky` (the default) keeps the `header` zone at the top while scrolling, and the layout itself sticks it, so it works with any header. `overlay` takes the header out of the flow and puts it, transparent and borderless, over the start of the content: without `sticky` it is `absolute` and goes away with the page; with `sticky` it is `fixed` and gets its background and border back on scroll (the `data-scrolled` attribute of the root, set on hydration; without JavaScript it stays transparent). With `overlay`, the first section reserves the height of the header with `offsetHeader` of `UISection`, and over a dark hero `<UIHeader data-theme="dark">` gives the light text. `ui.defaults.layoutLanding` gives classes to all its instances.
- **`UISection`** (since `1.16`) is the full-bleed band of a page (landing, marketing): the background goes edge to edge, the vertical padding (`padding`: `none`, `sm`, `md` by default, `lg`, `xl`) grows with the screen and the content is centered inside with the width and margin of `UIContainer` (`width`, `gutter`). It is a `<section>` (`as` picks another tag), which is a `region` landmark only if it has an accessible name: use `aria-labelledby` with the `headingId` of a `UISectionHeader`. `variant` paints the background (`plain`, `muted` or `accent`) and `surface` accepts any CSS color, as `UIHeader` does; `data-theme="dark"` makes it a dark island. `divided` draws a top line and `offsetHeader` adds `--ui-header-height` to the top padding of the first band under a `UILayoutLanding` with `overlay`. `ui.defaults.section` gives classes to all its instances.
- **`UISectionHeader`** (since `1.16`) is the heading of a block of the page, and `UIPageHeader`, the heading of the page: the first repeats, with `h2` by default (`headingLevel`), an eyebrow, five sizes (`size`) and three layouts (`layout`); the second is the only `<h1>`. In `split`, the description, the metadata and the actions form the right column from `lg`, but the order of the document is still the order of reading.
- **`UIItem`** with `type="button"` (since `1.16`) is a row that is chosen: the title is a button stretched over the row that emits `click`, and `selected` (with an optional `color`) marks it with `aria-pressed`. With `href` or `to`, `selected` sets `aria-current="true"`. The actions, the footer and the free content stay above the link or the button, so nothing interactive is nested.
- **`UIHeader`** has a fixed height, `--ui-header-height`. On narrow screens its links move to a menu with `popover`, which floats and does not move the page. A `brand` image declares `width` and `height` to reserve its space. Since `1.16`, a link accepts `icon` (or the `icon(item, menu)` snippet, which knows whether it is drawn in the menu), `gutter` chooses the side margin and the other attributes reach the `<header>`: `data-theme="dark"` makes the bar an island of the dark theme.
- **`UIFooter`** gathers the brand, columns of links (`groups`), a row of links (`items`) and the legal line. Since `1.16`, a column accepts `description`; a link, `icon` (after the text, or the `icon(item)` snippet) and `strong`; `ui.legalText` gives classes to the content of the `legal` snippet, and `gutter` and the attributes work as in `UIHeader`.
- **`UIDrawer`** is a modal `<dialog>` with `command`, `commandfor` and `closedby`: it opens, closes and returns focus without JavaScript in browsers that support them; elsewhere, it does so on hydrating. Once hydrated, it leaves with the same View Transition as `UIModal`, on its own side; when following a link it closes instantly, because the navigation already is the transition.
- **`UISidebar`** folds to a rail of icons and, below 54rem, moves into a `UIDrawer`. Since `1.16`, an item with `children` is a submenu: a native `<details>` with the bar expanded, open with `open` or when it holds the current page, and on the rail a button that opens its children in a side `UIPopover`. The `icon(item)` snippet draws the icon of each item (a `<UIIcon>` by name, for example), and `bar: false` removes the strip of narrow screens so that the panel opens from a header of your own with `model:open`.
- **`UISplitView`** (since `1.16`) is a list and the detail of what is chosen in it, on a `UICard`. From `lg` they are side by side; below it only one is shown, the one the `detail` model says, and the "Back" button of the detail returns to the list. Focus follows the pane that appears. Give it a height with `class`: the headers and the footer stay fixed and the bodies scroll.
- **`UINavigationTabs`** are links, not a `tablist`. The indicator follows the current one with anchor positioning; without it, the link marks itself. This component does not serve for panels on the same page. `layout="segmented"` gives the row the shape of a segmented `UIRadioGroup`, for filters in the URL and without an indicator, so several rows can coexist on a page. `badge` adds a counter next to the text, and the `select` event receives the click and the tab: with `event.preventDefault()`, the page filters without navigating.
- **`UIPagination`** has two modes. By default it counts what is shown and loads more (`loadMore`, or `moreLink` without JavaScript). With `pageCount` or `pageSize` it switches to the numbered mode, described in [Numbered pagination](#numbered-pagination).
- **`UITableOfContents`** paints the active entry with `scroll-target-group`, with no script, where it exists. A minimal `IntersectionObserver` keeps `aria-current="location"` in all browsers, and that is what is painted where that property does not exist. `active` hands control to the application. Use `layout="aside"` in the column and `layout="collapsible"` in the content: `UIPage` shows each one only when appropriate.
- **`UILocaleSwitcher` and `UILocaleSuggestion`** are presentation: they receive the destinations already calculated and read no routes or cookies. With fewer than two languages, the switcher renders nothing. The suggestion is written in the language it offers and the `stay` button, in the current one; the application decides when to show it, after mounting, and what it saves.
- **`UICodeBlock`** receives in `html` an already highlighted `<pre>` (Shiki with `--shiki-light` and `--shiki-dark`) and in `code` what gets copied. The copy button is the only script and stays hidden until hydration. `mode="log"` uses `role="log"`, wraps the lines and does not show the button except with `copy`.
- **`UIProse`** dresses rendered Markdown. The `meeko-ui-prose` class also works on any element, and inside it `.heading-anchor`, `.table-wrap`, `.callout`, `.code-block` and `.shiki`, the classes of a snapshot, are styled. The component handles the `button[data-copy]` buttons of that HTML. A UI component inside the text keeps its appearance: the reading styles end at it (`@scope`).
- **Standalone stylesheets.** `@meekojs/ui/styles/prose.css` and `@meekojs/ui/styles/code.css` are those same rules as files, for a document that does not receive the page's, such as an `<iframe sandbox srcdoc>`. They read `var(--ui-*)`: that document has to declare their values.
- **`UIDiff`** receives a unified diff and marks each line with `data-kind` (`add`, `remove`, `hunk`, `file`, `context`) and a text for screen readers.

### Own panels and the scrollbar gutter

The base reserves the scrollbar gutter with `scrollbar-gutter: stable`, so the page does not move when its length changes. In that strip Chromium only paints the background color of `<html>`: a `position: fixed` panel, a modal `<dialog>` and its `::backdrop` are clipped before it even when they extend with a negative `inset`, and `100vw` already leaves it out. That is why the module measures its width and writes it on `<html>` as `--ui-scrollbar-gutter` (`0px` without a scrollbar, with overlay scrollbars, on the server or without JavaScript), and updates it when the window is resized, when the zoom changes and when the scrollbar appears or disappears. `data-meeko-ui-scrollbar-gutter` tells which side it is on (`right`, or `left` in a browser that moves it to the left in a right-to-left page).

When they lock scrolling, `UIDrawer` and `useScrollLock()` give the gutter back to the window and give `<html>` that width as padding on its side: the page does not move, and the panel and the backdrop reach the edge of the window. While the lock lasts, the variable keeps the width from before. Without the measured width, as before hydration, the gutter stays reserved and `UIDrawer`, `UIModal` and `UICommandPalette` give `<html>` the color of whatever touches it. `UIModal` and `UICommandPalette` do not lock the page: its scrollbar is still there and takes that color.

An own panel only needs `useScrollLock()` while it is open: with `right: 0` or `inset-inline-end: 0` it covers the strip.

```html
<script lang="ts">
	import { useScrollLock } from '@meekojs/ui/runtime'

	const open = defineModel<boolean>({ default: false })
	const snippets = defineSnippets<{ default: [] }>()
	useScrollLock(() => open.value)
</script>

<template>
	<aside
		if:when="open.value"
		class="sheet"
	>
		<render snippet="snippets.default" />
	</aside>
</template>

<style scoped>
	.sheet {
		position: fixed;
		inset-block: 0;
		inset-inline-end: 0;
		inline-size: min(24rem, 100%);
		background: var(--ui-color-surface-raised);
	}
</style>
```

A fixed element that must not move during the lock, such as a bar with `right: 0` and content aligned to the end, can move that content aside with `padding-inline-end: var(--ui-scrollbar-gutter)` while the panel is open. Outside a lock, the gutter stays reserved and the box of a fixed element already leaves it out: do not add the variable to it.

### Numbered pagination

With `pageCount` (or `pageSize` and `total`), `UIPagination` renders the previous and the next page, the numbers with an ellipsis and, with `edges`, the first and the last. The current page goes in the `page` model.

```html
<UIPagination
	model:page="page"
	bind:total="total"
	bind:pageSize="20"
	edges
/>
<UIPagination
	bind:page="query.page"
	bind:pageCount="pages"
	bind:pageLink="(page) => ({ to: '/orders', search: { page: String(page) } })"
/>
```

- **Pages.** The first and the last, the current one with `siblings` neighbors on each side (`1` by default) and an ellipsis where a stretch is skipped; an ellipsis never hides a single page. With more pages than `2 * siblings + 5`, the list always has that length, so the buttons do not move as you go forward. With a single page the list is not rendered. A `page` out of range shows as the nearest page.
- **Count.** With `total` and `pageSize`, the `role="status"` says “11–20 of 57” (message `pagination.range`); `countText` replaces it and, without `total` or `countText`, it is not rendered.
- **Buttons or links.** Without `pageLink`, the pages are `<button type="button">` that change the model and emit `change` with the page; the current one does not emit. With `pageLink`, each page is a link (`href`, or `to` with `params` and `search`, through `<MeekoLink>`) that works without JavaScript: the URL rules, so pass the page with `bind:page`. Previous and next carry `rel="prev"` and `rel="next"`.
- **Accessible.** The current one carries `aria-current="page"`. Each page is named “Page 3” and the controls “Previous page”, “Next page”, “First page” and “Last page” (messages `pagination.page`, `previous`, `next`, `first` and `last`, in Spanish and English). The ellipsis is `aria-hidden`. At the ends, the controls are `disabled`.
- **Keyboard.** It is a list of buttons or links inside a `<nav>`: `Tab` goes through them and `Enter` or `Space` choose, with no roving focus of its own.
- **State.** `busy` marks the navigation with `aria-busy` and each page with `aria-disabled`: they keep the focus and ignore clicks. `disabled` disables every page and control.
- **Look.** `size="sm"` buttons: the current one `solid` and `primary`, and the rest `ghost` and `neutral`. New slots `list`, `item`, `page`, `control`, `icon` and `ellipsis`; the arrows flip in RTL.

## Platform and View Transitions

`UIModal`, `UIDrawer`, `UIPopover`, `UITabs`, `UIThemeToggle`, `UISelect` and `UICombobox` use `<dialog>`, `popover`, CSS anchoring, `@starting-style` and View Transitions. Older browsers work without animation, and without CSS anchoring a popover, such as the list of `UISelect`, opens unanchored.

For your own transitions, use `withViewTransition()`:

```ts
import { withViewTransition } from '@meekojs/ui/runtime'

withViewTransition(() => (section.value = 'team'), { types: ['app-section'] })
```

Above 4,000 elements in the document, before or after the change, neither these components nor `withViewTransition()` animate: the change is applied without a transition, because on such a page, on a high-density screen or a phone, each frame blocks the page for seconds.

The rules and reserved names are in [`DESIGN.md`](../../packages/ui/DESIGN.md#movimiento).

## Tabs, tooltips and palette

```html
<UITabs
	model="tab"
	label="Settings"
	bind:items="[{ value: 'account', label: 'Cuenta' }, { value: 'team', label: 'Equipo' }]"
>
	<snippet name="panel-account">Your account</snippet>
	<snippet name="panel-team">Your team</snippet>
</UITabs>

<UITooltip text="Published when saved"><snippet name="trigger">?</snippet></UITooltip>

<UICommandPalette
	model:query="query"
	bind:results="results.value"
	bind:status="status.value"
	hrefBy="url"
	labelBy="title"
	childrenBy="sections"
	on:open="preload"
/>
```

`UICommandPalette` does not search: read `query` in your code, search wherever you want (Pagefind, a server or a local list) and pass it `results` and `status`.

To open or close it from the parent, assign its `model` or call `show()` and `hide()` with a reference: `<UICommandPalette ref:palette … />` and `palette.value?.show()`.

## Forms and states

The new controls keep native HTML, the keyboard and form submission. All models bind to a signal (`model="field"`), not with `bind:model`.

Their props, models, snippets and events are in the [Props reference](#props-reference). What their types do not say:

- **`UIRadioGroup`** uses the native arrows and selection; `layout="segmented"` gives the options the shape of a segmented control.
- **`UISwitch`** has the contract of `UICheckbox`, with `role="switch"`.
- **`UIAlert`** with `color="danger"` uses `role="alert"`; with the other colors, `note`, and `status` can be chosen. `variant` and `color` replace `tone`.
- **`UIDisclosure`** is a native `<details>`: it opens with the keyboard and without JavaScript.
- **`UISkeleton`** announces loading once and respects reduced motion.
- **`UIStat`** paints `dl/dt/dd`; its `value` and `detail` snippets accept markup, such as a link. With `change`, `period`, `trend`, `href` or `to`, it is a [key figure](#uistat-as-a-key-figure-and-uisparkline).
- **`UIDescriptionList`** becomes one column on mobile; `code` renders the value in `<code>`.
- **`UIToast`** is a manual native popover that does not take focus; `variant` and `color` replace `tone`.
- **`UIProgress`** (since `1.16`) is a `role="progressbar"` with `aria-valuemin`, `aria-valuemax` and `aria-valuenow`; without `value` it is indeterminate, with `aria-busy`. With `prefers-reduced-motion` the indeterminate bar fills the track without moving. For a bar with its own color, size or treatment, or with slots, use it instead of the native `<progress>`.
- **`UIStatusDot`** (since `1.16`) is decorative (`aria-hidden`) unless it has a `label`, a text for screen readers only; `pulse` only animates under `motion-safe`.
- **`UISteps`** (since `1.16`) is an `<ol>`: the current step has `aria-current="step"` and the status of each step is also hidden text after its title (the `steps` messages of `ui.messages`); the indicators and connectors are decorative.

`UISegmentedControl` is a compact single choice with native radios, which works without JavaScript: string model; `options`, `legend` with `hideLegend` (for screen readers only) or `ariaLabel`, `size="sm"` or `"md"` (the height of a control of that size), `name`, `required` and `disabled`. When the options do not fit, it scrolls sideways without breaking them or widening the page. `ui.defaults.segmentedControl` takes `size`, and `ui`, its slots `base`, `legend`, `options`, `option` and `input`. For a compact switcher, prefer it to `UIRadioGroup layout="segmented"`, which wraps into several lines.

The prop types, `UIDensity`, `UIMessageVariant`, `UIMessageColor` (the values of `variant` and `color` of `UIAlert` and `UIToast`) and `UIToastContext` are exported from `@meekojs/ui/runtime`; `UITone` is gone. The default texts are configured in `ui.messages.<locale>.feedback` (`close`, `empty`, `loading`); there is Spanish and English.

`UIButton` adds `color="danger"` for a destructive action, `loading`, `iconOnly` and `ariaLabel`. When using only an icon, always provide `ariaLabel` or `aria-label`. `loading` keeps the text and adds the spinner; it announces `aria-busy` and `aria-disabled`, and prevents activating the action without taking its focus away. With `iconOnly`, the icon measures `--ui-icon-size`. The submit button keeps `name`, `value` and `form`.

`UIBadge` adds the colors `info`, `success` and `warning`, and `dot`. `UIInput` accepts `number`, `date`, `datetime-local`, `time` and `month`, with a model that is always text, and native attributes such as `inputmode`, `autocomplete`, `autocapitalize`, `spellcheck`, `min`, `max` and `step`. `UIField` adds `hint` and `counter` (string or number); the IDs of both are included in the `describedBy` its snippet receives.

`UICard` and `UITable` accept `density="compact" | "normal" | "comfortable"`. Card adds `padding="none" | "sm" | "md" | "lg"`, which wins over density. Table columns accept `numeric` (end alignment) and `rowHeader` (`th scope="row"`), also in the grid layout. `hideCaption` hides a table's title from view, when a heading already says it, and it still names the table.

### UIFieldGroup and UINumberInput

Since `1.16`.

**`UIFieldGroup`** groups the fields of a form. With `legend` (or the `legend` snippet) or with `disabled`, the root is a `<fieldset>`: the `<legend>` names the group for screen readers, `description` is linked with `aria-describedby` and `disabled` disables every native control inside, those of a `UIField` too. Without a legend it is a `<div>` that only lays out. The fields are the default content (each child is a cell of the grid), `columns="2"` splits them into two columns from `sm` (a child takes both with `class="sm:col-span-2"`), `gap` (`sm`, `md`, `lg`) sets the spacing, and the `footer` snippet is the final row of actions. `divided` turns the children into rows with a line between them that reach the edges of the `UICard` that contains them: use it as the body of a card with padding, with rows of `UISwitch`. It paints no surface of its own and knows nothing about the controls inside, so it works the same with `UIField` and `useForm`; to lock it while submitting, `bind:disabled="form.pending.value"`. `ui.defaults.fieldGroup` accepts `class`, `ui` (`base`, `legend`, `description`, `items`, `footer`) and `gap`.

**`UINumberInput`** is a native `<input type="number">` with a button to decrease and another to increase. Unlike the `model` of `UIInput type="number"`, which is the text of the control, its model is a `number`, or `null` if the field is empty or half-typed («-», «1e»); `min`, `max` and `step` are numbers. The buttons call `stepUp()` and `stepDown()` (which honor `min`, `max` and `step`) and fire `input` and `change` like the arrow keys, so a form and `on:change` see the same; they are out of the tab order, do not take the focus from the field with a precise pointer, are disabled at their limit and with `readonly` and `disabled`, and wait invisible until hydration. Its look is the one of `UIInput` (`variant`, `color`, `size` and `radius`; their defaults come from `ui.defaults.input`) and it works inside `UIInputGroup`. `class` goes to the `<input>` and `ui` to its slots (`base`, `input`, `stepper`, `button`). It accepts `bind:field` (a `number | null` field), `describedBy` and `invalid`, like `UIInput`; its texts are `numberInput.decrease` and `numberInput.increase` in `ui.messages`, or `decreaseLabel` and `increaseLabel`.

**`UIComposer`** (since `1.16`) is the box to write a conversation message in, the `composer` zone of `UILayoutChat`: a `<form>` that looks like a single field (the box of `UIInputGroup`, with its border and its focus ring, which only shows when the field is written in and not a button) holding the attachments (`attachments`), a native `<textarea>` with `model` (a `string`) and a bottom row with the `actions` and the send button. The field grows from `rows` (`1`) to `maxRows` (`8`) lines and then scrolls, with no manual resizing: with `field-sizing: content` where the browser knows it and, in the others, with the height the component sets as you type. `submitOn="enter"` (the default) sends with `Enter` and breaks the line with `Shift`+`Enter`; `"mod-enter"` sends with `Ctrl`/`Cmd`+`Enter`. It never sends while an IME composes, with a coarse pointer (`pointer: coarse`) `Enter` breaks the line and the button sends, and it does not send an empty text (unless `allowEmpty`, to send only attachments) nor with `disabled` or `loading`. On sending it emits `submit` with the trimmed text, empties the field (`clearOnSubmit`) and leaves it the focus; with `loading` the button becomes «Stop» and emits `stop`, and the field stays editable. With `action` the form is a native one: it emits `submit` and lets it be sent, and before hydration the button is always active. The `submit` snippet replaces the button and receives `{ loading, canSubmit }`; `footer` is a muted text outside the border, which the field takes as its description. `size` (`sm`, `md`, `lg`) and `radius` (`lg` by default) have their base value in `ui.defaults.composer`; `focus()` and `clear()` are called through `ref:`; its texts are `composer.label`, `composer.send` and `composer.stop`, or `label`, `sendLabel` and `stopLabel`.

### `useForm` fields: `bind:field`

Since `1.15`, `UIInput`, `UITextarea`, `UICheckbox`, `UISwitch`, `UIRadioGroup`, `UISegmentedControl`, `UISlider` and `UIField` (and since `1.16`, `UINumberInput`) accept `bind:field="form.field('x')"`, as `UISelect` and `UICombobox` already did. The [`useForm`](framework-api.md#field-components-formfield) field replaces the model and gives the control whatever its props do not:

| Component                                                                      | What it takes from the field                                                                                                                                  |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UIInput`, `UINumberInput`, `UITextarea`, `UICheckbox`, `UISwitch`, `UISlider` | Its signal as the value, `id`, `name`, `aria-invalid` while there is an error and `aria-describedby` with the message.                                        |
| `UIRadioGroup`, `UISegmentedControl`                                           | Its signal as the value, the `name` of the radios, their `aria-invalid` and the `aria-describedby` of the `<fieldset>`.                                       |
| `UIField`                                                                      | The control's `id`, for its `<label for>`, and the error message, with the same `${id}-error` as `form.field(x).errorId`. With `field`, `id` is not required. |

Explicit props win over the field: `id`, `name`, `invalid`, `describedBy` and `error`. Inside a `UIField`, pass the control the `describedBy` of its snippet, which joins the error with `hint` and `counter`; without it, the control only names the error message:

```html
<form
	on:submit="form.submit"
	novalidate
>
	<UIField
		bind:field="form.field('email')"
		label="Email"
		hint="We use it to sign you in."
	>
		<snippet
			name="default"
			params="id, describedBy"
		>
			<UIInput
				type="email"
				bind:field="form.field('email')"
				bind:describedBy="describedBy"
			/>
		</snippet>
	</UIField>
	<UICheckbox
		label="I accept the terms"
		bind:field="form.field('terms')"
	/>
	<UIButton type="submit">Create account</UIButton>
</form>
```

The field's type is checked: `UIInput` and `UITextarea` take a text field, `UISlider` a numeric one, `UINumberInput` a `number | null` one, the radios a text one (also a union of literals), and `UICheckbox` and `UISwitch` a boolean one, also `boolean | undefined` from an optional key, which renders unchecked. `meeko check` reports a field of another type and a `UIField` with neither `id` nor `field`. Any object shaped like `UIFormField` (exported from `@meekojs/ui/runtime`) works; `form.field` fits it.

### UIStat as a key figure and UISparkline

With `change`, `period`, `trend`, `href` or `to`, `UIStat` is a key figure (a "KPI"). Without those props it renders the same markup and the same classes as before.

```html
<UIStat
	label="Revenue"
	value="€12,400"
	bind:change="12.5"
	period="vs. the previous 30 days"
	bind:trend="[8.2, 9.1, 8.7, 10.4, 11.2, 10.9, 12.4]"
	to="/revenue"
/>
<UIStat
	label="Response time"
	value="180 ms"
	bind:change="-8"
	good="down"
/>
<UIStat
	label="Orders"
	bind:value="320"
	change="−8 orders"
	period="this month"
/>
```

- **Change.** `change` is a number, formatted with `Intl.NumberFormat` in the language of the document and with its sign: with `changeFormat="percent"` (the default) `12.5` is "+12.5%"; with `"number"`, the number as it is. It can also be a text already formatted: it is painted as it is, and its leading sign gives the direction (`-` or `−` goes down; `+` or any digit other than zero goes up; otherwise it does not change). `changeDirection` (`up`, `down` or `flat`) wins over the sign. A number that rounds to zero does not change.
- **Tone.** `good` says which direction is good: `up` by default, `down` for a response time or an error rate. The good direction has the success tone, the other one the danger tone, and a change of zero is neutral. The arrow (↑, ↓ or →) is a decorative icon; the signed figure is hidden from screen readers, which read "Up 12.5%", "Down 3%" or "No change" instead (messages `stat.up`, `stat.down` and `stat.flat`, with `{change}` without its sign). The tone is not announced: the label already says what is measured. On a colored surface (a solid, soft or subtle card) the change takes the text of that surface (it loses the green or the red, but has its contrast; see [Explicit colors on colored surfaces](#explicit-colors-on-colored-surfaces)); the same on a custom `surface`. The arrow and the sign also tell the direction.
- **Period.** `period` follows the change, in soft text: "vs. the previous 30 days".
- **Trend.** `trend` draws a `UISparkline` with an area beside the value, in the color of the change (without one, `primary`). Its accessible name sums up the series; `trendLabel` replaces it.
- **Link.** `href` (any URL) or `to` (a route with `params`, `search` and `resolve`, with `<MeekoLink>`), with `target` and `rel`, render a link of its own, "View details" (message `stat.link`) or `linkLabel`. With the default text, its accessible name adds the label of the figure (`stat.linkName`: "View details: Revenue"), because a page with several figures would have several identical "View details" in the list of links; a `linkLabel` is the name as it is. It is not the whole card: its name would be all of its content, the `value` and `detail` snippets could not hold links of their own and the text could no longer be selected.
- **Compact mode.** The `<dl>` of a key figure is a container (`container-type: inline-size`): below the `stat-narrow` container size of the theme (`--container-stat-narrow`, 20rem) the sparkline leaves the column beside the value and moves under the change, full width, and the value goes from `2xl` to `xl`. It follows the width of the figure, not that of the window, and it is pure CSS: no jumps on hydration. As a container does not give the width of its content, the figure takes `--ui-stat-intrinsic-width` (12rem) where nothing gives it a width, such as a flex row without `flex-basis`; in a grid or a block it fills its space. The width of the sparkline beside the value is `--ui-stat-trend-width` (7rem).
- **Slots.** Besides `base`, `label`, `value` and `detail`, `ui` takes `change` (the `<dd>` of the change), `delta` (arrow and figure), `icon`, `period`, `trend` (the `<dd>` of the sparkline), `action` (the `<dd>` of the link) and `link`. `color`, `direction`, `kpi` and `chart` are not props: the component sets them.

`UISparkline` draws a series (`values`) as a line, with an optional `area`, in an `<svg>` without dependencies. It takes the width of its container and the height of `--ui-sparkline-height` (2rem) with a `viewBox` of 100 by 32 and `preserveAspectRatio="none"`; the stroke is not distorted (`vector-effect: non-scaling-stroke`, of `--ui-sparkline-stroke-width`). Its size does not depend on JavaScript, so SSR does not jump. It is `role="img"` and its `aria-label` sums up the series with the format of the language: "Trend: minimum 8.2, maximum 12.4, latest 12.4" (message `sparkline.label`, or `sparkline.empty` without values); `label` replaces it and `format` (options of `Intl.NumberFormat`) formats those numbers. `color` (`primary`, `secondary`, `neutral`, `success`, `info`, `warning` or `danger`) colours the line with step 11 of its scale (`neutral`, the soft text); without it, `currentColor`. It replaces `tone`: `tone="accent"` is `color="primary"`. `min` and `max` set the vertical axis, such as `bind:min="0"`. Values that are not finite numbers are left out. When it appears, the series uncovers itself from left to right once, except with `prefers-reduced-motion`. It is an `<svg>` with `display: block`: inside a sentence, give it your own width and `display: inline-block`.

```html
<UISparkline
	bind:values="visits"
	area
	color="primary"
	bind:min="0"
/>
```

- **Defaults.** `ui.defaults.stat` takes the new slots, and `ui.defaults.sparkline` takes `class` and the slots `base`, `area` and `line`; the sparkline of `UIStat trend` gets them too.
- **Help next to the label.** `hint` draws a `UIHint` (ⓘ) after the label, with its extra class in `ui.hint`: `<UIStat label="Revenue" hint="Paid sales, before tax" … />`. The `label` snippet replaces the text of the label on screen; `label` still names the link and the sparkline.
- **Types.** `UISparklineProps`, `UISparklineColor` and `UIStatDirection` are imported from `@meekojs/ui/runtime`, as `UIStatProps`.

### Notifications from a page

The module installs one provider per application; `<UIApp>` hosts the notifications. Call it during setup and add notices from a client action. They cannot be added during SSR. There is no state shared between requests.

```html
<script lang="ts">
	import { useToast } from '@meekojs/ui/runtime'
	const toast = useToast()
</script>
<template>
	<UIButton on:click="() => toast.add({ text: 'Changes saved', color: 'success', duration: 5000 })">Save</UIButton>
</template>
```

`useToast` is auto-imported like `useModal`. `add` returns an ID for `remove(id)`; `clear()` closes all. `duration: 0` keeps the notice until it is closed. The countdown pauses with the cursor or focus inside the notice; the timers are released on unmounting. The host stacks notices without overlapping and they disappear on unmounting UIApp. `UIToast` can also be used declaratively with the `actions` snippet.

`add` accepts the props of `UIToast`: `variant` (`soft` by default, `surface`, `outline` or `solid`), `color` (the seven semantic ones or `auto`; `neutral` by default), `surface`, `duration`, `closeLabel` and `ui`. The host of `UIApp` paints the notice, not the place where you call `add()`: `color: 'auto'` resolves against the context of `UIApp` (the page, so `primary`), not against the surface it was called from. To carry a context, pass `surface`, any CSS color (`toast.add({ text: 'Plan activated', surface: '#7c3aed' })`): the notice is a solid of that color, with the text that contrasts most with it, and it wins over `variant` and `color`. A declarative `<UIToast>` is where you write it and reads the context of its place.

It enters with `@starting-style` and leaves with a View Transition of type `ui-toast-close`. If added with a `UIModal` or a `UIDrawer` open, the host returns to the top of the top layer so that it is visible, but stays inert like the rest of the page: it receives no clicks until the modal closes, and a notice with `duration` closes by itself.

## Props reference

The props, models, snippets and events of each component, generated from their JSDoc and their types: the same source as the editor. The HTML attributes that the root or the control receive (`id`, `lang`, `aria-*`…) are not listed one by one.

<!-- ui-props:start -->
<!-- Generated by `pnpm -F meeko-docs-content ui-props` from the JSDoc of @meekojs/ui: do not edit it by hand. -->

### UIAccordion props

| Prop           | Type                                               | Default | Description                                                                                                                                                                                                                                     |
| -------------- | -------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`        | `readonly UIAccordionItem[]`                       |         | Required. The sections, in order.                                                                                                                                                                                                               |
| `multiple`     | `Multiple`                                         |         | Several sections open at once; the `open` model becomes the list of the open ones. Exclusive by default.                                                                                                                                        |
| `layout`       | `divided \| card`                                  |         | Layout: `divided`, rows separated by lines, or `card`, inside a box with a border; `"divided"` by default.                                                                                                                                      |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6`                            |         | Level of the heading (`2` to `6`) that wraps the title inside the `<summary>`, so that each section appears in the list of headings. Without it the title is text: choose the level that follows the one of the section where the accordion is. |
| `class`        | `string`                                           |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                  |
| `model:open`   | `AccordionModel<Multiple>`                         | `null`  | Model: bind a signal with `model:open`.                                                                                                                                                                                                         |
| `ui`           | `{ base?, item?, summary?, title?, icon?, body? }` |         | Additional classes of each slot: `base`, `item`, `summary`, `title`, `icon`, `body`.                                                                                                                                                            |
| `attributes`   | `HTML`                                             |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                  |

Snippets: `item(item)`, `title(item)`.

### UIAlert props

| Prop          | Type                                                                              | Default | Description                                                                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant`     | `soft \| surface \| outline \| solid`                                             |         | Visual treatment: `soft`, `surface`, `outline` or `solid`; `"soft"` by default.                                                                                                                                                                                                                                                       |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`, the accent of the surface it is on; `"neutral"` by default.                                                                                                                                                                               |
| `surface`     | `string`                                                                          |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the alert is a solid of that color, with the text that contrasts with it most. It wins over `variant` and `color`, which do not paint the background. It goes in `--ui-surface-source`: the alert paints as `variant="solid"` with the `tone-custom` tone. |
| `title`       | `string`                                                                          |         | Visible title.                                                                                                                                                                                                                                                                                                                        |
| `description` | `string`                                                                          |         | Short content of the notice.                                                                                                                                                                                                                                                                                                          |
| `icon`        | `Snippet<[]>`                                                                     |         | Decorative icon snippet, without depending on a library.                                                                                                                                                                                                                                                                              |
| `dismiss`     | `boolean`                                                                         |         | Lets the notice be closed and emits `dismiss`.                                                                                                                                                                                                                                                                                        |
| `closeLabel`  | `string`                                                                          |         | Accessible name of the close button; it uses the default UI messages.                                                                                                                                                                                                                                                                 |
| `role`        | `alert \| status \| note \| none`                                                 |         | Semantics; the `danger` color uses alert and the others note by default. `none`, inside a live region that already existed.                                                                                                                                                                                                           |
| `class`       | `string`                                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                        |
| `ui`          | `{ base?, icon?, content?, title?, description?, actions?, dismiss? }`            |         | Additional classes of each slot: `base`, `icon`, `content`, `title`, `description`, `actions`, `dismiss`.                                                                                                                                                                                                                             |
| `attributes`  | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                                        |

Snippets: `default`, `icon`, `actions`. Events: `dismiss`.

### UIAspectRatio props

| Prop     | Type                                                       | Default | Description                                                                               |
| -------- | ---------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `ratio`  | `` number \| `${number}/${number}` ``                      |         | Width/height ratio, as a number (`1.5`) or as a fraction (`"16/9"`); `"16/9"` by default. |
| `radius` | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full` |         | Radius of the box, from `none` to `full`; `"none"` by default.                            |
| `class`  | `string`                                                   |         | Additional classes of the root element; the same as `ui.base`.                            |
| `ui`     | `{ base? }`                                                |         | Additional classes of each slot: `base`.                                                  |

Snippets: `default`.

### UIAttachment props

| Prop            | Type                                                                                                                 | Default | Description                                                                                                                                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`          | `string`                                                                                                             |         | Destination URL.                                                                                                                                                                                                                                    |
| `to`            | `never`                                                                                                              |         | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                            |
| `params`        | `never`                                                                                                              |         | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                             |
| `search`        | `never`                                                                                                              |         | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                      |
| `resolve`       | `boolean`                                                                                                            |         | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`. |
| `rel`           | `string`                                                                                                             |         | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                |
| `target`        | `_self \| _blank \| _parent \| _top`                                                                                 |         | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                            |
| `name`          | `string`                                                                                                             |         | Required. Name of the file, with its extension. It is the accessible name of the attachment and of its actions.                                                                                                                                     |
| `type`          | `string`                                                                                                             |         | MIME type (`application/pdf`, `image/png`…): it chooses the icon and, without an extension in the name, the label of the type.                                                                                                                      |
| `bytes`         | `number`                                                                                                             |         | Size of the file in bytes; it is shown in the format of the language of the document (`482 kB`).                                                                                                                                                    |
| `src`           | `string`                                                                                                             |         | URL of the thumbnail: an image in place of the icon.                                                                                                                                                                                                |
| `alt`           | `string`                                                                                                             |         | Alternative text of the thumbnail; empty by default, because the name is already in the attachment.                                                                                                                                                 |
| `state`         | `done \| idle \| uploading \| processing \| error`                                                                   |         | State of the file: `idle`, `uploading`, `processing`, `error` or `done`; `"idle"` by default.                                                                                                                                                       |
| `progress`      | `number`                                                                                                             |         | Progress of the upload, from 0 to 1, in `uploading`. Without it, the bar is indeterminate.                                                                                                                                                          |
| `error`         | `string`                                                                                                             |         | Message of a failure, in `error`; by default, the `attachment.failed` text of the UI messages.                                                                                                                                                      |
| `orientation`   | `card \| row`                                                                                                        |         | Layout: `row`, a row with the medium at one side, or `card`, a card with the thumbnail above; `"row"` by default.                                                                                                                                   |
| `size`          | `sm \| md`                                                                                                           |         | Size: `sm` (compact) or `md`; `"md"` by default.                                                                                                                                                                                                    |
| `as`            | `div \| li`                                                                                                          |         | Element of the root: `div` or `li`; `"div"` by default. Inside an `<UIAttachmentGroup>`, `li`.                                                                                                                                                      |
| `openable`      | `boolean`                                                                                                            |         | The name is a button that stretches over the attachment and emits `open`. With `href` or `to`, the name is a link.                                                                                                                                  |
| `removable`     | `boolean`                                                                                                            |         | Adds the remove button, with the accessible name «Remove name», which emits `remove`.                                                                                                                                                               |
| `retryable`     | `boolean`                                                                                                            |         | In `error`, shows the retry button, which emits `retry`; `true` by default.                                                                                                                                                                         |
| `downloadHref`  | `string`                                                                                                             |         | Download URL of the file: it adds a download link (`download`), except while it uploads or is processed.                                                                                                                                            |
| `removeLabel`   | `string`                                                                                                             |         | Accessible name of the remove button; by default, the `attachment.remove` text, with the name.                                                                                                                                                      |
| `retryLabel`    | `string`                                                                                                             |         | Accessible name of the retry button; by default, the `attachment.retry` text, with the name.                                                                                                                                                        |
| `downloadLabel` | `string`                                                                                                             |         | Accessible name of the download link; by default, the `attachment.download` text, with the name.                                                                                                                                                    |
| `class`         | `string`                                                                                                             |         | Additional classes of the root; the same as `ui.base`.                                                                                                                                                                                              |
| `ui`            | `{ base?, media?, icon?, content?, name?, nameStart?, nameEnd?, link?, meta?, status?, progress?, actions?, live? }` |         | Additional classes of each slot: `base`, `media`, `icon`, `content`, `name`, `nameStart`, `nameEnd`, `link`, `meta`, `status`, `progress`, `actions`, `live`.                                                                                       |
| `attributes`    | `HTML`                                                                                                               |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                      |

Snippets: `media`, `actions`. Events: `open`, `remove`, `retry`.

### UIAttachmentGroup props

| Prop         | Type                     | Default | Description                                                                                     |
| ------------ | ------------------------ | ------- | ----------------------------------------------------------------------------------------------- |
| `layout`     | `list \| grid \| scroll` |         | Layout: `list`, a column, `grid`, a grid, or `scroll`, a row that scrolls; `"list"` by default. |
| `class`      | `string`                 |         | Additional classes of the `<ul>`.                                                               |
| `ui`         | `{ base?, scroller? }`   |         | Additional classes of each slot: `base`, `scroller`.                                            |
| `attributes` | `HTML`                   |         | The other attributes, such as `lang` or `dir`, reach the root.                                  |

Snippets: `default`.

### UIAvatar props

| Prop         | Type                                                                              | Default | Description                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | `string`                                                                          |         | Name of the person: gives the initials and the accessible name.                                                                                          |
| `src`        | `string`                                                                          |         | URL of the image; its `alt` is the accessible name.                                                                                                      |
| `size`       | `sm \| md \| lg`                                                                  |         | Side, from `--ui-avatar-size-sm`, `-md` or `-lg`; `"md"` by default.                                                                                     |
| `variant`    | `soft \| surface \| outline \| solid`                                             |         | Visual treatment: `soft`, `solid`, `surface` or `outline`; `"soft"` by default.                                                                          |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto` (the accent of the surface it is on); `"primary"` by default. |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |         | Radius of the box, from `none` to `full`; `"full"` (a circle) by default.                                                                                |
| `label`      | `string`                                                                          |         | Accessible name instead of `name`, for example "Your account".                                                                                           |
| `decorative` | `boolean`                                                                         |         | Hides it from screen readers (`aria-hidden`), inside a control that already has a name.                                                                  |
| `class`      | `string`                                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                                                           |
| `ui`         | `{ base?, image?, glyph? }`                                                       |         | Additional classes of each slot: `base`, `image`, `glyph`.                                                                                               |

Snippets: `fallback`.

### UIBadge props

| Prop      | Type                                                                              | Default | Description                                                                                                                                              |
| --------- | --------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant` | `soft \| surface \| outline \| solid`                                             |         | Visual treatment: `soft`, `solid`, `surface` or `outline`; `"soft"` by default.                                                                          |
| `color`   | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto` (the accent of the surface it is on); `"neutral"` by default. |
| `radius`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |         | Radius of the outline, from `none` to `full`; `"full"` by default.                                                                                       |
| `dot`     | `boolean`                                                                         |         | Decorative circular indicator.                                                                                                                           |
| `class`   | `string`                                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                                                           |
| `ui`      | `{ base?, dot? }`                                                                 |         | Additional classes of each slot: `base`, `dot`.                                                                                                          |

Snippets: `default`.

### UIBreadcrumb props

| Prop    | Type                                       | Default | Description                                                                 |
| ------- | ------------------------------------------ | ------- | --------------------------------------------------------------------------- |
| `items` | `readonly UIBreadcrumbItem[]`              |         | Required. Steps, from the most general to the current one.                  |
| `label` | `string`                                   |         | `aria-label` of the navigation.                                             |
| `class` | `string`                                   |         | Additional classes of the root element; the same as `ui.base`.              |
| `ui`    | `{ base?, list?, item?, link?, current? }` |         | Additional classes of each slot: `base`, `list`, `item`, `link`, `current`. |

### UIBubble props

| Prop          | Type                                                       | Default | Description                                                                                      |
| ------------- | ---------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `variant`     | `default \| soft \| outline \| primary \| danger \| ghost` |         | Treatment: `default`, `primary`, `soft`, `outline`, `ghost` or `danger`; `"default"` by default. |
| `align`       | `start \| end`                                             |         | Side of the author, whose lower corner is squared: `start` or `end`; `"start"` by default.       |
| `collapsible` | `boolean`                                                  |         | Folds a content longer than `maxLines` lines, with a button to unfold it.                        |
| `maxLines`    | `number`                                                   |         | Lines shown with `collapsible`; by default those of `--ui-bubble-lines` (6).                     |
| `moreLabel`   | `string`                                                   |         | Text of the button that unfolds; by default `bubble.more`.                                       |
| `lessLabel`   | `string`                                                   |         | Text of the button that folds; by default `bubble.less`.                                         |
| `class`       | `string`                                                   |         | Additional classes of the root; the same as `ui.base`.                                           |
| `ui`          | `{ base?, content?, toggle?, reactions? }`                 |         | Additional classes of each slot: `base`, `content`, `toggle`, `reactions`.                       |
| `attributes`  | `HTML`                                                     |         | The other attributes, such as `lang` or `dir`, reach the root.                                   |

Snippets: `default`, `reactions`. Events: `toggle(expanded)`.

### UIBubbleGroup props

| Prop         | Type           | Default | Description                                                    |
| ------------ | -------------- | ------- | -------------------------------------------------------------- |
| `align`      | `start \| end` |         | Side of the author: `start` or `end`; `"start"` by default.    |
| `class`      | `string`       |         | Additional classes of the `<div>`.                             |
| `attributes` | `HTML`         |         | The other attributes, such as `lang` or `dir`, reach the root. |

Snippets: `default`.

### UIButton props

| Prop         | Type                                                                              | Default  | Description                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`       | `string`                                                                          |          | Destination URL; renders an `<a>`.                                                                                                                                                                                                                                                                                  |
| `to`         | `never`                                                                           |          | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                                                                                            |
| `params`     | `never`                                                                           |          | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                                                                                             |
| `search`     | `never`                                                                           |          | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                                                                                      |
| `resolve`    | `boolean`                                                                         |          | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`.                                                                 |
| `type`       | `button \| submit \| reset`                                                       | `button` | Behavior in a form; `"button"` by default, so it never submits unless asked.                                                                                                                                                                                                                                        |
| `disabled`   | `boolean`                                                                         | `false`  | Disables the native button: it receives neither focus nor clicks.                                                                                                                                                                                                                                                   |
| `target`     | `_self \| _blank \| _parent \| _top`                                              |          | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                                                                                            |
| `rel`        | `string`                                                                          |          | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                                                                                |
| `download`   | `string \| boolean`                                                               |          | Downloads the destination, with the given file name or the server's with `true`.                                                                                                                                                                                                                                    |
| `pressed`    | `boolean`                                                                         |          | State of a toggle: renders `aria-pressed` (`"true"` or `"false"`) and the active look. Without it, the button is not a toggle and has no `aria-pressed`.                                                                                                                                                            |
| `variant`    | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |          | Visual treatment: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` or `link`; `"solid"` by default.                                                                                                                                                                                                         |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |          | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`; `"primary"` by default. `auto` is the accent of the surface it is on: the primary on the page and on a neutral card, the contrast color on a solid card (a light button on a violet card) and the scale of a soft card. |
| `size`       | `xs \| sm \| md \| lg \| xl`                                                      |          | Size of the control, from `xs` to `xl`; `"md"` by default.                                                                                                                                                                                                                                                          |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |          | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                                                                                                                                    |
| `width`      | `auto \| full`                                                                    |          | Width: `auto` (that of its content) or `full` (that of its container).                                                                                                                                                                                                                                              |
| `elevation`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |          | Shadow, from `none` to `2xl`.                                                                                                                                                                                                                                                                                       |
| `class`      | `string`                                                                          |          | Additional classes, merged after those of the recipe: they win in a conflict.                                                                                                                                                                                                                                       |
| `loading`    | `boolean`                                                                         |          | Busy: announces the state and blocks the action. Keeps the visible text.                                                                                                                                                                                                                                            |
| `iconOnly`   | `boolean`                                                                         |          | Icon-only content: requires an accessible name.                                                                                                                                                                                                                                                                     |
| `ariaLabel`  | `string`                                                                          |          | Accessible name, required for iconOnly.                                                                                                                                                                                                                                                                             |
| `aria-label` | `string`                                                                          |          | Accessible name, an alternative to `ariaLabel`.                                                                                                                                                                                                                                                                     |
| `attributes` | `HTML`                                                                            |          | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                      |

Snippets: `default`. Events: `click(event)`.

### UIButtonGroup props

| Prop          | Type                     | Default | Description                                                                                              |
| ------------- | ------------------------ | ------- | -------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                 |         | Accessible name of the group: its `aria-label`.                                                          |
| `labelledBy`  | `string`                 |         | `id` of a visible title that names the group: its `aria-labelledby`.                                     |
| `orientation` | `horizontal \| vertical` |         | Direction: `horizontal` (the default) or `vertical`.                                                     |
| `divided`     | `boolean`                |         | Draws a line between the children that have no border of their own (`solid`, `soft`, `subtle`, `ghost`). |
| `class`       | `string`                 |         | Additional classes of the root element, merged after those of the recipe: they win in a conflict.        |
| `attributes`  | `HTML`                   |         | The other attributes, such as `lang` or `dir`, reach the root.                                           |

Snippets: `default`.

### UICalendar props

| Prop             | Type                                                                                                            | Default     | Description                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mode`           | `Mode`                                                                                                          |             | `single` (one date, the default), `range` (start and end) or `multiple` (any number). It decides the type of the `value` model.                                                                                                                                                                                                                                                      |
| `required`       | `boolean`                                                                                                       |             | With `single` or `multiple`, choosing a chosen date again does not release it: one always stays.                                                                                                                                                                                                                                                                                     |
| `min`            | `string`                                                                                                        |             | First date that can be chosen (`YYYY-MM-DD`); the earlier ones get `aria-disabled` and the button of the previous month stops.                                                                                                                                                                                                                                                       |
| `max`            | `string`                                                                                                        |             | Last date that can be chosen (`YYYY-MM-DD`).                                                                                                                                                                                                                                                                                                                                         |
| `maxDays`        | `number`                                                                                                        |             | With `range`, the days the range can have, counting the first and the last; a second click that exceeds it starts a new range.                                                                                                                                                                                                                                                       |
| `isDisabled`     | `(date: string) => boolean`                                                                                     |             | Dates that cannot be chosen besides those of `min` and `max`: it receives `YYYY-MM-DD`. They are still a stop of the keyboard, with `aria-disabled`.                                                                                                                                                                                                                                 |
| `today`          | `string`                                                                                                        |             | “Today” (`YYYY-MM-DD`): the date that carries `aria-current="date"` and the initial month when there is no other. Pass it from the server so the HTML already has the month. Without it, the component never reads the clock while rendering: with no month and no chosen date it paints the grid without dates (`aria-busy`) and, once mounted, uses the local date of the browser. |
| `numberOfMonths` | `1 \| 2`                                                                                                        |             | Months shown at once, one or two; `1` by default.                                                                                                                                                                                                                                                                                                                                    |
| `firstDay`       | `FirstWeekday`                                                                                                  |             | First day of the week, from `1` (Monday) to `7` (Sunday). By default, the one of the language of the document (`Intl.Locale#getWeekInfo`).                                                                                                                                                                                                                                           |
| `outsideDays`    | `boolean`                                                                                                       |             | Shows the dates of the neighboring months in the weeks at the edges. By default yes with one month and no with two.                                                                                                                                                                                                                                                                  |
| `fixedWeeks`     | `boolean`                                                                                                       |             | Always six weeks per month, so the height does not change when going from one month to another; `true` by default.                                                                                                                                                                                                                                                                   |
| `disabled`       | `boolean`                                                                                                       |             | Disables the calendar: nothing is chosen and the month does not change.                                                                                                                                                                                                                                                                                                              |
| `label`          | `string`                                                                                                        |             | Accessible name of the calendar (`aria-label` of the group); by default, the `calendar.label` message.                                                                                                                                                                                                                                                                               |
| `labelledBy`     | `string`                                                                                                        |             | `id` of a visible title that names the calendar (`aria-labelledby`), instead of `label`.                                                                                                                                                                                                                                                                                             |
| `id`             | `string`                                                                                                        |             | `id` of the root element.                                                                                                                                                                                                                                                                                                                                                            |
| `autofocus`      | `boolean`                                                                                                       |             | Marks the date that is the stop of `Tab` with `autofocus`: the focus enters it when the calendar is shown in a popover or a dialog, as `<UIDatePicker>` does.                                                                                                                                                                                                                        |
| `class`          | `string`                                                                                                        |             | Additional classes of the root element; equivalent to `ui.base`.                                                                                                                                                                                                                                                                                                                     |
| `model:value`    | `CalendarModel<Type>`                                                                                           | `undefined` | Model: bind a signal with `model:value`.                                                                                                                                                                                                                                                                                                                                             |
| `model:month`    | `string`                                                                                                        | ``          | Model: bind a signal with `model:month`.                                                                                                                                                                                                                                                                                                                                             |
| `ui`             | `{ base?, months?, month?, header?, title?, nav?, navSpacer?, navIcon?, grid?, weekday?, cell?, day?, empty? }` |             | Additional classes of each slot: `base`, `months`, `month`, `header`, `title`, `nav`, `navSpacer`, `navIcon`, `grid`, `weekday`, `cell`, `day`, `empty`.                                                                                                                                                                                                                             |

Events: `change(value)`.

### UICard props

| Prop          | Type                                                                              | Default | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | `string`                                                                          |         | Title of the section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `class`       | `string`                                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `description` | `string`                                                                          |         | Description of the section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`, the accent of the surface it is on; `"neutral"` by default.                                                                                                                                                                                                                                                                                                                                                    |
| `ui`          | `{ base?, header?, title?, description?, actions?, body?, footer? }`              |         | Additional classes of each slot: `base`, `header`, `title`, `description`, `actions`, `body`, `footer`.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `variant`     | `soft \| surface \| outline \| solid \| subtle \| plain \| glass`                 |         | Visual treatment: `surface`, `outline`, `soft`, `subtle`, `solid`, `glass` or `plain`; `"surface"` by default. `plain` paints no background, border or color.                                                                                                                                                                                                                                                                                                                                              |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |         | Radius of the outline, from `none` to `full`; `"lg"` by default.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `elevation`   | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |         | Shadow, from `none` to `2xl`; none without it.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `density`     | `compact \| normal \| comfortable`                                                |         | Default space between the content and the edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `surface`     | `string`                                                                          |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the card is a solid of that color, with the text that contrasts with it most, and its content takes colors derived from it. It wins over `variant` and `color`, which do not paint the background. It goes in `--ui-surface-source`: the card paints as `variant="solid"` with the `tone-custom` tone. In a container of your own, the `ui-surface` class with the same variable.                                               |
| `padding`     | `none \| sm \| md \| lg`                                                          |         | Explicit padding; wins over density.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `actionsWrap` | `auto \| inline \| below`                                                         |         | Where the actions of the `actions` snippet go relative to the title: `inline` (default) beside it, `below` always underneath and `auto` underneath when the header is narrower than the `card-narrow` container size of the theme (24rem). It is pure CSS, with a container query on the header, so it does not jump on hydration, and the DOM order does not change: title, description and actions. With `auto` the header adds no intrinsic width to the card. Supports `ui.defaults.card.actionsWrap`. |
| `headingId`   | `string`                                                                          |         | `id` of the title, which also gets `tabindex="-1"`: it lets you move focus to it from code.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `attributes`  | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Snippets: `header`, `actions`, `default`, `footer`.

### UICarousel props

| Prop          | Type                                                                        | Default | Description                                                                                                                     |
| ------------- | --------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                                                    |         | Accessible name of the region (`aria-label`); by default, the `carousel.label` message.                                         |
| `class`       | `string`                                                                    |         | Additional classes of the root element; the same as `ui.base`.                                                                  |
| `orientation` | `horizontal \| vertical`                                                    |         | Layout: `horizontal` (the default) or `vertical`, with the buttons at the side.                                                 |
| `loop`        | `boolean`                                                                   |         | The buttons go from one end to the other: at the end, the next one goes back to the first slide. Without duplicating nodes.     |
| `items`       | `readonly Item[]`                                                           |         | The elements of the carousel, one per slide, painted by the `item` snippet. Without them, the children are the slides.          |
| `ui`          | `{ base?, viewport?, slide?, controls?, button?, indicators?, indicator? }` |         | Additional classes of each slot: `base`, `viewport`, `slide`, `controls`, `button`, `indicators`, `indicator`.                  |
| `labelledBy`  | `string`                                                                    |         | `aria-labelledby` of the region, if a visible heading already names it; it replaces `label`.                                    |
| `indicators`  | `boolean`                                                                   |         | Draws one indicator for each position of the carousel, which goes to it; the active one has `aria-current`.                     |
| `buttons`     | `boolean`                                                                   | `true`  | `false` removes the previous and next buttons; `true` by default.                                                               |
| `perView`     | `UICarouselPerView`                                                         |         | How many slides fit at once: `1` (the default), `2` or `3`. With `2` and `3`, a narrow screen shows one, and a medium one, two. |
| `attributes`  | `HTML`                                                                      |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                  |

Snippets: `item(item, index)`, `default`.

### UIChart props

| Prop          | Type                                                                                                                                                                                                        | Default | Description                                                                                                                                                                                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data`        | `readonly T[]`                                                                                                                                                                                              |         | Required. Rows of data, one per category, in the order they are drawn.                                                                                                                                                                                         |
| `x`           | `keyof T`                                                                                                                                                                                                   |         | Required. Property of each row with its category: a text, a number or a `Date` (written with `xFormat`, in UTC).                                                                                                                                               |
| `series`      | `readonly UIChartSeries<T>[]`                                                                                                                                                                               |         | Required. Series that are drawn, each with its numeric key, its name and its optional color. A pie chart uses the first one.                                                                                                                                   |
| `type`        | `area \| line \| bar \| pie`                                                                                                                                                                                |         | Type of chart: `bar` (the default), `line`, `area` or `pie`.                                                                                                                                                                                                   |
| `stacked`     | `boolean`                                                                                                                                                                                                   |         | Stacks the series of bars or areas: the positive ones upward and the negative ones downward.                                                                                                                                                                   |
| `orientation` | `horizontal \| vertical`                                                                                                                                                                                    |         | Vertical bars (`vertical`, the default) or horizontal ones, with the categories on the left axis.                                                                                                                                                              |
| `donut`       | `boolean`                                                                                                                                                                                                   |         | With `type="pie"`, a ring instead of a full circle.                                                                                                                                                                                                            |
| `size`        | `sm \| md \| lg`                                                                                                                                                                                            |         | Height of the plot, from the `--ui-chart-height-*` tokens: `sm`, `md` (the default) or `lg`.                                                                                                                                                                   |
| `min`         | `number`                                                                                                                                                                                                    |         | Minimum of the value axis; by default, the lowest value rounded (and 0 for bars and areas).                                                                                                                                                                    |
| `max`         | `number`                                                                                                                                                                                                    |         | Maximum of the value axis; by default, the highest value rounded.                                                                                                                                                                                              |
| `ticks`       | `number`                                                                                                                                                                                                    |         | Approximate number of intervals of the value axis; 5 by default.                                                                                                                                                                                               |
| `valueFormat` | `Intl.NumberFormatOptions`                                                                                                                                                                                  |         | Format of the values, options of `Intl.NumberFormat`, such as `{ style: 'currency', currency: 'EUR' }`.                                                                                                                                                        |
| `xFormat`     | `Intl.DateTimeFormatOptions \| Intl.NumberFormatOptions`                                                                                                                                                    |         | Format of the categories: options of `Intl.DateTimeFormat` if they are dates (`{ month: 'short' }`) or of `Intl.NumberFormat` if they are numbers.                                                                                                             |
| `legend`      | `boolean`                                                                                                                                                                                                   |         | Shows the legend; by default, with two series or more, and always in a pie chart.                                                                                                                                                                              |
| `grid`        | `boolean`                                                                                                                                                                                                   |         | Draws the grid of the values; `true` by default.                                                                                                                                                                                                               |
| `markers`     | `boolean`                                                                                                                                                                                                   |         | Marks each point of the lines; by default, with several series or up to 16 points.                                                                                                                                                                             |
| `table`       | `boolean`                                                                                                                                                                                                   |         | Offers the table of the data in a `<UIDisclosure>` under the chart; `true` by default.                                                                                                                                                                         |
| `xLabel`      | `string`                                                                                                                                                                                                    |         | Header of the column of the categories in the table; by default, the `chart.category` message.                                                                                                                                                                 |
| `label`       | `string`                                                                                                                                                                                                    |         | Accessible name; by default, a summary with the type, the series, the categories and the range of the values.                                                                                                                                                  |
| `class`       | `string`                                                                                                                                                                                                    |         | Additional classes of the `<figure>`; the same as `ui.base`.                                                                                                                                                                                                   |
| `ui`          | `{ base?, frame?, yAxis?, xAxis?, tick?, plot?, svg?, grid?, baseline?, band?, bar?, area?, line?, marker?, cursor?, slice?, tooltip?, tooltipTitle?, tooltipRow?, swatch?, legend?, legendItem?, table? }` |         | Additional classes of each slot: `base`, `frame`, `yAxis`, `xAxis`, `tick`, `plot`, `svg`, `grid`, `baseline`, `band`, `bar`, `area`, `line`, `marker`, `cursor`, `slice`, `tooltip`, `tooltipTitle`, `tooltipRow`, `swatch`, `legend`, `legendItem`, `table`. |

### UICheckbox props

| Prop          | Type                                        | Default | Description                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                    |         | Required. Visible and accessible label.                                                                                                                                                                                                                                                                  |
| `description` | `string`                                    |         | Help associated with the control.                                                                                                                                                                                                                                                                        |
| `invalid`     | `boolean`                                   |         | Validation state.                                                                                                                                                                                                                                                                                        |
| `describedBy` | `string`                                    |         | Additional help identifiers.                                                                                                                                                                                                                                                                             |
| `field`       | `UIFormField<boolean \| undefined>`         |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not arrive through props. It accepts the field of an optional key (`boolean \| undefined`), which is painted unchecked while it is `undefined`. |
| `class`       | `string`                                    |         | Additional classes of the root element (`<label>`); the same as `ui.base`.                                                                                                                                                                                                                               |
| `model`       | `boolean`                                   | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                       |
| `ui`          | `{ content?, description?, base?, input? }` |         | Additional classes of each slot: `content`, `description`, `base`, `input`.                                                                                                                                                                                                                              |
| `attributes`  | `HTML`                                      |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                           |

### UICode props

| Prop         | Type                                                                                      | Default | Description                                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variant`    | `soft \| outline \| plain`                                                                |         | Treatment: `soft` (a background), `outline` (a border) or `plain` (only the monospaced family); `"soft"` by default.                                                                                                         |
| `color`      | `code \| primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `code` (the colors of the code of UI, the default) or a tone of the catalog (`primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`). With `neutral` the text is the one of the context. |
| `size`       | `xs \| sm \| md \| inherit`                                                               |         | Size: `inherit` (`--ui-prose-code-size` of the text around it, the default), `xs`, `sm` or `md`.                                                                                                                             |
| `class`      | `string`                                                                                  |         | Additional classes, merged with Tailwind Merge: they win over those of the recipe.                                                                                                                                           |
| `attributes` | `HTML`                                                                                    |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                               |

Snippets: `default`.

### UICodeBlock props

| Prop              | Type                                                                | Default | Description                                                                                             |
| ----------------- | ------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| `code`            | `string`                                                            |         | Text of the block and what is copied. Without it, the painted text is copied.                           |
| `html`            | `TrustedHtml`                                                       |         | An already highlighted `<pre>`, instead of painting `code`.                                             |
| `label`           | `string`                                                            |         | Title of the block.                                                                                     |
| `lang`            | `string`                                                            |         | Language, next to the title.                                                                            |
| `verdict`         | `bad \| good`                                                       |         | Verdict of the example.                                                                                 |
| `verdictLabel`    | `string`                                                            |         | Text of the verdict.                                                                                    |
| `mode`            | `code \| log`                                                       | `code`  | Presentation; `"code"` by default.                                                                      |
| `copy`            | `boolean`                                                           |         | Shows the copy button; by default, except in `mode="log"`.                                              |
| `copyLabel`       | `string`                                                            |         | Text of the copy button.                                                                                |
| `copyAriaLabel`   | `string`                                                            |         | Accessible name of the copy button, if the visible text is not enough.                                  |
| `copiedLabel`     | `string`                                                            |         | Text after copying.                                                                                     |
| `copyFailedLabel` | `string`                                                            |         | Text if the copy fails.                                                                                 |
| `uiLang`          | `string`                                                            |         | Language of the copy button and its announcement, if not the document's.                                |
| `labelLang`       | `string`                                                            |         | Language of the title, if not the document's.                                                           |
| `textLang`        | `string`                                                            |         | Language of the text of `code`, if it is natural language, such as a log or Markdown.                   |
| `class`           | `string`                                                            |         | Additional classes of the root element; the same as `ui.base`.                                          |
| `ui`              | `{ base?, head?, verdict?, label?, lang?, copy?, code?, content? }` |         | Additional classes of each slot: `base`, `head`, `verdict`, `label`, `lang`, `copy`, `code`, `content`. |

Snippets: `default`.

### UICombobox props

| Prop          | Type                                                                                                                                         | Default | Description                                                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `multiple`    | `Multiple`                                                                                                                                   |         | With `true`, the model is an array and each option toggles.                                                                                                                                  |
| `searchable`  | `boolean`                                                                                                                                    |         | Turns the trigger into a text field that filters the options.                                                                                                                                |
| `filter`      | `ComboboxFilter<T>`                                                                                                                          |         | Own search, synchronous or asynchronous; by default, the label contains the text, ignoring accents and case.                                                                                 |
| `max`         | `number`                                                                                                                                     |         | With `multiple`, how many options can be chosen at most.                                                                                                                                     |
| `field`       | `SelectField<ComboboxModel<T, Multiple>>`                                                                                                    |         | The `useForm` field (`form.field('x')`): its `id`, its `name`, its value, `aria-invalid` and `aria-describedby`.                                                                             |
| `options`     | `readonly T[]`                                                                                                                               |         | Required. The options, primitives or objects. It is reactive: a new list updates the open list.                                                                                              |
| `by`          | `SelectKey<T> \| ((a: T, b: T) => boolean)`                                                                                                  |         | How options are compared with the value: a key (`by="id"`) or a function; `Object.is` by default.                                                                                            |
| `labelBy`     | `SelectKey<T> \| ((option: T) => string)`                                                                                                    |         | Label of each option: a key or a function; by default, the text of the primitive or the `label`/`name` of the object.                                                                        |
| `disabledBy`  | `SelectKey<T> \| ((option: T) => boolean)`                                                                                                   |         | Which options are disabled: a key or a function; by default, those with `disabled: true`.                                                                                                    |
| `groupBy`     | `SelectKey<T> \| ((option: T) => string \| undefined)`                                                                                       |         | Group of each option, with a heading per group: a key (`groupBy="category"`) or a function.                                                                                                  |
| `placeholder` | `string`                                                                                                                                     |         | Text of the trigger when no value is chosen.                                                                                                                                                 |
| `name`        | `string`                                                                                                                                     |         | `name` with which it is sent to the `<form>`.                                                                                                                                                |
| `required`    | `boolean`                                                                                                                                    |         | Requires a value when the `<form>` is submitted.                                                                                                                                             |
| `disabled`    | `boolean`                                                                                                                                    |         | Disables the control; it is not sent with the `<form>`.                                                                                                                                      |
| `clearable`   | `boolean`                                                                                                                                    |         | Adds a button next to the trigger that clears the selection and returns focus to the trigger. It only shows while something is chosen.                                                       |
| `clearLabel`  | `string`                                                                                                                                     |         | `aria-label` of the `clearable` button; by default, `select.clear` of `ui.messages` (“Clear selection” in English).                                                                          |
| `id`          | `string`                                                                                                                                     |         | `id` of the trigger, for a `<label for>`; by default, the one of the field or one from `useId`.                                                                                              |
| `label`       | `string`                                                                                                                                     |         | `aria-label` of the trigger and the list, without a `<label>`.                                                                                                                               |
| `describedBy` | `string`                                                                                                                                     |         | `aria-describedby` of the trigger.                                                                                                                                                           |
| `invalid`     | `boolean`                                                                                                                                    |         | Marks the trigger with `aria-invalid="true"`.                                                                                                                                                |
| `class`       | `string`                                                                                                                                     |         | Classes of the root element.                                                                                                                                                                 |
| `listClass`   | `string`                                                                                                                                     |         | Classes of the floating box of the list, the content of the `<UIPopover>`.                                                                                                                   |
| `surface`     | `string`                                                                                                                                     |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface of the list box, the content of the `<UIPopover>`. It goes in `--ui-surface-source`. |
| `placement`   | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where the list opens; `"bottom-start"` by default.                                                                                                                                           |
| `offset`      | `number`                                                                                                                                     |         | Gap in pixels between the trigger and the list; by default, 4 in `<UISelect>` and 0 in `<UICombobox>`.                                                                                       |
| `model`       | `ComboboxModel<T, Multiple>`                                                                                                                 | `null`  | Model: bind a signal with `model`.                                                                                                                                                           |
| `ui`          | `{ values?, chips?, chip?, loading?, empty?, base?, trigger?, value?, placeholder?, list?, group?, groupLabel?, option?, clear? }`           |         | Additional classes of each slot: `values`, `chips`, `chip`, `loading`, `empty`, `base`, `trigger`, `value`, `placeholder`, `list`, `group`, `groupLabel`, `option`, `clear`.                 |

Snippets: `option(option, state)`, `value(option)`, `group(name)`, `empty`, `loading`. Events: `change(value)`.

### UICommandPalette props

| Prop           | Type                                                                       | Default | Description                                                                                                                                                                                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results`      | `readonly T[]`                                                             |         | Required. The top-level rows, in order.                                                                                                                                                                                                                                                                           |
| `status`       | `loading \| idle \| empty \| ready \| unavailable`                         |         | State of the search; without it, `ready` with results and `idle` without them.                                                                                                                                                                                                                                    |
| `labelBy`      | `CommandPaletteKey<T> \| ((item: T) => string)`                            |         | Text of each row: a key or a function; by default, the primitive or the `label`/`name` of the object.                                                                                                                                                                                                             |
| `hrefBy`       | `CommandPaletteKey<T> \| ((item: T) => string \| undefined)`               |         | Link of a row: a key or a function. Without it, the row is a button and only emits `choose`.                                                                                                                                                                                                                      |
| `childrenBy`   | `CommandPaletteKey<T> \| ((item: T) => readonly T[] \| undefined)`         |         | Rows nested under each one, like the sections of a page: a key or a function.                                                                                                                                                                                                                                     |
| `label`        | `string`                                                                   |         | `aria-label` of the dialog and of the button that opens it; by default, `commandPalette.label` of `ui.messages`.                                                                                                                                                                                                  |
| `inputLabel`   | `string`                                                                   |         | `aria-label` of the field; by default, `commandPalette.input` of `ui.messages`.                                                                                                                                                                                                                                   |
| `placeholder`  | `string`                                                                   |         | Sample text of the field; by default, `commandPalette.placeholder` of `ui.messages`.                                                                                                                                                                                                                              |
| `closeLabel`   | `string`                                                                   |         | `aria-label` of the close button; by default, `commandPalette.close` of `ui.messages`.                                                                                                                                                                                                                            |
| `inputId`      | `string`                                                                   |         | `id` of the field.                                                                                                                                                                                                                                                                                                |
| `inputName`    | `string`                                                                   |         | `name` of the field.                                                                                                                                                                                                                                                                                              |
| `trigger`      | `boolean`                                                                  |         | With `false`, the button that opens the palette is not painted: it opens with the model or the keyboard.                                                                                                                                                                                                          |
| `shortcut`     | `boolean`                                                                  |         | With `false`, neither `Ctrl` or `⌘` + `K` nor `/` open the palette.                                                                                                                                                                                                                                               |
| `surface`      | `string`                                                                   |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the dialog is a solid of that color, with the text that contrasts with it most, and what it holds takes colors derived from it, instead of those of the raised surface. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `class`        | `string`                                                                   |         | Classes of the dialog.                                                                                                                                                                                                                                                                                            |
| `triggerClass` | `string`                                                                   |         | Classes of the button that opens the palette.                                                                                                                                                                                                                                                                     |
| `model`        | `boolean`                                                                  | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                                |
| `model:query`  | `string`                                                                   | ``      | Model: bind a signal with `model:query`.                                                                                                                                                                                                                                                                          |
| `model:active` | `number`                                                                   | `0`     | Model: bind a signal with `model:active`.                                                                                                                                                                                                                                                                         |
| `ui`           | `{ trigger?, base?, field?, icon?, input?, close?, status?, list?, row? }` |         | Additional classes of each slot: `trigger`, `base`, `field`, `icon`, `input`, `close`, `status`, `list`, `row`.                                                                                                                                                                                                   |

Snippets: `item(item, state)`, `trigger(modifier)`, `status(status, query)`. Events: `open`, `close`, `choose(item)`.

### UIComposer props

| Prop            | Type                                                                            | Default | Description                                                                                                         |
| --------------- | ------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------- |
| `autofocus`     | `boolean`                                                                       |         | Gives the field the focus on load.                                                                                  |
| `spellcheck`    | `boolean`                                                                       |         | Spell checking of the browser; the document's by default.                                                           |
| `name`          | `string`                                                                        |         | Name of the field in the submission of the form.                                                                    |
| `size`          | `sm \| md \| lg`                                                                |         | Size of the box: `sm`, `md` (the default) or `lg`.                                                                  |
| `radius`        | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                      |         | Radius of the outline, from `none` to `full`; `"lg"` by default.                                                    |
| `rows`          | `number`                                                                        |         | Lines the field starts with; `1` by default.                                                                        |
| `maxRows`       | `number`                                                                        |         | Lines at which it stops growing; after that it scrolls. `8` by default.                                             |
| `submitOn`      | `enter \| mod-enter`                                                            | `enter` | Which key sends: `enter` (the default; `Shift`+`Enter` breaks the line) or `mod-enter` (`Ctrl`/`Cmd`+`Enter`).      |
| `allowEmpty`    | `boolean`                                                                       | `false` | Sends even with no text, for messages of only attachments; `false` by default.                                      |
| `clearOnSubmit` | `boolean`                                                                       | `true`  | Empties the field on sending, if the form is not a native one (no `action`); `true` by default.                     |
| `loading`       | `boolean`                                                                       | `false` | A reply is coming: the button becomes «Stop» and nothing is sent until it ends.                                     |
| `disabled`      | `boolean`                                                                       | `false` | Disables the field and the buttons.                                                                                 |
| `placeholder`   | `string`                                                                        |         | Help text of the empty field.                                                                                       |
| `maxlength`     | `number`                                                                        |         | Maximum number of characters of the text.                                                                           |
| `minlength`     | `number`                                                                        |         | Minimum number of characters of the text, for the native submit.                                                    |
| `required`      | `boolean`                                                                       |         | The field is required in the native submit.                                                                         |
| `readonly`      | `boolean`                                                                       |         | The field can be read and selected, but not changed.                                                                |
| `label`         | `string`                                                                        |         | Accessible name of the field; by default, the message `composer.label`.                                             |
| `sendLabel`     | `string`                                                                        |         | Accessible name of the send button; by default, the message `composer.send`.                                        |
| `stopLabel`     | `string`                                                                        |         | Accessible name of the stop button; by default, the message `composer.stop`.                                        |
| `class`         | `string`                                                                        |         | Additional classes of the root element; the same as `ui.base`.                                                      |
| `model`         | `string`                                                                        | ``      | Model: bind a signal with `model`.                                                                                  |
| `ui`            | `{ base?, field?, attachments?, input?, toolbar?, actions?, submit?, footer? }` |         | Additional classes of each slot: `base`, `field`, `attachments`, `input`, `toolbar`, `actions`, `submit`, `footer`. |
| `attributes`    | `HTML`                                                                          |         | The other attributes, such as `lang` or `dir`, reach the root.                                                      |

Snippets: `attachments`, `actions`, `submit(state)`, `footer`. Events: `submit(text)`, `stop`.

### UIContainer props

| Prop        | Type                                                                    | Default | Description                             |
| ----------- | ----------------------------------------------------------------------- | ------- | --------------------------------------- |
| `as`        | `article \| aside \| div \| footer \| header \| main \| nav \| section` | `div`   | Tag of the element; `"div"` by default. |
| `size`      | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                      | `xl`    | Maximum width; `"xl"` by default.       |
| `gutter`    | `none \| sm \| md \| lg`                                                | `md`    | Side margin; `"md"` by default.         |
| `id`        | `string`                                                                |         | `id` of the element.                    |
| `ariaLabel` | `string`                                                                |         | Accessible name, for a named region.    |
| `class`     | `string`                                                                |         | Additional classes.                     |

Snippets: `default`.

### UIContextMenu props

| Prop        | Type                        | Default | Description                                                                                                                                                     |
| ----------- | --------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`     | `readonly UIMenuEntry[]`    |         | Items and separators, in order: the same as those of `<UIMenu>`.                                                                                                |
| `label`     | `string`                    |         | `aria-label` of the list; by default, the `contextMenu.label` text of the messages (“Context menu”).                                                            |
| `disabled`  | `boolean`                   |         | With `true`, the menu does not open and the right click keeps the browser's.                                                                                    |
| `focusable` | `boolean`                   |         | With `true`, the area enters the tab order (`tabindex="0"`) and shows the focus, to reach the menu with the keyboard even if its content has nothing focusable. |
| `surface`   | `string`                    |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface of the list; see `UIMenu`.                              |
| `class`     | `string`                    |         | Additional classes of the area; the same as `ui.base`.                                                                                                          |
| `model`     | `boolean`                   | `false` | Model: bind a signal with `model`.                                                                                                                              |
| `ui`        | `{ base?, anchor?, menu? }` |         | Additional classes of each slot: `base`, `anchor`, `menu`.                                                                                                      |

Snippets: `default`, `item(item)`. Events: `select(item)`.

### UICopyButton props

| Prop          | Type                                                                                                                                         | Default | Description                                                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`, the accent of the surface it is on, as in `<UIButton>`; `"neutral"` by default. |
| `size`        | `xs \| sm \| md \| lg \| xl`                                                                                                                 |         | Size of the control, from `xs` to `xl`; `"md"` by default.                                                                                                                  |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                                                                   |         | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                            |
| `variant`     | `soft \| surface \| outline \| solid \| ghost \| subtle`                                                                                     |         | Visual treatment, as in `<UIIconButton>`; `"surface"` by default, `"ghost"` with `iconOnly`. No `solid` with `iconOnly`.                                                    |
| `value`       | `string`                                                                                                                                     |         | Required. The text that is copied.                                                                                                                                          |
| `label`       | `string`                                                                                                                                     |         | Text of the button and, with `iconOnly`, its accessible name and its tooltip; `copyButton.copy` by default.                                                                 |
| `copiedLabel` | `string`                                                                                                                                     |         | Text and announcement after copying; `copyButton.copied` by default.                                                                                                        |
| `failedLabel` | `string`                                                                                                                                     |         | Text and announcement if the copy fails; `copyButton.failed` by default.                                                                                                    |
| `iconOnly`    | `boolean`                                                                                                                                    | `false` | Icon only, with the look of `<UIIconButton>`.                                                                                                                               |
| `tooltip`     | `boolean`                                                                                                                                    | `true`  | With `iconOnly` and `false`, no tooltip. `true` by default.                                                                                                                 |
| `placement`   | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | With `iconOnly`, where the tooltip opens; `"top"` by default.                                                                                                               |
| `disabled`    | `boolean`                                                                                                                                    | `false` | Disables the native button.                                                                                                                                                 |
| `class`       | `string`                                                                                                                                     |         | Additional classes of the button; the same as `ui.base`.                                                                                                                    |
| `ui`          | `{ base?, status? }`                                                                                                                         |         | Additional classes of each slot: `base`, `status`.                                                                                                                          |
| `attributes`  | `HTML`                                                                                                                                       |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                              |

Events: `copy(value)`, `copyError(error)`.

### UIDataTable props

| Prop                | Type                                                                                                                                               | Default | Description                                                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rows`              | `readonly T[]`                                                                                                                                     |         | Required. Data rows; with `manual`, only those of the current page.                                                                                                                          |
| `columns`           | `readonly DataTableColumn<T>[]`                                                                                                                    |         | Required. Columns correlated with the row.                                                                                                                                                   |
| `rowKey`            | `TableRowKey<T>`                                                                                                                                   |         | Required. Stable identity of each row: a string or number property, or a function. It is the id of the `selected` model.                                                                     |
| `caption`           | `string`                                                                                                                                           |         | Visible and accessible name of the table.                                                                                                                                                    |
| `hideCaption`       | `boolean`                                                                                                                                          |         | Hides the title from view, when a heading already says it; it still names the table.                                                                                                         |
| `density`           | `compact \| normal \| comfortable`                                                                                                                 |         | Density of the cells, as in `<UITable>`.                                                                                                                                                     |
| `layout`            | `grid \| native`                                                                                                                                   |         | Native or grid layout, as in `<UITable>`.                                                                                                                                                    |
| `emptyText`         | `string`                                                                                                                                           |         | Text without rows; with an active filter, by default, the one of "no results".                                                                                                               |
| `surface`           | `string`                                                                                                                                           |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) for the table; see `UITable`.                                                                                      |
| `pageSize`          | `number`                                                                                                                                           | `10`    | Rows per page; `10` by default.                                                                                                                                                              |
| `paginate`          | `boolean`                                                                                                                                          | `true`  | Paginates the rows; `true` by default. With `false`, the table paints all of them and has no footer of pages.                                                                                |
| `selectable`        | `boolean`                                                                                                                                          |         | Adds a checkbox per row and the one of the header, which checks the rows of the page; the model is `selected`.                                                                               |
| `filterable`        | `boolean`                                                                                                                                          |         | Paints a search field over the table, bound to the `filter` model. Without it, bind your own field to the model.                                                                             |
| `filterLabel`       | `string`                                                                                                                                           |         | Accessible name of the built-in filter field.                                                                                                                                                |
| `filterPlaceholder` | `string`                                                                                                                                           |         | Help text of the built-in filter field.                                                                                                                                                      |
| `filterDelay`       | `number`                                                                                                                                           |         | Milliseconds that the built-in field waits, after the last key, before changing the `filter` model: `0` by default and `300` with `manual`, so as not to ask for a query per letter.         |
| `manual`            | `boolean`                                                                                                                                          |         | Server mode: the table does not sort, filter or paginate, it only emits the models and paints `rows` as they arrive.                                                                         |
| `total`             | `number`                                                                                                                                           |         | With `manual`, the total of rows for the count and the number of pages; by default, `rows.length`.                                                                                           |
| `loading`           | `boolean`                                                                                                                                          |         | A load is in progress (with `manual`): the table announces itself busy and the pagination ignores clicks.                                                                                    |
| `rowLabel`          | `(row: T) => string`                                                                                                                               |         | The name of a row in the one of its checkbox ("Select Ana"); by default, the text of its first visible column.                                                                               |
| `actionsLabel`      | `string`                                                                                                                                           |         | Header, for screen readers only, of the column of the `actions` snippet.                                                                                                                     |
| `columnsLabel`      | `string`                                                                                                                                           |         | Text of the button of the columns menu.                                                                                                                                                      |
| `class`             | `string`                                                                                                                                           |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                               |
| `model:sort`        | `DataTableSort<T> \| null`                                                                                                                         | `null`  | Model: bind a signal with `model:sort`.                                                                                                                                                      |
| `model:filter`      | `string`                                                                                                                                           | ``      | Model: bind a signal with `model:filter`.                                                                                                                                                    |
| `model:selected`    | `readonly DataTableRowId[]`                                                                                                                        | `[]`    | Model: bind a signal with `model:selected`.                                                                                                                                                  |
| `model:page`        | `number`                                                                                                                                           | `1`     | Model: bind a signal with `model:page`.                                                                                                                                                      |
| `model:hidden`      | `readonly string[]`                                                                                                                                | `[]`    | Model: bind a signal with `model:hidden`.                                                                                                                                                    |
| `ui`                | `{ base?, toolbar?, filter?, tools?, table?, sortButton?, sortIcon?, selectLabel?, select?, columns?, column?, footer?, selection?, pagination? }` |         | Additional classes of each slot: `base`, `toolbar`, `filter`, `tools`, `table`, `sortButton`, `sortIcon`, `selectLabel`, `select`, `columns`, `column`, `footer`, `selection`, `pagination`. |

Snippets: `cell-<key>(row, value)`, `header-<key>(column)`, `header(column)`, `cell(row, column, value, index)`, `actions(row, index)`, `toolbar`, `empty`, `caption`.

### UIDatePicker props

| Prop             | Type                                                                                                                                         | Default | Description                                                                                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`           | `xs \| sm \| md \| lg \| xl`                                                                                                                 |         | Height of the field and width of the button, from `xs` to `xl`; `"md"` by default.                                                                                                                                                                    |
| `variant`        | `soft \| surface \| outline \| ghost`                                                                                                        |         | Visual treatment of the field: `outline` (default), `surface`, `soft` or `ghost`, as in `<UIInput>`.                                                                                                                                                  |
| `color`          | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |         | Color of the field, as in `<UIInput>`; `"neutral"` by default.                                                                                                                                                                                        |
| `radius`         | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                                                                   |         | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                                                                      |
| `invalid`        | `boolean`                                                                                                                                    |         | Marks the field as invalid.                                                                                                                                                                                                                           |
| `describedBy`    | `string`                                                                                                                                     |         | Identifiers of the help messages.                                                                                                                                                                                                                     |
| `field`          | `UIFormField<string>`                                                                                                                        |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not come through props.                                                                      |
| `today`          | `string`                                                                                                                                     |         | “Today” (`YYYY-MM-DD`) of the calendar: the date with `aria-current="date"` and the month it opens on if the field is empty. Pass it from the server if you want the same day in the HTML; without it, the calendar uses the local date once mounted. |
| `isDisabled`     | `(date: string) => boolean`                                                                                                                  |         | Dates that the calendar does not let you choose, besides those of `min` and `max`: it receives `YYYY-MM-DD`. The native field accepts them if they are typed.                                                                                         |
| `numberOfMonths` | `1 \| 2`                                                                                                                                     |         | Months shown by the calendar, one or two; `1` by default.                                                                                                                                                                                             |
| `firstDay`       | `FirstWeekday`                                                                                                                               |         | First day of the week of the calendar, from `1` (Monday) to `7` (Sunday); by default, the one of the language.                                                                                                                                        |
| `placement`      | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where the calendar opens relative to the button; `"bottom-end"` by default.                                                                                                                                                                           |
| `openLabel`      | `string`                                                                                                                                     |         | Accessible name of the button that opens the calendar; by default, the `datePicker.open` message.                                                                                                                                                     |
| `calendarLabel`  | `string`                                                                                                                                     |         | Accessible name of the calendar in the popover; by default, the `datePicker.calendar` message.                                                                                                                                                        |
| `class`          | `string`                                                                                                                                     |         | Additional classes of the `<input>`; equivalent to `ui.input`.                                                                                                                                                                                        |
| `model`          | `string`                                                                                                                                     | ``      | Model: bind a signal with `model`.                                                                                                                                                                                                                    |
| `ui`             | `{ base?, input?, trigger?, popover? }`                                                                                                      |         | Additional classes of each slot: `base`, `input`, `trigger`, `popover`.                                                                                                                                                                               |
| `attributes`     | `HTML`                                                                                                                                       |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                        |

Events: `change(value)`.

### UIDateRange props

| Prop          | Type                                                                                  | Default | Description                                                                                                                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`          | `string`                                                                              |         | `id` of the `<fieldset>`. Inside `UIField`, pass it the `id` of the snippet: the group takes its name from the label of the field (`aria-labelledby="<id>-label"`).                                                                                                                        |
| `fromLabel`   | `string`                                                                              |         | Text of the first date; by default, the `dateRange.from` message (“From”).                                                                                                                                                                                                                 |
| `toLabel`     | `string`                                                                              |         | Text of the last date; by default, the `dateRange.to` message (“To”).                                                                                                                                                                                                                      |
| `fromName`    | `string`                                                                              |         | `name` of the first date in the form.                                                                                                                                                                                                                                                      |
| `toName`      | `string`                                                                              |         | `name` of the last date in the form.                                                                                                                                                                                                                                                       |
| `form`        | `string`                                                                              |         | `form` of both dates, if the group is not inside its form.                                                                                                                                                                                                                                 |
| `required`    | `boolean`                                                                             |         | Both dates are required.                                                                                                                                                                                                                                                                   |
| `disabled`    | `boolean`                                                                             |         | Disables the whole group: dates and shortcuts.                                                                                                                                                                                                                                             |
| `min`         | `string`                                                                              |         | First allowed date (`YYYY-MM-DD`): the `min` of both fields and a limit of the validation.                                                                                                                                                                                                 |
| `max`         | `string`                                                                              |         | Last allowed date (`YYYY-MM-DD`): the `max` of both fields and a limit of the validation.                                                                                                                                                                                                  |
| `maxDays`     | `number`                                                                              |         | Days the range may have, counting the first and the last: with `366` a whole leap year fits.                                                                                                                                                                                               |
| `today`       | `string`                                                                              |         | “Today” (`YYYY-MM-DD`) for the shortcuts. Pass it from the server so the HTML already brings them active and matches hydration. Without it, the component never reads the clock while rendering: the shortcuts wait disabled and turn on when mounted, with the local date of the browser. |
| `presets`     | `readonly UIDateRangePreset[]`                                                        |         | Shortcuts in order; by default “Today”, “7 days”, “This month” and “Last month”. `[]` removes them. The one that matches the range has `aria-pressed="true"`.                                                                                                                              |
| `invalid`     | `boolean`                                                                             |         | Marks both dates as invalid, for a validation of your own (for example, the `error` of `UIField`).                                                                                                                                                                                         |
| `describedBy` | `string`                                                                              |         | Help identifiers of both dates, like the `describedBy` of `UIField`.                                                                                                                                                                                                                       |
| `class`       | `string`                                                                              |         | Additional classes of the `<fieldset>`; the same as `ui.base`.                                                                                                                                                                                                                             |
| `model:from`  | `string`                                                                              | ``      | Model: bind a signal with `model:from`.                                                                                                                                                                                                                                                    |
| `model:to`    | `string`                                                                              | ``      | Model: bind a signal with `model:to`.                                                                                                                                                                                                                                                      |
| `ui`          | `{ base?, legend?, presets?, preset?, fields?, field?, fieldLabel?, input?, error? }` |         | Additional classes of each slot: `base`, `legend`, `presets`, `preset`, `fields`, `field`, `fieldLabel`, `input`, `error`.                                                                                                                                                                 |
| `label`       | `string`                                                                              |         | Visible legend of the group, its accessible name.                                                                                                                                                                                                                                          |
| `ariaLabel`   | `never`                                                                               |         | Accessible name of the group without a visible legend: the `aria-label` of the `<fieldset>`.                                                                                                                                                                                               |

Events: `change(range)`.

### UIDescriptionList props

| Prop      | Type                                               | Default | Description                                                                          |
| --------- | -------------------------------------------------- | ------- | ------------------------------------------------------------------------------------ |
| `items`   | `readonly UIDescriptionItem[]`                     |         | Required. Data in reading order.                                                     |
| `columns` | `1 \| 2 \| 3`                                      |         | Columns in wide spaces; one on mobile.                                               |
| `class`   | `string`                                           |         | Additional classes of the root element; the same as `ui.base`.                       |
| `ui`      | `{ base?, item?, label?, value?, code?, detail? }` |         | Additional classes of each slot: `base`, `item`, `label`, `value`, `code`, `detail`. |

### UIDiff props

| Prop         | Type                                                | Default | Description                                                                                                |
| ------------ | --------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| `diff`       | `string`                                            |         | Required. The unified diff, as it is.                                                                      |
| `label`      | `string`                                            |         | Required. Accessible name of the block.                                                                    |
| `emptyText`  | `string`                                            |         | Message without changes.                                                                                   |
| `lineLabels` | `Readonly<Partial<Record<UIDiffLineKind, string>>>` |         | Text for screen readers for each type of line.                                                             |
| `class`      | `string`                                            |         | Additional classes of the root element, the `<pre>` or the message without changes; the same as `ui.base`. |
| `ui`         | `{ base?, line?, empty? }`                          |         | Additional classes of each slot: `base`, `line`, `empty`.                                                  |

### UIDisclosure props

| Prop      | Type                         | Default | Description                                                                                                                                                                                                                           |
| --------- | ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary` | `string`                     |         | Required. Text of the element that opens it.                                                                                                                                                                                          |
| `open`    | `boolean`                    |         | Open; the reader can change it afterwards.                                                                                                                                                                                            |
| `name`    | `string`                     |         | Name of the exclusive group of the native `<details>`: when one opens, the browser closes the others with the same `name` on the page, without JavaScript. It is for composing an accordion by hand; `<UIAccordion>` already does it. |
| `class`   | `string`                     |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                        |
| `ui`      | `{ base?, summary?, body? }` |         | Additional classes of each slot: `base`, `summary`, `body`.                                                                                                                                                                           |

Snippets: `default`.

### UIDrawer props

| Prop              | Type                                                                    | Default | Description                                                                                                                                                                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`           | `string`                                                                |         | Required. Visible title and accessible name of the panel.                                                                                                                                                                                                                                                        |
| `id`              | `string`                                                                |         | `id` of the `<dialog>`; a generated one by default.                                                                                                                                                                                                                                                              |
| `side`            | `start \| end`                                                          | `start` | Side it enters from; `"start"` by default.                                                                                                                                                                                                                                                                       |
| `triggerLabel`    | `string`                                                                |         | Text of the button that opens the panel.                                                                                                                                                                                                                                                                         |
| `closeLabel`      | `string`                                                                |         | `aria-label` of the close button.                                                                                                                                                                                                                                                                                |
| `closedBy`        | `none \| any \| closerequest`                                           | `any`   | How the panel closes; `"any"` by default.                                                                                                                                                                                                                                                                        |
| `closeOnNavigate` | `boolean`                                                               | `true`  | Following a link of the panel closes it; `true` by default.                                                                                                                                                                                                                                                      |
| `surface`         | `string`                                                                |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the panel is a solid of that color, with the text that contrasts with it most, and what it holds takes colors derived from it, instead of those of the raised surface. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `class`           | `string`                                                                |         | Additional classes of the `<dialog>`; the same as `ui.base`.                                                                                                                                                                                                                                                     |
| `model`           | `boolean`                                                               | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                               |
| `ui`              | `{ base?, trigger?, panel?, heading?, title?, close?, body?, footer? }` |         | Additional classes of each slot: `base`, `trigger`, `panel`, `heading`, `title`, `close`, `body`, `footer`.                                                                                                                                                                                                      |

Snippets: `default`, `footer`, `trigger(id)`. Events: `close`.

### UIEmpty props

| Prop          | Type                                        | Default | Description                                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | `string`                                    |         | Title; it uses the default UI messages.                                                                                                                                                                                                                                                            |
| `description` | `string`                                    |         | Help to continue.                                                                                                                                                                                                                                                                                  |
| `layout`      | `inline \| panel`                           |         | Layout: inside the content (`inline`, the default) or as a panel (`panel`).                                                                                                                                                                                                                        |
| `surface`     | `string`                                    |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the empty state is a solid of that color, with the text that contrasts with it most, also with `layout="inline"`. It goes in `--ui-surface-source`, with the `ui-surface` class. `layout="panel"` is a neutral surface. |
| `class`       | `string`                                    |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                     |
| `ui`          | `{ base?, title?, description?, actions? }` |         | Additional classes of each slot: `base`, `title`, `description`, `actions`.                                                                                                                                                                                                                        |

Snippets: `default`, `title`, `actions`.

### UIField props

| Prop          | Type                                                              | Default | Description                                                                                                            |
| ------------- | ----------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                                          |         | Required. Visible label.                                                                                               |
| `description` | `string`                                                          |         | Description of the field.                                                                                              |
| `hint`        | `string`                                                          |         | Additional help, kept when an error is shown.                                                                          |
| `counter`     | `string \| number`                                                |         | Counter painted by the application.                                                                                    |
| `error`       | `string`                                                          |         | Validation message; it wins over the one of `field`.                                                                   |
| `required`    | `boolean`                                                         |         | Visual indication that the field is required.                                                                          |
| `class`       | `string`                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                         |
| `id`          | `string`                                                          |         | ID of the control. ID of the control; without it, the one of `field`.                                                  |
| `field`       | `UIFormField<unknown>`                                            |         | The `useForm` field (`form.field('x')`): its `id`, if there is no `id`, and its error message, if there is no `error`. |
| `ui`          | `{ base?, label?, description?, error?, meta?, hint?, counter? }` |         | Additional classes of each slot: `base`, `label`, `description`, `error`, `meta`, `hint`, `counter`.                   |

Snippets: `default(id, describedBy)`.

### UIFieldGroup props

| Prop          | Type                                                | Default | Description                                                                                                                                                                                                                                                                                                                         |
| ------------- | --------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `legend`      | `string`                                            |         | Title of the group; it makes the root a `<fieldset>` with its `<legend>`. The `legend` snippet replaces it.                                                                                                                                                                                                                         |
| `description` | `string`                                            |         | Help text under the legend; in a `<fieldset>` it is linked with `aria-describedby`.                                                                                                                                                                                                                                                 |
| `hideLegend`  | `boolean`                                           |         | Visually hides the legend; it still names the group for assistive technologies.                                                                                                                                                                                                                                                     |
| `columns`     | `1 \| 2`                                            |         | Columns of the grid of fields from `sm`: `1` or `2`; a child takes both with `sm:col-span-2`. `"1"` by default.                                                                                                                                                                                                                     |
| `gap`         | `sm \| md \| lg`                                    |         | Space between the header, the fields and the footer: `sm`, `md` or `lg`; `"md"` by default.                                                                                                                                                                                                                                         |
| `divided`     | `boolean`                                           |         | Rows of settings: the group cancels the padding of the body of the `<UICard>` that contains it to reach its edges, and each child becomes a row with that same padding (`--card-padding`) and a line between rows. Use it as the body of a card with padding (not `padding="none"`), usually with the legend hidden or without one. |
| `disabled`    | `boolean`                                           |         | Disables every control of the group: the root becomes a `<fieldset disabled>`, with or without a legend.                                                                                                                                                                                                                            |
| `class`       | `string`                                            |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                      |
| `ui`          | `{ base?, legend?, description?, items?, footer? }` |         | Additional classes of each slot: `base`, `legend`, `description`, `items`, `footer`.                                                                                                                                                                                                                                                |
| `attributes`  | `HTML`                                              |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                                      |

Snippets: `default`, `footer`, `legend`.

### UIFooter props

| Prop          | Type                                                                                                                          | Default | Description                                                                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brand`       | `UIBrand`                                                                                                                     |         | The brand; the `brand` snippet replaces it.                                                                                                                            |
| `description` | `string`                                                                                                                      |         | Text under the brand; the `about` snippet replaces it.                                                                                                                 |
| `groups`      | `readonly UIFooterGroup[]`                                                                                                    |         | Columns of links.                                                                                                                                                      |
| `items`       | `readonly UIFooterItem[]`                                                                                                     |         | A row of links, without columns.                                                                                                                                       |
| `label`       | `string`                                                                                                                      |         | `aria-label` of the navigation.                                                                                                                                        |
| `size`        | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                                                                            | `2xl`   | Maximum width of the content, as in `<UIContainer>`; `"2xl"` by default, the one of `<UIPage>`.                                                                        |
| `gutter`      | `none \| sm \| md \| lg`                                                                                                      | `md`    | Side margin of the content, as in `<UIContainer>`; `"md"` by default. `"none"` leaves the margin to the classes of `ui.inner`.                                         |
| `class`       | `string`                                                                                                                      |         | Additional classes of the root element; the same as `ui.base`.                                                                                                         |
| `ui`          | `{ base?, inner?, about?, actions?, groups?, title?, groupDescription?, list?, link?, icon?, legal?, legalText?, legalNav? }` |         | Additional classes of each slot: `base`, `inner`, `about`, `actions`, `groups`, `title`, `groupDescription`, `list`, `link`, `icon`, `legal`, `legalText`, `legalNav`. |
| `attributes`  | `HTML`                                                                                                                        |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                         |

Snippets: `brand`, `about`, `actions`, `legal`, `icon(item)`.

### UIHeader props

| Prop         | Type                                                               | Default | Description                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `brand`      | `UIBrand`                                                          |         | The brand; the `brand` snippet replaces it.                                                                                                                                                                                                                                                                                                                                                                  |
| `items`      | `readonly UIHeaderItem[]`                                          |         | Main links; the `nav` snippet replaces them on wide screens.                                                                                                                                                                                                                                                                                                                                                 |
| `current`    | `string`                                                           |         | Current path, to mark its link with `aria-current="page"`.                                                                                                                                                                                                                                                                                                                                                   |
| `label`      | `string`                                                           |         | `aria-label` of the navigation.                                                                                                                                                                                                                                                                                                                                                                              |
| `menuLabel`  | `string`                                                           |         | `aria-label` of the menu button on narrow screens.                                                                                                                                                                                                                                                                                                                                                           |
| `sticky`     | `boolean`                                                          | `true`  | Stays fixed at the top while scrolling; `true` by default.                                                                                                                                                                                                                                                                                                                                                   |
| `size`       | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                 | `2xl`   | Maximum width of the content, as in `<UIContainer>`; `"2xl"` by default, the one of `<UIPage>`.                                                                                                                                                                                                                                                                                                              |
| `gutter`     | `none \| sm \| md \| lg`                                           | `md`    | Side margin of the content, as in `<UIContainer>`; `"md"` by default. `"none"` leaves the margin to the classes of `ui.bar`.                                                                                                                                                                                                                                                                                 |
| `surface`    | `string`                                                           |         | Surface of any color (a CSS color: `#0f172a`, `oklch(…)`, `var(--brand)`): the bar and the menu become a solid of that color, with the text that contrasts with it most, and their links, buttons and fields take colors derived from it. Without it the bar paints the surface of its context (the page's) and the menu is a raised surface. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `class`      | `string`                                                           |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                                                                                               |
| `ui`         | `{ base?, bar?, nav?, link?, actions?, toggle?, menu?, menuNav? }` |         | Additional classes of each slot: `base`, `bar`, `nav`, `link`, `actions`, `toggle`, `menu`, `menuNav`.                                                                                                                                                                                                                                                                                                       |
| `attributes` | `HTML`                                                             |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                                                                                                               |

Snippets: `brand`, `nav`, `actions`, `menu`, `icon(item, menu)`.

### UIHint props

| Prop        | Type                                                                                                                                         | Default | Description                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------ |
| `text`      | `string`                                                                                                                                     |         | The text of the help; or the `default` snippet, for formatted content.               |
| `label`     | `string`                                                                                                                                     |         | Accessible name of the button; by default, the `hint.label` text of the UI messages. |
| `placement` | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where the help opens relative to the icon; `"top"` by default.                       |
| `id`        | `string`                                                                                                                                     |         | `id` of the button; by default, one from `useId`.                                    |
| `class`     | `string`                                                                                                                                     |         | Additional classes of the button; the same as `ui.base`.                             |
| `ui`        | `{ base?, icon?, tooltip? }`                                                                                                                 |         | Additional classes of each slot: `base`, `icon`, `tooltip`.                          |

Snippets: `default`.

### UIHoverCard props

| Prop           | Type                                                                                                                                         | Default | Description                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where it opens relative to the trigger; `"bottom"` by default.                                                                        |
| `offset`       | `number`                                                                                                                                     |         | Distance in pixels between the trigger and the card; `8` by default.                                                                  |
| `openDelay`    | `number`                                                                                                                                     |         | Milliseconds the pointer waits on the trigger before opening. By default, the token `--ui-hover-card-open-delay` (`700ms`).           |
| `closeDelay`   | `number`                                                                                                                                     |         | Milliseconds before closing once the pointer and the focus have gone. By default, the token `--ui-hover-card-close-delay` (`300ms`).  |
| `label`        | `string`                                                                                                                                     |         | Accessible name of the card: it makes it a group (`role="group"`) with that `aria-label`. Without it, it has no role.                 |
| `surface`      | `string`                                                                                                                                     |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface of the card; see `UIPopover`. |
| `class`        | `string`                                                                                                                                     |         | Classes of the content, the element with `popover`; the same as `ui.base`.                                                            |
| `triggerClass` | `string`                                                                                                                                     |         | Classes of the trigger `<button>` that Meeko paints; added to `ui.trigger`.                                                           |
| `triggerId`    | `string`                                                                                                                                     |         | `id` of the trigger; by default, one from `useId`. With the `anchor` snippet, the `id` it carries.                                    |
| `model`        | `boolean`                                                                                                                                    | `false` | Model: bind a signal with `model`.                                                                                                    |
| `ui`           | `{ base?, trigger? }`                                                                                                                        |         | Additional classes of each slot: `base`, `trigger`.                                                                                   |

Snippets: `default`, `trigger`, `anchor(trigger)`. Events: `toggle(event)`.

### UIIconButton props

| Prop         | Type                                                                                                                                         | Default  | Description                                                                                                                                                                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`       | `string`                                                                                                                                     |          | Destination URL; renders an `<a>`.                                                                                                                                                                                                                  |
| `to`         | `never`                                                                                                                                      |          | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                            |
| `params`     | `never`                                                                                                                                      |          | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                             |
| `search`     | `never`                                                                                                                                      |          | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                      |
| `resolve`    | `boolean`                                                                                                                                    |          | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`. |
| `type`       | `button \| submit \| reset`                                                                                                                  | `button` | Behavior in a form; `"button"` by default, so it never submits unless asked.                                                                                                                                                                        |
| `disabled`   | `boolean`                                                                                                                                    | `false`  | Disables the native button: it receives neither focus nor clicks.                                                                                                                                                                                   |
| `target`     | `_self \| _blank \| _parent \| _top`                                                                                                         |          | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                            |
| `rel`        | `string`                                                                                                                                     |          | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                |
| `download`   | `string \| boolean`                                                                                                                          |          | Downloads the destination, with the given file name or the server's with `true`.                                                                                                                                                                    |
| `pressed`    | `boolean`                                                                                                                                    |          | State of a toggle: renders `aria-pressed` (`"true"` or `"false"`) and the active look. Without it, the button is not a toggle and has no `aria-pressed`.                                                                                            |
| `variant`    | `soft \| surface \| outline \| solid \| ghost \| subtle`                                                                                     |          | Visual treatment: `solid`, `soft`, `surface`, `outline`, `subtle` or `ghost`; `"ghost"` by default.                                                                                                                                                 |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |          | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`, the accent of the surface it is on, as in `<UIButton>`; `"neutral"` by default.                                                                         |
| `size`       | `xs \| sm \| md \| lg \| xl`                                                                                                                 |          | Size of the control, from `xs` to `xl`; `"md"` by default.                                                                                                                                                                                          |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                                                                   |          | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                                                                    |
| `elevation`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                                                                                  |          | Shadow, from `none` to `2xl`.                                                                                                                                                                                                                       |
| `label`      | `string`                                                                                                                                     |          | Required. Accessible name of the button and text of its tooltip. Required: the icon is not read.                                                                                                                                                    |
| `aria-label` | `never`                                                                                                                                      |          | The accessible name is `label`.                                                                                                                                                                                                                     |
| `icon`       | `UIIconName \| (string & {})`                                                                                                                |          | Name of an icon of the package or `d` stroke of a 16 by 16 `<path>`; without it, the `default` snippet.                                                                                                                                             |
| `tooltip`    | `boolean`                                                                                                                                    | `true`   | With `false`, no tooltip: the accessible name is still `label`. `true` by default.                                                                                                                                                                  |
| `placement`  | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |          | Where the tooltip opens; `"top"` by default.                                                                                                                                                                                                        |
| `loading`    | `boolean`                                                                                                                                    |          | Busy: swaps the icon for the spinner, announces `aria-busy` and blocks the action without taking its focus.                                                                                                                                         |
| `class`      | `string`                                                                                                                                     |          | Additional classes of the button or the link; the same as `ui.base`.                                                                                                                                                                                |
| `ui`         | `{ base?, icon?, tooltip? }`                                                                                                                 |          | Additional classes of each slot: `base`, `icon`, `tooltip`.                                                                                                                                                                                         |
| `attributes` | `HTML`                                                                                                                                       |          | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                      |

Snippets: `default`. Events: `click(event)`.

### UIInput props

| Prop          | Type                                                                                                     | Default | Description                                                                                                                                                                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`        | `xs \| sm \| md \| lg \| xl`                                                                             |         | Height and padding of the control, from `xs` to `xl`, on the `--ui-control-*` tokens; `"md"` by default.                                                                                                                                                                                              |
| `type`        | `number \| search \| time \| text \| month \| email \| password \| url \| tel \| date \| datetime-local` | `text`  | Native type of the field. With `number`, `time` and `month`, the model is still the text of the control (`'42'`, `'09:30'`, `'2026-11'`, or `''` empty or half-typed), like the `model` of an `<input>`: convert it where you use it. `min`, `max`, `step` and `inputmode` are the native attributes. |
| `variant`     | `soft \| surface \| outline \| ghost`                                                                    |         | Visual treatment: `outline` (the usual field), `surface`, `soft` or `ghost` (only the bottom line); `"outline"` by default.                                                                                                                                                                           |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                        |         | Color of the background and the text: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`, the accent of the surface the field is on; `"neutral"` by default. The border is still the one of the controls of its context.                                             |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                                               |         | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                                                                                                                      |
| `invalid`     | `boolean`                                                                                                |         | Marks the field as invalid.                                                                                                                                                                                                                                                                           |
| `describedBy` | `string`                                                                                                 |         | Identifiers of the help messages.                                                                                                                                                                                                                                                                     |
| `field`       | `UIFormField<string>`                                                                                    |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not arrive through props.                                                                                                                    |
| `reveal`      | `boolean`                                                                                                |         | With `type="password"`, a button (`type="button"`, with `aria-pressed`) at the end of the field that switches it between password and text. It waits invisible until hydration. With another `type` it does nothing.                                                                                  |
| `showLabel`   | `string`                                                                                                 |         | Accessible name of the `reveal` button while the password is hidden; by default, the `input.show` message.                                                                                                                                                                                            |
| `hideLabel`   | `string`                                                                                                 |         | Accessible name of the `reveal` button while the password is visible; by default, the `input.hide` message.                                                                                                                                                                                           |
| `class`       | `string`                                                                                                 |         | Additional classes of the `<input>`.                                                                                                                                                                                                                                                                  |
| `model`       | `string`                                                                                                 | ``      | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                    |
| `attributes`  | `HTML`                                                                                                   |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                        |

### UIInputGroup props

| Prop         | Type                                                       | Default | Description                                                                                 |
| ------------ | ---------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `size`       | `xs \| sm \| md \| lg \| xl`                               |         | Size of the complements, from `xs` to `xl`; `"md"` by default. Use the same on the control. |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full` |         | Radius of the outline, from `none` to `full`; `"md"` by default.                            |
| `class`      | `string`                                                   |         | Additional classes of the root element; the same as `ui.base`.                              |
| `ui`         | `{ base?, top?, start?, control?, end?, bottom? }`         |         | Additional classes of each slot: `base`, `top`, `start`, `control`, `end`, `bottom`.        |
| `attributes` | `HTML`                                                     |         | The other attributes, such as `lang` or `dir`, reach the root.                              |

Snippets: `default`, `start`, `end`, `top`, `bottom`.

### UIInputOTP props

| Prop          | Type                                                            | Default | Description                                                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pattern`     | `string`                                                        |         | Regular expression of a single character of the code (`[A-Z0-9]`), which replaces the one of `type`. It is also the native `pattern` of the field: `length` characters that match it. If it is not a valid expression, `type` is used. |
| `class`       | `string`                                                        |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                         |
| `invalid`     | `boolean`                                                       |         | Marks the code as invalid: `aria-invalid` and the danger borders.                                                                                                                                                                      |
| `type`        | `numeric \| alphanumeric`                                       |         | What the code is made of: `numeric` (digits, with the numeric keyboard) or `alphanumeric` (letters and digits); `"numeric"` by default. Whatever does not fit is dropped when typing and pasting.                                      |
| `size`        | `sm \| md \| lg`                                                |         | Size of the boxes: `sm`, `md` or `lg`, on the control heights; `"md"` by default.                                                                                                                                                      |
| `length`      | `number`                                                        |         | Number of boxes of the code; `6` by default, or the sum of `groups` if only that is given.                                                                                                                                             |
| `model:value` | `string`                                                        | ``      | Model: bind a signal with `model:value`.                                                                                                                                                                                               |
| `ui`          | `{ base?, groups?, group?, separator?, slot?, caret?, input? }` |         | Additional classes of each slot: `base`, `groups`, `group`, `separator`, `slot`, `caret`, `input`.                                                                                                                                     |
| `describedBy` | `string`                                                        |         | Identifiers of the help messages (`aria-describedby`).                                                                                                                                                                                 |
| `field`       | `UIFormField<string>`                                           |         | The field of `useForm` (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not come as props.                                                         |
| `groups`      | `readonly number[]`                                             |         | Sizes of the groups of boxes, with a line between them (`[3, 3]` for `123–456`). What the list does not cover makes a last group; without it, a single group.                                                                          |
| `attributes`  | `HTML`                                                          |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                         |

Events: `complete(value)`.

### UIItem props

| Prop           | Type                                                                                                  | Default | Description                                                                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`         | `string`                                                                                              |         | Destination URL.                                                                                                                                                                                                                                    |
| `to`           | `never`                                                                                               |         | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                            |
| `params`       | `never`                                                                                               |         | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                             |
| `search`       | `never`                                                                                               |         | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                      |
| `resolve`      | `boolean`                                                                                             |         | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`. |
| `type`         | `button`                                                                                              |         | With `"button"`, the title is a `<button type="button">` that stretches over the row and emits `click`: a list where a row is chosen. It excludes `href` and `to`.                                                                                  |
| `target`       | `_self \| _blank \| _parent \| _top`                                                                  |         | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                            |
| `rel`          | `string`                                                                                              |         | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                |
| `download`     | `string \| boolean`                                                                                   |         | Downloads the destination, with the given file name or the server's with `true`.                                                                                                                                                                    |
| `title`        | `string`                                                                                              |         | Main text of the row; with `href`, `to` or `type="button"`, the text of the link or the button. The `title` snippet replaces it.                                                                                                                    |
| `description`  | `string`                                                                                              |         | Supporting text, under the title. The `description` snippet replaces it.                                                                                                                                                                            |
| `variant`      | `muted \| default \| outline`                                                                         |         | Treatment: `default`, with no background or border, `outline`, with a border, or `muted`, with a quiet background; `"default"` by default.                                                                                                          |
| `size`         | `sm \| md \| lg`                                                                                      |         | Size: `sm` (compact), `md` or `lg`, the roomy row of an editorial list; `"md"` by default.                                                                                                                                                          |
| `orientation`  | `split \| row`                                                                                        |         | Arrangement of the text: `row`, in one column, or `split`, the title on the left and the description, the free content and the footer on the right from `sm`; `"row"` by default.                                                                   |
| `mediaVariant` | `default \| icon \| plain \| avatar`                                                                  |         | Look of the medium: `default`, a box of the size of `size` in muted text; `plain`, at its own size and in the color of the text; `icon`, a square chip with a border, for a number or an icon, or `avatar`, a round crop; `"default"` by default.   |
| `selected`     | `boolean`                                                                                             |         | Marks the row as the chosen one, with the background of the selection. With `href` or `to` the link takes `aria-current="true"`, and with `type="button"` the button takes `aria-pressed`; without the prop, neither of them.                       |
| `color`        | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                     |         | Color of the selection: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`. Without it, a chosen row uses the neutral background of the selection.                                                                 |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6`                                                                               |         | Level of the heading (`2` to `6`) of the title, so that each row shows in the list of headings. Without it, the title is a `<p>`: choose the level that follows the one of the section where the list is.                                           |
| `as`           | `article \| div \| li`                                                                                |         | Element of the row: `div`, `li` or `article`; `"div"` by default. Inside a `<UIItemGroup>` or a `<ul>` of your own, `li`.                                                                                                                           |
| `class`        | `string`                                                                                              |         | Additional classes of the row; the same as `ui.base`.                                                                                                                                                                                               |
| `ui`           | `{ base?, media?, content?, header?, title?, link?, meta?, description?, extra?, footer?, actions? }` |         | Additional classes of each slot: `base`, `media`, `content`, `header`, `title`, `link`, `meta`, `description`, `extra`, `footer`, `actions`.                                                                                                        |
| `attributes`   | `HTML`                                                                                                |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                      |

Snippets: `media`, `title`, `meta`, `description`, `default`, `footer`, `actions`. Events: `click(event)`.

### UIItemGroup props

| Prop         | Type                        | Default | Description                                                                                                                                                                       |
| ------------ | --------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout`     | `divided \| card \| spaced` |         | Layout: `divided`, rows separated by lines, `card`, inside a box with a border, or `spaced`, with a gap; `"divided"` by default.                                                  |
| `columns`    | `1 \| 2 \| 3`               |         | Columns of the grid: `1`, `2` from `md`, or `3`, two from `md` and three from `lg`; `1` by default. In `divided` each cell opens with its line. Meant for `divided` and `spaced`. |
| `bordered`   | `boolean`                   |         | Adds a line above the first row and another under the last one, for a list between sections. Meant for `divided` and `spaced`.                                                    |
| `flush`      | `boolean`                   |         | Removes the side padding of the rows (`--ui-item-padding-x: 0`): their text lines up with the text around, and the lines still go from edge to edge.                              |
| `as`         | `ol \| ul`                  |         | Element of the list: `ul` or `ol`, when the order of the rows matters; `"ul"` by default.                                                                                         |
| `label`      | `string`                    |         | Accessible name of the list (`aria-label`). Without it, name it with `aria-labelledby` if there is a visible heading.                                                             |
| `class`      | `string`                    |         | Additional classes of the list.                                                                                                                                                   |
| `attributes` | `HTML`                      |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                    |

Snippets: `default`.

### UIKbd props

| Prop        | Type                          | Default | Description                                                                            |
| ----------- | ----------------------------- | ------- | -------------------------------------------------------------------------------------- |
| `class`     | `string`                      |         | Additional classes of the root element; the same as `ui.base`.                         |
| `size`      | `sm \| md`                    |         | Text size: `sm` or `md`; `"md"` by default.                                            |
| `keys`      | `readonly string[]`           |         | The keys of a combination, for example `['⌘', 'K']`. They replace the default snippet. |
| `ui`        | `{ base?, key?, separator? }` |         | Additional classes of each slot: `base`, `key`, `separator`.                           |
| `separator` | `string`                      |         | Text between the keys of a combination; `"+"` by default.                              |

Snippets: `default`.

### UILayoutAuth props

| Prop         | Type                                                                                                    | Default     | Description                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`      | `string`                                                                                                |             | Additional classes of the root element; the same as `ui.base`.                                                                                     |
| `align`      | `start \| center`                                                                                       | `center`    | Alignment of the text of the brand, the heading and the footer: `start` or `center`; `"center"` by default.                                        |
| `width`      | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                                                      |             | Maximum width of the form column, the one of `<UIContainer>`; without it, `--ui-layout-auth-width` (26rem).                                        |
| `layout`     | `split \| centered`                                                                                     | `centered`  | Layout: `centered` (the form in the window) or `split` (two halves from `desktop`, with the `aside` snippet); `"centered"` by default.             |
| `ui`         | `{ base?, skip?, body?, column?, header?, main?, panel?, brand?, heading?, content?, footer?, aside? }` |             | Additional classes of each slot: `base`, `skip`, `body`, `column`, `header`, `main`, `panel`, `brand`, `heading`, `content`, `footer`, `aside`.    |
| `variant`    | `card \| plain`                                                                                         | `plain`     | Surface of the form: `plain` or `card` (a card over a muted background, with the footer outside it); `"plain"` by default.                         |
| `gutter`     | `none \| sm \| md \| lg`                                                                                | `md`        | Minimum side margin, the one of `<UIContainer>`; `"md"` by default.                                                                                |
| `asideSide`  | `start \| end`                                                                                          | `end`       | Side of the `aside` panel with `layout="split"`: `start` or `end`; `"end"` by default. It only changes the columns, not the order of the document. |
| `mainId`     | `string`                                                                                                | `contenido` | `id` of the `<main>`, target of the skip link; `"contenido"` by default.                                                                           |
| `mainLang`   | `string`                                                                                                |             | Language of the content of `<main>`, when it is not the document's.                                                                                |
| `skipLabel`  | `string`                                                                                                |             | Text of the skip link; by default, the one of `ui.messages` in the language of the document.                                                       |
| `attributes` | `HTML`                                                                                                  |             | The other attributes, such as `lang` or `dir`, reach the root.                                                                                     |

Snippets: `header`, `brand`, `heading`, `default`, `footer`, `aside`.

### UILayoutBlog props

| Prop          | Type                                                                                             | Default   | Description                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `class`       | `string`                                                                                         |           | Additional classes of the root element; the same as `ui.base`.                                                                          |
| `width`       | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`                                               | `md`      | Width of the reading column, the one of `<UIContainer>`; `"md"` (48rem) by default.                                                     |
| `as`          | `article \| div`                                                                                 | `article` | Element that wraps the heading and the body: `article` for an entry, `div` for a list; `"article"` by default.                          |
| `ui`          | `{ base?, skip?, header?, main?, footer?, body?, article?, heading?, content?, aside?, after? }` |           | Additional classes of each slot: `base`, `skip`, `header`, `main`, `footer`, `body`, `article`, `heading`, `content`, `aside`, `after`. |
| `gutter`      | `none \| sm \| md \| lg`                                                                         | `md`      | Minimum side margin, the one of `<UIContainer>`; `"md"` by default.                                                                     |
| `sticky`      | `boolean`                                                                                        | `true`    | The `header` zone stays at the top while scrolling; `true` by default.                                                                  |
| `asideSide`   | `start \| end`                                                                                   | `end`     | Side of the side column (`aside` snippet): `start` or `end`; `"end"` by default. Below the `desktop` breakpoint it is hidden.           |
| `mainId`      | `string`                                                                                         |           | `id` of the `<main>`, target of the skip link; `"contenido"` by default.                                                                |
| `mainLang`    | `string`                                                                                         |           | Language of the content of `<main>`, when it is not the document's.                                                                     |
| `skipLabel`   | `string`                                                                                         |           | Text of the skip link; by default, the one of `ui.messages` in the language of the document.                                            |
| `headingSpan` | `content \| full`                                                                                | `content` | Width of the heading: `content` (the reading column) or `full` (over the side column too); `"content"` by default.                      |
| `attributes`  | `HTML`                                                                                           |           | The other attributes, such as `lang` or `dir`, reach the root.                                                                          |

Snippets: `header`, `heading`, `default`, `aside`, `after`, `footer`.

### UILayoutChat props

| Prop         | Type                                                          | Default     | Description                                                                                                                      |
| ------------ | ------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `embedded`   | `boolean`                                                     | `false`     | Fills its parent (`h-full`) instead of the window, with the messages zone as a `<section>` and no skip link; `false` by default. |
| `width`      | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`            | `md`        | Reading width of the messages and of the composer, the one of `<UIContainer>`; `"md"` by default.                                |
| `gutter`     | `none \| sm \| md \| lg`                                      | `md`        | Minimum side margin of the messages and of the composer, the one of `<UIContainer>`; `"md"` by default.                          |
| `sidebarId`  | `string`                                                      |             | `id` of the `<UISidebar>` of the `sidebar` zone: the top bar paints, on a narrow screen, the button that opens its panel.        |
| `menuLabel`  | `string`                                                      |             | Accessible name of the `sidebarId` button; by default, `sidebar.open` of the messages.                                           |
| `label`      | `string`                                                      |             | Accessible name of the messages zone with `embedded` (the `<section>`); without it, it has no name.                              |
| `mainId`     | `string`                                                      | `contenido` | `id` of the `<main>`, target of the skip link; `"contenido"` by default. No effect with `embedded`.                              |
| `mainLang`   | `string`                                                      |             | Language of the messages zone, when it is not the document's.                                                                    |
| `skipLabel`  | `string`                                                      |             | Text of the skip link; by default, the one of `ui.messages` in the language of the document.                                     |
| `class`      | `string`                                                      |             | Additional classes of the root element; the same as `ui.base`.                                                                   |
| `ui`         | `{ base?, skip?, column?, header?, menu?, main?, composer? }` |             | Additional classes of each slot: `base`, `skip`, `column`, `header`, `menu`, `main`, `composer`.                                 |
| `attributes` | `HTML`                                                        |             | The other attributes, such as `lang` or `dir`, reach the root.                                                                   |

Snippets: `sidebar`, `header`, `default`, `composer`.

### UILayoutDashboard props

| Prop         | Type                                                         | Default     | Description                                                                                                               |
| ------------ | ------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `scroll`     | `main \| page`                                               |             | What scrolls: `"page"` (the default) or `"main"` (only `<main>` scrolls).                                                 |
| `width`      | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`           | `full`      | Maximum width of the content, the one of `<UIContainer>`; `"full"` by default.                                            |
| `gutter`     | `none \| sm \| md \| lg`                                     | `md`        | Side margin of the content, the one of `<UIContainer>`; `"md"` by default.                                                |
| `flush`      | `boolean`                                                    |             | No side margin or vertical padding, and the content at the full available height; `false` by default.                     |
| `sidebarId`  | `string`                                                     |             | `id` of the `<UISidebar>` of the `sidebar` zone: the top bar paints, on a narrow screen, the button that opens its panel. |
| `menuLabel`  | `string`                                                     |             | Accessible name of the `sidebarId` button; by default, `sidebar.open` of the messages.                                    |
| `mainId`     | `string`                                                     | `contenido` | `id` of the `<main>`, target of the skip link; `"contenido"` by default.                                                  |
| `mainLang`   | `string`                                                     |             | Language of the content of `<main>`, when it is not the document's.                                                       |
| `skipLabel`  | `string`                                                     |             | Text of the skip link; by default, the one of `ui.messages` in the language of the document.                              |
| `class`      | `string`                                                     |             | Additional classes of the root element; the same as `ui.base`.                                                            |
| `ui`         | `{ base?, skip?, column?, header?, menu?, main?, content? }` |             | Additional classes of each slot: `base`, `skip`, `column`, `header`, `menu`, `main`, `content`.                           |
| `attributes` | `HTML`                                                       |             | The other attributes, such as `lang` or `dir`, reach the root.                                                            |

Snippets: `sidebar`, `header`, `default`.

### UILayoutDefault props

| Prop         | Type                                               | Default     | Description                                                                                  |
| ------------ | -------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| `mainId`     | `string`                                           | `contenido` | `id` of the `<main>`, target of the skip link; `"contenido"` by default.                     |
| `mainLang`   | `string`                                           |             | Language of the content of `<main>`, when it is not the document's.                          |
| `skipLabel`  | `string`                                           |             | Text of the skip link; by default, the one of `ui.messages` in the language of the document. |
| `class`      | `string`                                           |             | Additional classes of the root element; the same as `ui.base`.                               |
| `ui`         | `{ base?, skip?, header?, body?, main?, footer? }` |             | Additional classes of each slot: `base`, `skip`, `header`, `body`, `main`, `footer`.         |
| `attributes` | `HTML`                                             |             | The other attributes, such as `lang` or `dir`, reach the root.                               |

Snippets: `header`, `sidebar`, `default`, `footer`.

### UILayoutLanding props

| Prop         | Type                                        | Default     | Description                                                                                                                                                                                                                                                                                                                            |
| ------------ | ------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sticky`     | `boolean`                                   | `true`      | The `header` zone stays at the top while scrolling; `true` by default.                                                                                                                                                                                                                                                                 |
| `overlay`    | `boolean`                                   | `false`     | The header takes no room and sits, transparent and borderless, over the start of the content; `false` by default. The first section reserves its height with `offsetHeader` of `<UISection>`; over a dark hero, `<UIHeader data-theme="dark">` gives the light text. With `sticky` it is fixed and gets its background back on scroll. |
| `mainId`     | `string`                                    | `contenido` | `id` of the `<main>`, target of the skip link; `"contenido"` by default.                                                                                                                                                                                                                                                               |
| `mainLang`   | `string`                                    |             | Language of the content of `<main>`, when it is not the document's.                                                                                                                                                                                                                                                                    |
| `skipLabel`  | `string`                                    |             | Text of the skip link; by default, the one of `ui.messages` in the language of the document.                                                                                                                                                                                                                                           |
| `class`      | `string`                                    |             | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                         |
| `ui`         | `{ base?, skip?, header?, main?, footer? }` |             | Additional classes of each slot: `base`, `skip`, `header`, `main`, `footer`.                                                                                                                                                                                                                                                           |
| `attributes` | `HTML`                                      |             | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                                         |

Snippets: `header`, `default`, `footer`.

### UILink props

| Prop         | Type                                                                              | Default | Description                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`       | `string`                                                                          |         | Destination URL.                                                                                                                                                                                                                                                                                                    |
| `to`         | `never`                                                                           |         | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                                                                                            |
| `params`     | `never`                                                                           |         | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                                                                                             |
| `search`     | `never`                                                                           |         | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                                                                                      |
| `resolve`    | `boolean`                                                                         |         | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`.                                                                 |
| `target`     | `_self \| _blank \| _parent \| _top`                                              |         | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                                                                                            |
| `rel`        | `string`                                                                          |         | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                                                                                |
| `download`   | `string \| boolean`                                                               |         | Downloads the destination, with the given file name or the server's with `true`.                                                                                                                                                                                                                                    |
| `variant`    | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |         | Visual treatment: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` or `link`; `"solid"` by default.                                                                                                                                                                                                         |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`; `"primary"` by default. `auto` is the accent of the surface it is on: the primary on the page and on a neutral card, the contrast color on a solid card (a light button on a violet card) and the scale of a soft card. |
| `size`       | `xs \| sm \| md \| lg \| xl`                                                      |         | Size of the control, from `xs` to `xl`; `"md"` by default.                                                                                                                                                                                                                                                          |
| `radius`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |         | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                                                                                                                                    |
| `width`      | `auto \| full`                                                                    |         | Width: `auto` (that of its content) or `full` (that of its container).                                                                                                                                                                                                                                              |
| `elevation`  | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |         | Shadow, from `none` to `2xl`.                                                                                                                                                                                                                                                                                       |
| `class`      | `string`                                                                          |         | Additional classes, merged after those of the recipe: they win in a conflict.                                                                                                                                                                                                                                       |
| `ariaLabel`  | `string`                                                                          |         | Accessible name when the visible content is not enough; the same as `aria-label`.                                                                                                                                                                                                                                   |
| `attributes` | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                      |

Snippets: `default`. Events: `click(event)`.

### UILinkCard props

| Prop          | Type                                                                              | Default | Description                                                                                                                                                                                                                                                                                      |
| ------------- | --------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `href`        | `string`                                                                          |         | Destination URL.                                                                                                                                                                                                                                                                                 |
| `to`          | `never`                                                                           |         | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                                                                         |
| `params`      | `never`                                                                           |         | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                                                                          |
| `search`      | `never`                                                                           |         | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                                                                   |
| `resolve`     | `boolean`                                                                         |         | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`.                                              |
| `target`      | `_self \| _blank \| _parent \| _top`                                              |         | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                                                                         |
| `rel`         | `string`                                                                          |         | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                                                             |
| `download`    | `string \| boolean`                                                               |         | Downloads the destination, with the given file name or the server's with `true`.                                                                                                                                                                                                                 |
| `variant`     | `soft \| surface \| outline \| solid \| subtle \| plain \| glass`                 |         | Visual treatment, as in `<UICard>`; `"surface"` by default.                                                                                                                                                                                                                                      |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color, as in `<UICard>` (also `auto`); `"neutral"` by default.                                                                                                                                                                                                                                   |
| `surface`     | `string`                                                                          |         | Any background color (a CSS color), as `surface` in `<UICard>`: the card is a solid of that color (`variant="solid"` with the `tone-custom` tone, from `--ui-tone-source`), with the text that contrasts with it most and a stronger tone under the pointer. It wins over `variant` and `color`. |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |         | Radius of the outline, from `none` to `full`; `"lg"` by default.                                                                                                                                                                                                                                 |
| `elevation`   | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |         | Shadow, from `none` to `2xl`.                                                                                                                                                                                                                                                                    |
| `title`       | `string`                                                                          |         | Required. Main text of the card.                                                                                                                                                                                                                                                                 |
| `description` | `string`                                                                          |         | Supporting text, under the title.                                                                                                                                                                                                                                                                |
| `class`       | `string`                                                                          |         | Additional classes of the `<a>`; the same as `ui.base`.                                                                                                                                                                                                                                          |
| `ui`          | `{ base?, title?, description?, content? }`                                       |         | Additional classes of each slot: `base`, `title`, `description`, `content`.                                                                                                                                                                                                                      |
| `attributes`  | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                   |

Snippets: `default`. Events: `click(event)`.

### UILocaleSuggestion props

| Prop        | Type                                               | Default | Description                                                                                                                                                                                                                                                                                                       |
| ----------- | -------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`     | `readonly UILocaleItem[]`                          |         | Required. Languages.                                                                                                                                                                                                                                                                                              |
| `suggested` | `string`                                           |         | Code of the language on offer; by default, the first one that is not the current one.                                                                                                                                                                                                                             |
| `label`     | `string`                                           |         | `aria-label` of the notice.                                                                                                                                                                                                                                                                                       |
| `message`   | `string`                                           |         | Text of the notice.                                                                                                                                                                                                                                                                                               |
| `goLabel`   | `string`                                           |         | Text of the link.                                                                                                                                                                                                                                                                                                 |
| `stayLabel` | `string`                                           |         | Text of the button to stay.                                                                                                                                                                                                                                                                                       |
| `surface`   | `string`                                           |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the notice is a solid of that color, with the text that contrasts with it most, and what it holds takes colors derived from it, instead of those of the raised surface. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `class`     | `string`                                           |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                    |
| `ui`        | `{ base?, icon?, message?, actions?, go?, stay? }` |         | Additional classes of each slot: `base`, `icon`, `message`, `actions`, `go`, `stay`.                                                                                                                                                                                                                              |

Events: `stay`.

### UILocaleSwitcher props

| Prop    | Type                      | Default | Description                                                    |
| ------- | ------------------------- | ------- | -------------------------------------------------------------- |
| `items` | `readonly UILocaleItem[]` |         | Required. Languages.                                           |
| `label` | `string`                  |         | `aria-label` of the navigation.                                |
| `class` | `string`                  |         | Additional classes of the root element; the same as `ui.base`. |
| `ui`    | `{ base?, link? }`        |         | Additional classes of each slot: `base`, `link`.               |

### UIMarkdownEditor props

| Prop          | Type                                                                                                                 | Default  | Description                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                                                                                             |          | Required. Accessible name and visible label of the editor.                                                                                                    |
| `id`          | `string`                                                                                                             |          | `id` of the text area of the code mode.                                                                                                                       |
| `readonly`    | `boolean`                                                                                                            |          | It can be read and selected, but not changed.                                                                                                                 |
| `disabled`    | `boolean`                                                                                                            |          | Like `readonly`, and it also looks disabled.                                                                                                                  |
| `describedBy` | `string`                                                                                                             |          | `id` of the text that describes the editor, like the one of `<UIField>`.                                                                                      |
| `placeholder` | `string`                                                                                                             |          | Text of the empty document, if you do not want the one of `ui.messages`.                                                                                      |
| `class`       | `string`                                                                                                             |          | Additional classes of the root element; the same as `ui.base`.                                                                                                |
| `model`       | `string`                                                                                                             | ``       | Model: bind a signal with `model`.                                                                                                                            |
| `model:mode`  | `UIMarkdownEditorMode`                                                                                               | `visual` | Model: bind a signal with `model:mode`.                                                                                                                       |
| `ui`          | `{ base?, bar?, label?, tools?, modes?, mode?, notice?, surface?, marker?, markerText?, markerLine?, host?, code? }` |          | Additional classes of each slot: `base`, `bar`, `label`, `tools`, `modes`, `mode`, `notice`, `surface`, `marker`, `markerText`, `markerLine`, `host`, `code`. |

Snippets: `tools`.

### UIMarker props

| Prop         | Type                              | Default | Description                                                                                     |
| ------------ | --------------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| `variant`    | `border \| default \| separator`  |         | Treatment: `default`, `border` or `separator`; `"default"` by default.                          |
| `label`      | `string`                          |         | Text of the marker, if the default snippet is not used.                                         |
| `icon`       | `UIIconName \| (string & {})`     |         | Name of an icon of the package or the `d` of a 16 by 16 `<path>`; decorative.                   |
| `status`     | `boolean`                         |         | Live marker: `role="status"`, so a change of its text is announced without moving the focus.    |
| `indicator`  | `dots \| spinner`                 |         | Animated, decorative indicator after the text: three dots or a `<UISpinner>`. Without it, none. |
| `class`      | `string`                          |         | Additional classes of the root; the same as `ui.base`.                                          |
| `ui`         | `{ base?, icon?, label?, dots? }` |         | Additional classes of each slot: `base`, `icon`, `label`, `dots`.                               |
| `attributes` | `HTML`                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                  |

Snippets: `default`, `icon`.

### UIMenu props

| Prop           | Type                                                                                                                                         | Default | Description                                                                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model`        | `boolean`                                                                                                                                    | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                        |
| `ui`           | `{ base?, trigger?, chevron?, item?, icon?, label?, shortcut?, separator? }`                                                                 |         | Additional classes of each slot: `base`, `trigger`, `chevron`, `item`, `icon`, `label`, `shortcut`, `separator`.                                                                                                                                                                          |
| `items`        | `readonly UIMenuEntry[]`                                                                                                                     |         | Items and separators, in order; those of the `default` snippet go after them.                                                                                                                                                                                                             |
| `triggerLabel` | `string`                                                                                                                                     |         | Text of the trigger button, followed by a chevron.                                                                                                                                                                                                                                        |
| `ariaLabel`    | `string`                                                                                                                                     |         | Accessible name of the trigger. Without `triggerLabel` or a `trigger` snippet, by default the `menu.trigger` text of the messages (“More actions”).                                                                                                                                       |
| `label`        | `string`                                                                                                                                     |         | `aria-label` of the list. Without it, the menu is named by its trigger.                                                                                                                                                                                                                   |
| `variant`      | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                                                                             |         | Look of the trigger, that of `<UIButton>`: `"surface"` by default, `"ghost"` on the icon-only one.                                                                                                                                                                                        |
| `color`        | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                                            |         | Color of the trigger, that of `<UIButton>`; `"neutral"` by default.                                                                                                                                                                                                                       |
| `size`         | `xs \| sm \| md \| lg \| xl`                                                                                                                 |         | Size of the trigger; `"md"` by default.                                                                                                                                                                                                                                                   |
| `disabled`     | `boolean`                                                                                                                                    |         | Disables the trigger.                                                                                                                                                                                                                                                                     |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where it opens relative to the trigger; `"bottom-start"` by default.                                                                                                                                                                                                                      |
| `offset`       | `number`                                                                                                                                     |         | Distance in pixels between the trigger and the list; `4` by default.                                                                                                                                                                                                                      |
| `triggerId`    | `string`                                                                                                                                     |         | `id` of the trigger; by default, one from `useId`. With the `anchor` snippet, the `id` it carries.                                                                                                                                                                                        |
| `surface`      | `string`                                                                                                                                     |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface of the list. It goes in `--ui-surface-source`; see `UIPopover`. The `danger` and `auto` items take the scale of their tone, which does not change with it: use it with `neutral`. |
| `class`        | `string`                                                                                                                                     |         | Additional classes of the list, the element with `popover`; the same as `ui.base`.                                                                                                                                                                                                        |

Snippets: `default`, `trigger`, `anchor(trigger)`, `item(item)`. Events: `select(item)`.

### UIMenubar props

| Prop            | Type                                                                                                                                           | Default | Description                                                                                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `menus`         | `readonly UIMenubarMenu[]`                                                                                                                     |         | Required. The menus of the bar, in order.                                                                                                                                                 |
| `label`         | `string`                                                                                                                                       |         | `aria-label` of the bar; by default the `menubar.label` text of the messages (“Application menu”).                                                                                        |
| `class`         | `string`                                                                                                                                       |         | Additional classes of the bar; the same as `ui.base`.                                                                                                                                     |
| `model:checked` | `MenubarChecked`                                                                                                                               | `{}`    | Model: bind a signal with `model:checked`.                                                                                                                                                |
| `model:radio`   | `MenubarRadio`                                                                                                                                 | `{}`    | Model: bind a signal with `model:radio`.                                                                                                                                                  |
| `ui`            | `{ base?, wrapper?, trigger?, menu?, submenu?, item?, icon?, label?, shortcut?, separator?, group?, groupLabel?, indicator?, dot?, chevron? }` |         | Additional classes of each slot: `base`, `wrapper`, `trigger`, `menu`, `submenu`, `item`, `icon`, `label`, `shortcut`, `separator`, `group`, `groupLabel`, `indicator`, `dot`, `chevron`. |

Events: `select(item)`.

### UIMessage props

| Prop         | Type                                                                                       | Default | Description                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `align`      | `start \| end`                                                                             |         | Side of the author: `start` or `end`; `"start"` by default.                                                                      |
| `author`     | `string`                                                                                   |         | Name of the author: shown in the header, gives the initials of the avatar and names the article.                                 |
| `avatar`     | `string`                                                                                   |         | URL of the photo of the avatar; without it, the initials of `author`.                                                            |
| `time`       | `string \| Date`                                                                           |         | Date and time of the message, in ISO 8601 (`2026-12-04T14:03:00Z`) or a `Date`.                                                  |
| `timeFormat` | `time \| datetime \| relative \| date`                                                     | `time`  | How `time` is written: `time` (the default), `date`, `datetime` or `relative` ("5 minutes ago"; computed on hydration).          |
| `timeZone`   | `string`                                                                                   |         | IANA time zone `time` is written in (`Europe/Madrid`); without it, UTC on the server and that of the browser on hydration.       |
| `status`     | `sending \| sent \| delivered \| read \| failed`                                           |         | Delivery state, for your own message: `sending`, `sent`, `delivered`, `read` or `failed`. It is written in the footer.           |
| `continued`  | `boolean`                                                                                  |         | A message that follows another one of the same author: no avatar (its space is kept) and the header only for screen readers.     |
| `label`      | `string`                                                                                   |         | Accessible name of the article when there is no `author`.                                                                        |
| `class`      | `string`                                                                                   |         | Additional classes of the `<article>`; the same as `ui.base`.                                                                    |
| `ui`         | `{ base?, avatar?, body?, header?, author?, time?, content?, footer?, status?, actions? }` |         | Additional classes of each slot: `base`, `avatar`, `body`, `header`, `author`, `time`, `content`, `footer`, `status`, `actions`. |
| `attributes` | `HTML`                                                                                     |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                   |

Snippets: `default`, `avatar`, `header`, `footer`, `actions`.

### UIMessageScroller props

| Prop          | Type                                                                                       | Default | Description                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`       | `readonly Item[]`                                                                          |         | The messages, painted by the `item` snippet. Without them, the children of the default snippet are the messages.                                                                                                  |
| `by`          | `string \| ((item: Item, index: number) => string \| number)`                              |         | What is the key of each item: the name of a property (`"id"` by default) or a function that returns it.                                                                                                           |
| `position`    | `start \| end`                                                                             |         | Where it starts: `end` (the default), at the last message, with a `column-reverse` box that does it without JavaScript; or `start`, at the first one.                                                             |
| `maxHeight`   | `none \| sm \| md \| lg \| xl`                                                             |         | Maximum height from the scale of tokens of `UIScrollArea`: `sm`, `md`, `lg`, `xl` or `none`, which fills its container (`h-full`: the container needs a height) or takes the one of a class; `"none"` by default. |
| `label`       | `string`                                                                                   |         | Accessible name of the log (`aria-label`); by default, the `messageScroller.label` message.                                                                                                                       |
| `labelledBy`  | `string`                                                                                   |         | `aria-labelledby` of the log, if a visible heading already names it; it replaces `label`.                                                                                                                         |
| `loading`     | `boolean`                                                                                  |         | There is a history to load: it is being requested. It pauses the `top` event, shows an indicator and silences the announcement of what is inserted.                                                               |
| `hasMore`     | `boolean`                                                                                  |         | `false` if there are no older messages left: it stops emitting `top`; `true` by default.                                                                                                                          |
| `counter`     | `boolean`                                                                                  | `true`  | Counts the messages that arrive while the reader is above and shows it in the «Scroll to latest» button; `true` by default.                                                                                       |
| `class`       | `string`                                                                                   |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                    |
| `model:atEnd` | `boolean`                                                                                  | `true`  | Model: bind a signal with `model:atEnd`.                                                                                                                                                                          |
| `ui`          | `{ base?, scroller?, list?, sentinel?, controls?, button?, count?, loading?, indicator? }` |         | Additional classes of each slot: `base`, `scroller`, `list`, `sentinel`, `controls`, `button`, `count`, `loading`, `indicator`.                                                                                   |
| `attributes`  | `HTML`                                                                                     |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                    |

Snippets: `item(item, index)`, `default`. Events: `top`.

### UIModal props

| Prop              | Type                                                                | Default | Description                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`           | `string`                                                            |         | Required. Accessible name of the dialog.                                                                                                                                                                                                                                                                          |
| `description`     | `string`                                                            |         | Description associated through `aria-describedby`.                                                                                                                                                                                                                                                                |
| `size`            | `sm \| md \| lg`                                                    |         | Maximum width of the dialog; `md` by default.                                                                                                                                                                                                                                                                     |
| `closeOnEscape`   | `boolean`                                                           |         | Allows dismissing with Escape; `true` by default.                                                                                                                                                                                                                                                                 |
| `closeOnBackdrop` | `boolean`                                                           |         | Allows dismissing with a click on the backdrop; `true` by default.                                                                                                                                                                                                                                                |
| `closeButton`     | `boolean`                                                           |         | Shows the close button; `true` by default.                                                                                                                                                                                                                                                                        |
| `closeLabel`      | `string`                                                            |         | Accessible name of the close button; uses the UI messages by default.                                                                                                                                                                                                                                             |
| `surface`         | `string`                                                            |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the dialog is a solid of that color, with the text that contrasts with it most, and what it holds takes colors derived from it, instead of those of the raised surface. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `class`           | `string`                                                            |         | Additional classes of the `<dialog>`; the same as `ui.base`.                                                                                                                                                                                                                                                      |
| `model`           | `boolean`                                                           | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                                |
| `ui`              | `{ base?, heading?, title?, description?, close?, body?, footer? }` |         | Additional classes of each slot: `base`, `heading`, `title`, `description`, `close`, `body`, `footer`.                                                                                                                                                                                                            |

Snippets: `default`, `footer`. Events: `dismiss(reason)`.

### UINavigationMenu props

| Prop          | Type                                                                                                     | Default | Description                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`       | `readonly UINavigationMenuItem[]`                                                                        |         | Required. The elements of the bar: links and panels, in order.                                                                                        |
| `label`       | `string`                                                                                                 |         | `aria-label` of the navigation; by default the `navigationMenu.label` text of the messages (“Main navigation”).                                       |
| `current`     | `string`                                                                                                 |         | Current path, to mark with `aria-current="page"` the links with an `href` that match it. Those with `to` follow the active route.                     |
| `openOnHover` | `boolean`                                                                                                |         | Opens the panel when the pointer reaches its button, after `delay`, and closes it when the pointer leaves, after `closeDelay`, unless it was clicked. |
| `delay`       | `number`                                                                                                 |         | Milliseconds that `openOnHover` waits before opening; `150` by default.                                                                               |
| `closeDelay`  | `number`                                                                                                 |         | Milliseconds that `openOnHover` waits before closing, to cross the gap to the panel; `200` by default.                                                |
| `class`       | `string`                                                                                                 |         | Additional classes of the `<nav>`; the same as `ui.base`. With `<UIHeader>`, `max-tablet:hidden` hides it on a narrow screen.                         |
| `ui`          | `{ base?, list?, item?, link?, trigger?, chevron?, panel?, grid?, entry?, icon?, title?, description? }` |         | Additional classes of each slot: `base`, `list`, `item`, `link`, `trigger`, `chevron`, `panel`, `grid`, `entry`, `icon`, `title`, `description`.      |

Snippets: `panel(item)`.

### UINavigationTabs props

| Prop      | Type                              | Default | Description                                                                                |
| --------- | --------------------------------- | ------- | ------------------------------------------------------------------------------------------ |
| `items`   | `readonly UINavigationTabsItem[]` |         | Required. Links.                                                                           |
| `layout`  | `underline \| segmented`          |         | Layout: an underlined row (`underline`, the default) or a segmented control (`segmented`). |
| `current` | `string`                          |         | Current route, to mark the link with `aria-current="page"`.                                |
| `label`   | `string`                          |         | `aria-label` of the navigation.                                                            |
| `class`   | `string`                          |         | Additional classes of the root element; the same as `ui.base`.                             |
| `ui`      | `{ base?, link?, indicator? }`    |         | Additional classes of each slot: `base`, `link`, `indicator`.                              |

Events: `select(event, item)`.

### UINavigationTree props

| Prop            | Type                                                                            | Default | Description                                                                                                          |
| --------------- | ------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `groups`        | `readonly UINavigationTreeGroup[]`                                              |         | Required. Groups of links.                                                                                           |
| `current`       | `string`                                                                        |         | Current route, to mark the link with `aria-current="page"`.                                                          |
| `label`         | `string`                                                                        |         | `aria-label` of the navigation.                                                                                      |
| `collapsible`   | `boolean`                                                                       | `true`  | The groups fold; `true` by default.                                                                                  |
| `featuredLabel` | `string`                                                                        |         | Label of a link with `featured`.                                                                                     |
| `emptyText`     | `string`                                                                        |         | Message without groups; the `empty` snippet replaces it.                                                             |
| `class`         | `string`                                                                        |         | Additional classes of the root element; the same as `ui.base`.                                                       |
| `ui`            | `{ base?, group?, title?, titleText?, chevron?, list?, link?, label?, empty? }` |         | Additional classes of each slot: `base`, `group`, `title`, `titleText`, `chevron`, `list`, `link`, `label`, `empty`. |

Snippets: `item(item, current)`, `icon(entry)`, `empty`.

### UINumberInput props

| Prop            | Type                                                                              | Default   | Description                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`          | `xs \| sm \| md \| lg \| xl`                                                      |           | Height of the field and side of the buttons, from `xs` to `xl`, as in `<UIInput>`; `"md"` by default.                                                                                              |
| `min`           | `number`                                                                          |           | Minimum value; it disables «Decrease» when reached.                                                                                                                                                |
| `max`           | `number`                                                                          |           | Maximum value; it disables «Increase» when reached.                                                                                                                                                |
| `step`          | `number`                                                                          | `1`       | Increment of the buttons and of the arrow keys, and the grid of valid values; `1` by default.                                                                                                      |
| `inputmode`     | `numeric \| decimal`                                                              | `decimal` | Suggested virtual keyboard: `decimal` or `numeric`; `"decimal"` by default.                                                                                                                        |
| `variant`       | `soft \| surface \| outline \| ghost`                                             |           | Visual treatment of the field: `outline` (the default), `surface`, `soft` or `ghost`, as in `<UIInput>`.                                                                                           |
| `color`         | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |           | Color of the field, as in `<UIInput>`; `"neutral"` by default.                                                                                                                                     |
| `radius`        | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |           | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                   |
| `invalid`       | `boolean`                                                                         |           | Marks the field as invalid.                                                                                                                                                                        |
| `describedBy`   | `string`                                                                          |           | Identifiers of the help messages.                                                                                                                                                                  |
| `field`         | `UIFormField<null \| number>`                                                     |           | The field of `useForm` (`form.field('x')`): its signal, a `number \| null`, replaces the model, and gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not arrive by props. |
| `decreaseLabel` | `string`                                                                          |           | Accessible name of the button that decreases the value; by default, the message `numberInput.decrease`.                                                                                            |
| `increaseLabel` | `string`                                                                          |           | Accessible name of the button that increases the value; by default, the message `numberInput.increase`.                                                                                            |
| `class`         | `string`                                                                          |           | Additional classes of the `<input>`; the same as `ui.input`.                                                                                                                                       |
| `model`         | `null \| number`                                                                  | `null`    | Model: bind a signal with `model`.                                                                                                                                                                 |
| `ui`            | `{ base?, input?, stepper?, button? }`                                            |           | Additional classes of each slot: `base`, `input`, `stepper`, `button`.                                                                                                                             |
| `attributes`    | `HTML`                                                                            |           | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                     |

### UIPage props

| Prop         | Type                                                               | Default     | Description                                                                                            |
| ------------ | ------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------ |
| `layout`     | `docs \| dashboard \| landing`                                     | `docs`      | Distribution of the columns: `docs`, `dashboard` or `landing`.                                         |
| `mainId`     | `string`                                                           | `contenido` | `id` of the `<main>`, target of the skip link; `"contenido"` by default.                               |
| `mainLang`   | `string`                                                           |             | Language of the content of `<main>`, when it is not the document's.                                    |
| `skipLabel`  | `string`                                                           |             | Text of the skip link; by default, the one of `ui.messages` in the language of the document.           |
| `class`      | `string`                                                           |             | Additional classes of the root element; the same as `ui.base`.                                         |
| `ui`         | `{ base?, skip?, notices?, bar?, body?, sidebar?, main?, aside? }` |             | Additional classes of each slot: `base`, `skip`, `notices`, `bar`, `body`, `sidebar`, `main`, `aside`. |
| `attributes` | `HTML`                                                             |             | The other attributes, such as `lang` or `dir`, reach the root.                                         |

Snippets: `default`, `header`, `notices`, `bar`, `sidebar`, `aside`, `footer`.

### UIPageHeader props

| Prop          | Type                                                     | Default | Description                                                                                |
| ------------- | -------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------ |
| `title`       | `string`                                                 |         | Title of the page; the `title` snippet can replace it.                                     |
| `headingId`   | `string`                                                 |         | Identifier of the title, to reference it with aria-labelledby.                             |
| `description` | `string`                                                 |         | Text under the title.                                                                      |
| `layout`      | `docs \| dashboard \| landing`                           | `docs`  | Layout of the page, which sets the size of the title and the border; `"docs"` by default.  |
| `class`       | `string`                                                 |         | Additional classes of the root element; the same as `ui.base`.                             |
| `ui`          | `{ base?, row?, text?, title?, description?, actions? }` |         | Additional classes of each slot: `base`, `row`, `text`, `title`, `description`, `actions`. |

Snippets: `default`, `title`, `breadcrumb`, `actions`.

### UIPageNavigation props

| Prop            | Type                                     | Default | Description                                                               |
| --------------- | ---------------------------------------- | ------- | ------------------------------------------------------------------------- |
| `previous`      | `UINavigationLink`                       |         | Previous page.                                                            |
| `next`          | `UINavigationLink`                       |         | Next page.                                                                |
| `label`         | `string`                                 |         | `aria-label` of the navigation.                                           |
| `previousLabel` | `string`                                 |         | Text above the previous link.                                             |
| `nextLabel`     | `string`                                 |         | Text above the next link.                                                 |
| `class`         | `string`                                 |         | Additional classes of the root element; the same as `ui.base`.            |
| `ui`            | `{ base?, link?, hint?, label?, icon? }` |         | Additional classes of each slot: `base`, `link`, `hint`, `label`, `icon`. |

### UIPagination props

| Prop            | Type                                                                          | Default | Description                                                                                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shown`         | `number`                                                                      |         | Visible items.                                                                                                                                                                                                  |
| `total`         | `number`                                                                      |         | Total items.                                                                                                                                                                                                    |
| `countText`     | `string`                                                                      |         | Text of the count, already formatted; it wins over `shown` and `total`.                                                                                                                                         |
| `hasMore`       | `boolean`                                                                     |         | There is more to load; by default, whether `shown` is less than `total`.                                                                                                                                        |
| `busy`          | `boolean`                                                                     |         | A load is in progress: the action (or, in the numbered mode, each page and control) is announced as busy with `aria-disabled`, keeps the focus and ignores clicks.                                              |
| `moreLink`      | `UILinkTarget`                                                                |         | Target of the action, if it is a link.                                                                                                                                                                          |
| `loadMoreLabel` | `string`                                                                      |         | Text of the action.                                                                                                                                                                                             |
| `loadingLabel`  | `string`                                                                      |         | Text of the action with `busy`.                                                                                                                                                                                 |
| `pageCount`     | `number`                                                                      |         | Number of pages; turns on the numbered mode. Without it, with `pageSize`, it is computed from `total`.                                                                                                          |
| `pageSize`      | `number`                                                                      |         | Items per page; turns on the numbered mode. With `total`, it gives the number of pages and the count “11–20 of 57”.                                                                                             |
| `siblings`      | `number`                                                                      |         | Numbered mode: pages next to the current one on each side, before an ellipsis. `1` by default.                                                                                                                  |
| `edges`         | `boolean`                                                                     |         | Numbered mode: adds the controls for the first and the last page.                                                                                                                                               |
| `pageLink`      | `(page: number) => UILinkTarget`                                              |         | Numbered mode: the target of each page. With it, the pages are links (`href` or `to` with `params` and `search`), which navigate without JavaScript; without it, they are buttons that change the `page` model. |
| `disabled`      | `boolean`                                                                     |         | Numbered mode: disables the pages and the controls.                                                                                                                                                             |
| `label`         | `string`                                                                      |         | `aria-label` of the navigation.                                                                                                                                                                                 |
| `class`         | `string`                                                                      |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                  |
| `model:page`    | `number`                                                                      | `1`     | Model: bind a signal with `model:page`.                                                                                                                                                                         |
| `ui`            | `{ base?, count?, action?, list?, item?, page?, control?, icon?, ellipsis? }` |         | Additional classes of each slot: `base`, `count`, `action`, `list`, `item`, `page`, `control`, `icon`, `ellipsis`.                                                                                              |

Snippets: `default`. Events: `loadMore`, `change(page)`.

### UIPopover props

| Prop           | Type                                                                                                                                         | Default | Description                                                                                                                                                                                                                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`         | `auto \| manual \| hint`                                                                                                                     |         | `"auto"` (the default), `"manual"` or `"hint"`; see {@link PopoverMode}.                                                                                                                                                                                                                                 |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where it opens relative to the trigger; `"bottom-start"` by default.                                                                                                                                                                                                                                     |
| `offset`       | `number`                                                                                                                                     |         | Distance in pixels between the trigger and the content; `0` by default.                                                                                                                                                                                                                                  |
| `role`         | `dialog \| menu \| tooltip`                                                                                                                  |         | ARIA pattern of the content; with `mode="hint"`, `"tooltip"` by default.                                                                                                                                                                                                                                 |
| `label`        | `string`                                                                                                                                     |         | `aria-label` of the content. Without it, a menu or a dialog is named by the trigger.                                                                                                                                                                                                                     |
| `surface`      | `string`                                                                                                                                     |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface: the content is a solid of that color, with the text that contrasts with it most, and what it holds takes colors derived from it. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `class`        | `string`                                                                                                                                     |         | Classes of the content, the element with `popover`.                                                                                                                                                                                                                                                      |
| `triggerClass` | `string`                                                                                                                                     |         | Classes of the trigger `<button>` that Meeko paints.                                                                                                                                                                                                                                                     |
| `triggerId`    | `string`                                                                                                                                     |         | `id` of the trigger; by default, one from `useId`. With a trigger of your own, the `id` it carries.                                                                                                                                                                                                      |
| `matchWidth`   | `boolean`                                                                                                                                    |         | With `true`, the content is at least as wide as the trigger (`anchor-size(width)`).                                                                                                                                                                                                                      |
| `delay`        | `number`                                                                                                                                     |         | With `mode="hint"`, milliseconds the pointer waits over the trigger before opening; `300` by default.                                                                                                                                                                                                    |
| `closeDelay`   | `number`                                                                                                                                     |         | With `mode="hint"`, milliseconds before closing when the pointer leaves; `150` by default.                                                                                                                                                                                                               |
| `model`        | `boolean`                                                                                                                                    | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                       |

Snippets: `default`, `trigger`, `anchor(trigger)`. Events: `toggle(event)`.

### UIProgress props

| Prop              | Type                                                                              | Default | Description                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`           | `string`                                                                          |         | Additional classes of the track; the same as `ui.base`.                                                                                                  |
| `aria-label`      | `string`                                                                          |         | Accessible name of the bar; use `aria-labelledby` if there is a visible label.                                                                           |
| `aria-labelledby` | `string`                                                                          |         | Identifier of the element that names the bar.                                                                                                            |
| `aria-valuetext`  | `string`                                                                          |         | Human-readable text of the progress, for example “3 of 10 files”.                                                                                        |
| `value`           | `number`                                                                          |         | Current progress, between 0 and `max` (clamped to that range). Without a value, or with one that is not finite, the bar is indeterminate.                |
| `color`           | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto` (the accent of the surface it is on); `"primary"` by default. |
| `size`            | `sm \| md \| lg`                                                                  |         | Height, from `--ui-progress-height`: `sm` (half), `md` or `lg` (one and a half times); `"md"` by default.                                                |
| `max`             | `number`                                                                          |         | Value that matches a full bar; `100` by default. A value that is not greater than 0 is ignored.                                                          |
| `ui`              | `{ base?, indicator? }`                                                           |         | Additional classes of each slot: `base`, `indicator`.                                                                                                    |
| `variant`         | `soft \| solid`                                                                   |         | Treatment: `solid` (track and bar in steps 4 and 9 of the tone) or `soft` (3 and 8); `"solid"` by default.                                               |
| `attributes`      | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                           |

### UIProse props

| Prop         | Type                        | Default | Description                                                    |
| ------------ | --------------------------- | ------- | -------------------------------------------------------------- |
| `as`         | `article \| div \| section` | `div`   | Root tag; `"div"` by default.                                  |
| `html`       | `TrustedHtml`               |         | Trusted HTML; without it, the `default` snippet is painted.    |
| `class`      | `string`                    |         | Additional classes, after that of the component.               |
| `attributes` | `HTML`                      |         | The other attributes, such as `lang` or `dir`, reach the root. |

Snippets: `default`.

### UIQuestionnaire props

| Prop            | Type                                                                                                                                                                                    | Default | Description                                                                                                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`         | `readonly UIQuestionnaireItem[]`                                                                                                                                                        |         | Required. The questions, in the order they are asked.                                                                                                                                                                                |
| `label`         | `string`                                                                                                                                                                                |         | Accessible name of the form (`aria-label`); by default, the `questionnaire.label` message.                                                                                                                                           |
| `summary`       | `boolean`                                                                                                                                                                               |         | Adds a last step with a summary of the answers, editable, before submitting; `false` by default.                                                                                                                                     |
| `headingLevel`  | `2 \| 3 \| 4 \| 5 \| 6`                                                                                                                                                                 | `3`     | Level of the headings of the questions, from `2` to `6`; `3` by default.                                                                                                                                                             |
| `class`         | `string`                                                                                                                                                                                |         | Additional classes of the `<form>`; the same as `ui.base`.                                                                                                                                                                           |
| `model:answers` | `UIQuestionnaireAnswers`                                                                                                                                                                | `{}`    | Model: bind a signal with `model:answers`.                                                                                                                                                                                           |
| `model:step`    | `number`                                                                                                                                                                                | `0`     | Model: bind a signal with `model:step`.                                                                                                                                                                                              |
| `ui`            | `{ base?, progress?, status?, bar?, question?, title?, optional?, description?, options?, error?, actions?, end?, summary?, summaryList?, summaryItem?, summaryTerm?, summaryAnswer? }` |         | Additional classes of each slot: `base`, `progress`, `status`, `bar`, `question`, `title`, `optional`, `description`, `options`, `error`, `actions`, `end`, `summary`, `summaryList`, `summaryItem`, `summaryTerm`, `summaryAnswer`. |
| `attributes`    | `HTML`                                                                                                                                                                                  |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                       |

Events: `submit(answers)`.

### UIRadioGroup props

| Prop         | Type                                            | Default   | Description                                                                                                                                                                                            |
| ------------ | ----------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`       | `string`                                        |           | Common name; without it, the one of `field` or a generated one.                                                                                                                                        |
| `legend`     | `string`                                        |           | Required. Label of the group.                                                                                                                                                                          |
| `options`    | `readonly UIRadioOption[]`                      |           | Required. Options in reading order.                                                                                                                                                                    |
| `required`   | `boolean`                                       |           | Required selection.                                                                                                                                                                                    |
| `field`      | `UIFormField<string>`                           |           | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `name` of the radios (except with `name`), its `aria-invalid` and the `aria-describedby` of the `<fieldset>`. |
| `layout`     | `default \| segmented`                          | `default` | Layout: a list of radios (`default`, the default) or a segmented control (`segmented`).                                                                                                                |
| `class`      | `string`                                        |           | Additional classes of the `<fieldset>`; the same as `ui.base`.                                                                                                                                         |
| `model`      | `string`                                        | ``        | Model: bind a signal with `model`.                                                                                                                                                                     |
| `ui`         | `{ base?, legend?, options?, option?, input? }` |           | Additional classes of each slot: `base`, `legend`, `options`, `option`, `input`.                                                                                                                       |
| `attributes` | `HTML`                                          |           | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                         |

### UIResizable props

| Prop          | Type                                | Default     | Description                                                                                                                                                                                                   |
| ------------- | ----------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `panels`      | `readonly UIResizablePanel[]`       |             | Required. The panels, in order. With only one there are no separators.                                                                                                                                        |
| `orientation` | `horizontal \| vertical`            |             | Layout: `horizontal` (the default), the panels side by side with vertical separators, or `vertical`, one above the other. It is the direction in which the panels are laid out, not the one of the separator. |
| `step`        | `number`                            |             | How far each arrow moves the separator, as a percentage; `5` by default.                                                                                                                                      |
| `storageKey`  | `string`                            |             | Key of `localStorage` where the sizes are saved when the separator is released or the keyboard is used, and from where they are read when hydrating. A value that does not fit the panels is ignored.         |
| `grip`        | `boolean`                           |             | Draws a pill in the center of each separator, so it is seen that it can be dragged.                                                                                                                           |
| `disabled`    | `boolean`                           |             | The separators cannot be dragged or focused.                                                                                                                                                                  |
| `class`       | `string`                            |             | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                |
| `model:sizes` | `readonly number[] \| undefined`    | `undefined` | Model: bind a signal with `model:sizes`.                                                                                                                                                                      |
| `ui`          | `{ base?, panel?, handle?, grip? }` |             | Additional classes of each slot: `base`, `panel`, `handle`, `grip`.                                                                                                                                           |
| `attributes`  | `HTML`                              |             | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                |

Snippets: `panel(panel, size)`, `<key>(panel, size)`. Events: `change(sizes)`.

### UIScrollArea props

| Prop          | Type                             | Default | Description                                                                                                                                                          |
| ------------- | -------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                         |         | Name of the scrollable region: it makes it a `role="region"` with `tabindex="0"` so that the keyboard reaches it. Use it when the content has nothing focusable.     |
| `orientation` | `horizontal \| vertical \| both` |         | Axis it scrolls on: `vertical`, `horizontal` or `both`; `"vertical"` by default.                                                                                     |
| `maxHeight`   | `none \| sm \| md \| lg \| xl`   |         | Maximum height from the scale of tokens: `sm`, `md`, `lg`, `xl` or `none`, no maximum; `"none"` by default, and then the height comes from a class or the container. |
| `class`       | `string`                         |         | Additional classes of the `<div>`: the border, the radius or a height of its own.                                                                                    |
| `attributes`  | `HTML`                           |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                       |

Snippets: `default`.

### UISection props

| Prop           | Type                                                     | Default   | Description                                                                                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `as`           | `article \| aside \| div \| footer \| header \| section` | `section` | Tag of the band: `section`, `div`, `article`, `aside`, `header` or `footer`; `"section"` by default.                                                                                                                                                                |
| `padding`      | `none \| sm \| md \| lg \| xl`                           | `md`      | Vertical padding, symmetric and responsive (smaller on narrow screens): `none`, `sm`, `md`, `lg` or `xl`; `"md"` by default.                                                                                                                                        |
| `width`        | `sm \| md \| lg \| xl \| 2xl \| 3xl \| full \| 4k`       |           | Maximum width of the content, as in `<UIContainer>`; `"xl"` by default.                                                                                                                                                                                             |
| `gutter`       | `none \| sm \| md \| lg`                                 |           | Side margin of the content, as in `<UIContainer>`; `"md"` by default.                                                                                                                                                                                               |
| `variant`      | `muted \| plain \| accent`                               | `plain`   | Background of the band: `plain` paints nothing, `muted` is the quiet surface and `accent` a solid of the primary color; `"plain"` by default. Its colors and those of its content are the surface's.                                                                |
| `surface`      | `string`                                                 |           | Surface of any color (a CSS color: `#0f172a`, `oklch(…)`, `var(--brand)`), as in `<UIHeader>`: the band is a solid of that color, with the text that contrasts most with it. It wins over `variant`. It goes in `--ui-surface-source`, with the class `ui-surface`. |
| `divided`      | `boolean`                                                | `false`   | A top line in the UI border color, to separate bands of the same background; `false` by default.                                                                                                                                                                    |
| `offsetHeader` | `boolean`                                                | `false`   | Adds `--ui-header-height` to the top padding: for the first band under a transparent header (`overlay` of `<UILayoutLanding>`). It also works with `padding="none"`; `false` by default.                                                                            |
| `class`        | `string`                                                 |           | Additional classes of the band; the same as `ui.base`.                                                                                                                                                                                                              |
| `ui`           | `{ base?, container? }`                                  |           | Additional classes of each slot: `base`, `container`.                                                                                                                                                                                                               |
| `attributes`   | `HTML`                                                   |           | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                      |

Snippets: `default`.

### UISectionHeader props

| Prop           | Type                                                                                  | Default | Description                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `title`        | `string`                                                                              |         | Required. Text of the heading.                                                                                                                                                                                                             |
| `eyebrow`      | `string`                                                                              |         | Short eyebrow above the title. The `eyebrow` snippet replaces it.                                                                                                                                                                          |
| `description`  | `string`                                                                              |         | Supporting text under the title, in muted text and with the reading measure. The `description` snippet replaces it.                                                                                                                        |
| `headingId`    | `string`                                                                              |         | `id` of the title, to name the section with `aria-labelledby`.                                                                                                                                                                             |
| `headingLevel` | `1 \| 2 \| 3 \| 4 \| 5 \| 6`                                                          |         | Level of the heading, from `1` to `6`; `2` by default. Use `1` only on a page without `<UIPageHeader>`, such as the cover of a website, and do not skip levels: a subsection of a `2` is a `3`.                                            |
| `size`         | `sm \| md \| lg \| xl \| display`                                                     |         | Scale of the title, which also sets the rhythm of the block: `sm` (a subsection), `md`, `lg`, `xl` or `display` (a cover); `"md"` by default.                                                                                              |
| `layout`       | `split \| inline \| stacked`                                                          |         | Layout: `stacked`, in a column; `split`, the title on the left and the description, the metadata and the actions on the right from `lg`, or `inline`, the text on the left and the actions on the right from `sm`; `"stacked"` by default. |
| `align`        | `start \| center`                                                                     |         | Alignment in `stacked`: `start` or `center`; `"start"` by default.                                                                                                                                                                         |
| `as`           | `div \| header`                                                                       |         | Element of the root: `div` or `header`, when it heads an `<article>` or a `<section>`; `"div"` by default.                                                                                                                                 |
| `class`        | `string`                                                                              |         | Additional classes of the root; the same as `ui.base`.                                                                                                                                                                                     |
| `ui`           | `{ base?, leading?, text?, eyebrow?, title?, description?, meta?, actions?, aside? }` |         | Additional classes of each slot: `base`, `leading`, `text`, `eyebrow`, `title`, `description`, `meta`, `actions`, `aside`.                                                                                                                 |
| `attributes`   | `HTML`                                                                                |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                             |

Snippets: `eyebrow`, `description`, `leading`, `meta`, `actions`.

### UISegmentedControl props

| Prop         | Type                                            | Default | Description                                                                                                                                                                                            |
| ------------ | ----------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`       | `string`                                        |         | Common name of the radios in the form; without it, the one of `field` or a generated one.                                                                                                              |
| `options`    | `readonly UIRadioOption[]`                      |         | Required. Options in reading order.                                                                                                                                                                    |
| `required`   | `boolean`                                       |         | Required selection.                                                                                                                                                                                    |
| `field`      | `UIFormField<string>`                           |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `name` of the radios (except with `name`), its `aria-invalid` and the `aria-describedby` of the `<fieldset>`. |
| `size`       | `sm \| md`                                      |         | Height and text, those of a control of that size; `"md"` by default.                                                                                                                                   |
| `class`      | `string`                                        |         | Additional classes of the `<fieldset>`; the same as `ui.base`.                                                                                                                                         |
| `hideLegend` | `boolean`                                       |         | Hides the legend from sight without taking it from screen readers; `false` by default.                                                                                                                 |
| `model`      | `string`                                        | ``      | Model: bind a signal with `model`.                                                                                                                                                                     |
| `ui`         | `{ base?, legend?, options?, option?, input? }` |         | Additional classes of each slot: `base`, `legend`, `options`, `option`, `input`.                                                                                                                       |
| `legend`     | `string`                                        |         | Legend of the group, its accessible name. With `hideLegend`, only screen readers read it.                                                                                                              |
| `ariaLabel`  | `never`                                         |         | Accessible name of the group when it has no legend: the `aria-label` of the `<fieldset>`.                                                                                                              |
| `attributes` | `HTML`                                          |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                         |

### UISelect props

| Prop          | Type                                                                                                                                         | Default | Description                                                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`       | `SelectField<SelectModel<T>>`                                                                                                                |         | The `useForm` field (`form.field('x')`): its `id`, its `name`, its value, `aria-invalid` and `aria-describedby`.                                                                             |
| `multiple`    | `UISelect elige una sola opción, sin búsqueda, y no admite multiple: usa <UICombobox multiple>`                                              |         | It does not exist here: use `<UICombobox multiple>`.                                                                                                                                         |
| `searchable`  | `UISelect elige una sola opción, sin búsqueda, y no admite searchable: usa <UICombobox searchable>`                                          |         | It does not exist here: use `<UICombobox searchable>`.                                                                                                                                       |
| `filter`      | `UISelect elige una sola opción, sin búsqueda, y no admite filter: usa <UICombobox filter>`                                                  |         | It does not exist here: use `<UICombobox filter>`.                                                                                                                                           |
| `max`         | `UISelect elige una sola opción, sin búsqueda, y no admite max: usa <UICombobox max>`                                                        |         | It does not exist here: use `<UICombobox multiple max>`.                                                                                                                                     |
| `loading`     | `UISelect elige una sola opción, sin búsqueda, y no admite filter: usa <UICombobox filter>`                                                  |         | It does not exist here: the loading state belongs to `<UICombobox filter>`.                                                                                                                  |
| `options`     | `readonly T[]`                                                                                                                               |         | Required. The options, primitives or objects. It is reactive: a new list updates the open list.                                                                                              |
| `by`          | `SelectKey<T> \| ((a: T, b: T) => boolean)`                                                                                                  |         | How options are compared with the value: a key (`by="id"`) or a function; `Object.is` by default.                                                                                            |
| `labelBy`     | `SelectKey<T> \| ((option: T) => string)`                                                                                                    |         | Label of each option: a key or a function; by default, the text of the primitive or the `label`/`name` of the object.                                                                        |
| `disabledBy`  | `SelectKey<T> \| ((option: T) => boolean)`                                                                                                   |         | Which options are disabled: a key or a function; by default, those with `disabled: true`.                                                                                                    |
| `groupBy`     | `SelectKey<T> \| ((option: T) => string \| undefined)`                                                                                       |         | Group of each option, with a heading per group: a key (`groupBy="category"`) or a function.                                                                                                  |
| `placeholder` | `string`                                                                                                                                     |         | Text of the trigger when no value is chosen.                                                                                                                                                 |
| `name`        | `string`                                                                                                                                     |         | `name` with which it is sent to the `<form>`.                                                                                                                                                |
| `required`    | `boolean`                                                                                                                                    |         | Requires a value when the `<form>` is submitted.                                                                                                                                             |
| `disabled`    | `boolean`                                                                                                                                    |         | Disables the control; it is not sent with the `<form>`.                                                                                                                                      |
| `clearable`   | `boolean`                                                                                                                                    |         | Adds a button next to the trigger that clears the selection and returns focus to the trigger. It only shows while something is chosen.                                                       |
| `clearLabel`  | `string`                                                                                                                                     |         | `aria-label` of the `clearable` button; by default, `select.clear` of `ui.messages` (“Clear selection” in English).                                                                          |
| `id`          | `string`                                                                                                                                     |         | `id` of the trigger, for a `<label for>`; by default, the one of the field or one from `useId`.                                                                                              |
| `label`       | `string`                                                                                                                                     |         | `aria-label` of the trigger and the list, without a `<label>`.                                                                                                                               |
| `describedBy` | `string`                                                                                                                                     |         | `aria-describedby` of the trigger.                                                                                                                                                           |
| `invalid`     | `boolean`                                                                                                                                    |         | Marks the trigger with `aria-invalid="true"`.                                                                                                                                                |
| `class`       | `string`                                                                                                                                     |         | Classes of the root element.                                                                                                                                                                 |
| `listClass`   | `string`                                                                                                                                     |         | Classes of the floating box of the list, the content of the `<UIPopover>`.                                                                                                                   |
| `surface`     | `string`                                                                                                                                     |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface of the list box, the content of the `<UIPopover>`. It goes in `--ui-surface-source`. |
| `placement`   | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where the list opens; `"bottom-start"` by default.                                                                                                                                           |
| `offset`      | `number`                                                                                                                                     |         | Gap in pixels between the trigger and the list; by default, 4 in `<UISelect>` and 0 in `<UICombobox>`.                                                                                       |
| `model`       | `SelectModel<T>`                                                                                                                             | `null`  | Model: bind a signal with `model`.                                                                                                                                                           |
| `ui`          | `{ trigger?, value?, placeholder?, chevron?, groupLabel?, option?, indicator?, base?, list?, group?, clear? }`                               |         | Additional classes of each slot: `trigger`, `value`, `placeholder`, `chevron`, `groupLabel`, `option`, `indicator`, `base`, `list`, `group`, `clear`.                                        |

Snippets: `option(option, state)`, `value(option)`, `group(name)`. Events: `change(value)`.

### UISeparator props

| Prop          | Type                     | Default | Description                                                                                                                              |
| ------------- | ------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                 |         | Text centered between the two lines. The default snippet replaces it.                                                                    |
| `class`       | `string`                 |         | Additional classes of the root element; the same as `ui.base`.                                                                           |
| `orientation` | `horizontal \| vertical` |         | Direction of the line: `horizontal` (takes the width) or `vertical` (takes the height of the flex container); `"horizontal"` by default. |
| `ui`          | `{ base?, label? }`      |         | Additional classes of each slot: `base`, `label`.                                                                                        |
| `decorative`  | `boolean`                |         | If `true` (the default) it is not exposed to screen readers; with `false` it is a `role="separator"`.                                    |

Snippets: `default`.

### UISidebar props

| Prop              | Type                                                                                                                                                                                                                           | Default | Description                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`           | `string`                                                                                                                                                                                                                       |         | `aria-label` of the navigation; by default, the `sidebar.label` text of the messages.                                                                                                                                                                                                                                                                                                                                       |
| `title`           | `string`                                                                                                                                                                                                                       |         | Title of the panel of narrow screens; by default, `label`.                                                                                                                                                                                                                                                                                                                                                                  |
| `class`           | `string`                                                                                                                                                                                                                       |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                                                                                                              |
| `id`              | `string`                                                                                                                                                                                                                       |         | `id` of the panel; by default, a generated one. It is the `aria-controls` of the button that folds it.                                                                                                                                                                                                                                                                                                                      |
| `current`         | `string`                                                                                                                                                                                                                       |         | Route or URL of the current page, for the items with `href` that carry no `current`; those with `to` follow the active route.                                                                                                                                                                                                                                                                                               |
| `model:collapsed` | `boolean`                                                                                                                                                                                                                      | `false` | Model: bind a signal with `model:collapsed`.                                                                                                                                                                                                                                                                                                                                                                                |
| `model:open`      | `boolean`                                                                                                                                                                                                                      | `false` | Model: bind a signal with `model:open`.                                                                                                                                                                                                                                                                                                                                                                                     |
| `ui`              | `{ base?, panel?, header?, heading?, toggle?, body?, nav?, group?, groupTitle?, list?, item?, link?, icon?, initial?, label?, badge?, action?, footer?, bar?, submenu?, summary?, chevron?, sublist?, flyout?, flyoutTitle? }` |         | Additional classes of each slot: `base`, `panel`, `header`, `heading`, `toggle`, `body`, `nav`, `group`, `groupTitle`, `list`, `item`, `link`, `icon`, `initial`, `label`, `badge`, `action`, `footer`, `bar`, `submenu`, `summary`, `chevron`, `sublist`, `flyout`, `flyoutTitle`.                                                                                                                                         |
| `surface`         | `string`                                                                                                                                                                                                                       |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the bar and its panel of narrow screens are a solid of that color. It goes in `--ui-surface-source`, with the class `ui-surface`.                                                                                                                                                                                                                |
| `collapsible`     | `icon \| none \| offcanvas`                                                                                                                                                                                                    | `icon`  | How it folds: `"icon"` (default), `"offcanvas"` or `"none"`.                                                                                                                                                                                                                                                                                                                                                                |
| `bar`             | `boolean`                                                                                                                                                                                                                      |         | Paints, on a narrow screen, the bar with the button that opens the panel; `true` by default. With `false`, below the `sidebar` breakpoint the sidebar takes no room in the row and the panel is opened from outside: with the `open` model (`model:open`) or with a `command="show-modal"` button whose `commandfor` is the `id` of the bar followed by `-drawer`. It lets that button go in the header of the application. |
| `openLabel`       | `string`                                                                                                                                                                                                                       |         | Text of the button that opens the panel on a narrow screen.                                                                                                                                                                                                                                                                                                                                                                 |
| `side`            | `start \| end`                                                                                                                                                                                                                 | `start` | Side where the bar is: `"start"` (default) or `"end"`; it is also the one of the panel of narrow screens.                                                                                                                                                                                                                                                                                                                   |
| `groups`          | `readonly UISidebarGroup[]`                                                                                                                                                                                                    |         | Groups of items, in order.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `shortcut`        | `boolean \| string`                                                                                                                                                                                                            |         | Keyboard shortcut that folds and unfolds it (on a narrow screen, it opens and closes the panel): `true` is `Ctrl`/`Cmd` + `B`, and a letter is `Ctrl`/`Cmd` + that letter. It does nothing inside a `contenteditable` element, which uses those keys.                                                                                                                                                                       |
| `persist`         | `boolean \| string`                                                                                                                                                                                                            |         | Saves the folded state in a cookie when it changes, with the name given or, with `true`, `ui-sidebar`; its value is `collapsed` or `expanded`. For the server to paint the bar right, read it in the request and pass it to the `collapsed` model. Otherwise the bar reads it when it mounts, and a change is seen.                                                                                                         |
| `collapseLabel`   | `string`                                                                                                                                                                                                                       |         | Name of the button that folds the bar.                                                                                                                                                                                                                                                                                                                                                                                      |
| `expandLabel`     | `string`                                                                                                                                                                                                                       |         | Name of the button that unfolds the bar.                                                                                                                                                                                                                                                                                                                                                                                    |

Snippets: `header(collapsed)`, `default(collapsed)`, `footer(collapsed)`, `item(item, current)`, `trigger(id)`, `icon(item)`.

### UISkeleton props

| Prop     | Type                                       | Default | Description                                                    |
| -------- | ------------------------------------------ | ------- | -------------------------------------------------------------- |
| `lines`  | `number`                                   |         | Number of lines; three by default.                             |
| `widths` | `readonly ('full' \| 'long' \| 'short')[]` |         | Widths of the UI scale per line, without arbitrary CSS.        |
| `label`  | `string`                                   |         | Accessible name; it uses the default UI messages.              |
| `class`  | `string`                                   |         | Additional classes of the root element; the same as `ui.base`. |
| `ui`     | `{ base?, line? }`                         |         | Additional classes of each slot: `base`, `line`.               |

### UISlider props

| Prop         | Type                  | Default | Description                                                                                                                                                                        |
| ------------ | --------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`      | `string`              |         | Required. Visible name of the range.                                                                                                                                               |
| `field`      | `UIFormField<number>` |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not arrive through props. |
| `class`      | `string`              |         | Additional classes of the `<label>`; the same as `ui.base`.                                                                                                                        |
| `model`      | `number`              | `50`    | Model: bind a signal with `model`.                                                                                                                                                 |
| `ui`         | `{ base?, input? }`   |         | Additional classes of each slot: `base`, `input`.                                                                                                                                  |
| `attributes` | `HTML`                |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                     |

### UISparkline props

| Prop     | Type                                                                              | Default | Description                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `values` | `readonly number[]`                                                               |         | Required. Values in order, from the oldest to the most recent; those that are not finite numbers are skipped.                               |
| `area`   | `boolean`                                                                         |         | Fills the area under the line, in the same color with low opacity.                                                                          |
| `color`  | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color of the line, step 11 of its scale (`neutral`, the soft text; `auto`, the accent of the surface it is on); without it, `currentColor`. |
| `min`    | `number`                                                                          |         | Minimum of the vertical axis, such as `0`; by default, the lowest value.                                                                    |
| `max`    | `number`                                                                          |         | Maximum of the vertical axis; by default, the highest value.                                                                                |
| `label`  | `string`                                                                          |         | Accessible name; by default, the summary of the `sparkline.label` message.                                                                  |
| `format` | `Intl.NumberFormatOptions`                                                        |         | Format of the numbers of the summary, such as `{ style: 'currency', currency: 'EUR' }`.                                                     |
| `class`  | `string`                                                                          |         | Additional classes of the `<svg>`; the same as `ui.base`.                                                                                   |
| `ui`     | `{ base?, area?, line? }`                                                         |         | Additional classes of each slot: `base`, `area`, `line`.                                                                                    |

### UISpinner props

| Prop         | Type                                                                              | Default | Description                                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `size`       | `sm \| md \| lg`                                                                  |         | Side, from `--ui-spinner-size-sm`, `-md` or `-lg`; `"md"` by default.                                                                                                    |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto` (the accent of the surface it is on). Without it, it inherits the text color. |
| `label`      | `string`                                                                          |         | Accessible name; it uses the default UI messages (“Loading”).                                                                                                            |
| `decorative` | `boolean`                                                                         |         | Hides it from screen readers (`aria-hidden`), inside a container that already announces the loading.                                                                     |
| `class`      | `string`                                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                                                                           |
| `ui`         | `{ base? }`                                                                       |         | Additional classes of each slot: `base`.                                                                                                                                 |

### UISplitView props

| Prop           | Type                                                                                                                 | Default | Description                                                                                                                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`        | `string`                                                                                                             |         | Additional classes of the root element, the card, such as its height; the same as `ui.base`.                                                                                                  |
| `selected`     | `boolean`                                                                                                            | `true`  | Something is chosen: the detail paints `detailHeader`, `detail` and `detailFooter`. With `false`, it paints `empty`. `true` by default.                                                       |
| `loading`      | `boolean`                                                                                                            | `false` | The detail is loading: it has `aria-busy` and paints the `loading` snippet or, without it, some `<UISkeleton>` placeholders.                                                                  |
| `model:detail` | `boolean`                                                                                                            | `false` | Model: bind a signal with `model:detail`.                                                                                                                                                     |
| `ui`           | `{ base?, body?, list?, listHeader?, listBody?, detail?, detailHeader?, detailBody?, detailFooter?, empty?, back? }` |         | Additional classes of each slot: `base`, `body`, `list`, `listHeader`, `listBody`, `detail`, `detailHeader`, `detailBody`, `detailFooter`, `empty`, `back`.                                   |
| `padding`      | `sm \| md \| lg`                                                                                                     |         | Space of the headers, the body of the detail and the footer: `"sm"`, `"md"` or `"lg"`, the `padding` of the card; by default, the one of the card (`"md"`, or the one of `ui.defaults.card`). |
| `columns`      | `balanced \| list-narrow \| list-wide`                                                                               |         | How the width is shared from `lg`: `"balanced"`, `"list-narrow"` (default) or `"list-wide"`.                                                                                                  |
| `listLabel`    | `string`                                                                                                             |         | Required. Accessible name of the list pane, a `<section>`.                                                                                                                                    |
| `detailLabel`  | `string`                                                                                                             |         | Required. Accessible name of the detail pane, a `<section>`.                                                                                                                                  |
| `backLabel`    | `string`                                                                                                             |         | Text of the button that goes back to the list when only one pane is shown; by default, the `splitView.back` text of the messages.                                                             |

Snippets: `list`, `listHeader`, `detail`, `detailHeader`, `detailFooter`, `empty`, `loading`.

### UIStat props

| Prop              | Type                                                                                                 | Default | Description                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`            | `never`                                                                                              |         | URL of the detail; renders an `<a>` with its own text.                                                                                                                                                                                                                                                                                                                                                                           |
| `to`              | `never`                                                                                              |         | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                                                                                                                                                                                                         |
| `params`          | `never`                                                                                              |         | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                                                                                                                                                                                                          |
| `search`          | `never`                                                                                              |         | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                                                                                                                                                                                                   |
| `resolve`         | `boolean`                                                                                            |         | Whether the `href` goes through the link resolvers of the application; `true` by default.                                                                                                                                                                                                                                                                                                                                        |
| `target`          | `_self \| _blank \| _parent \| _top`                                                                 |         | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                                                                                                                                                                                                         |
| `rel`             | `never`                                                                                              |         | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                                                                                                                                                                                             |
| `linkLabel`       | `never`                                                                                              |         | Text of the link. Without it, the `stat.link` message ("View details"), and its accessible name adds the label of the figure (`stat.linkName`: "View details: Visits"), so it can be told apart in the list of links. A text of your own is the name as it is: make it distinguishable, such as "See all the visits".                                                                                                            |
| `label`           | `string`                                                                                             |         | Required. Name of the figure. The `label` snippet replaces its text on screen (for example, with an icon); the name still serves for the link and the sparkline.                                                                                                                                                                                                                                                                 |
| `class`           | `string`                                                                                             |         | Additional classes of the root element; the same as `ui.base`.                                                                                                                                                                                                                                                                                                                                                                   |
| `value`           | `string \| number`                                                                                   |         | Value presented by the application; the `value` snippet replaces it.                                                                                                                                                                                                                                                                                                                                                             |
| `ui`              | `{ base?, label?, hint?, value?, detail?, change?, delta?, icon?, period?, trend?, action?, link? }` |         | Additional classes of each slot: `base`, `label`, `hint`, `value`, `detail`, `change`, `delta`, `icon`, `period`, `trend`, `action`, `link`.                                                                                                                                                                                                                                                                                     |
| `good`            | `up \| down`                                                                                         |         | Which direction is good: `"up"` (default) or `"down"`, as in a response time. With the direction of `change` it gives the tone: the good one, success; the other, danger; no change, neutral.                                                                                                                                                                                                                                    |
| `detail`          | `string`                                                                                             |         | Context of the value; the `detail` snippet replaces it.                                                                                                                                                                                                                                                                                                                                                                          |
| `hint`            | `string`                                                                                             |         | Help next to the label: a `UIHint` (ⓘ) with this text, which opens with the pointer, with focus or when pressed. Its extra class goes in `ui.hint`.                                                                                                                                                                                                                                                                              |
| `change`          | `number \| string`                                                                                   |         | Change of the value. A number is formatted with `Intl.NumberFormat` in the language of the document, with its sign and according to `changeFormat`: `12.5` is "+12.5%". An already formatted text is painted as it is, and its leading sign gives the direction (`-` or `−` goes down, `+` or any non-zero digit goes up); if that is not enough, use `changeDirection`. It paints an arrow and an accessible text ("Up 12.5%"). |
| `period`          | `string`                                                                                             |         | Period of the comparison, after the change: "vs. the previous 30 days".                                                                                                                                                                                                                                                                                                                                                          |
| `trend`           | `readonly number[]`                                                                                  |         | Series for a `<UISparkline>` next to the value, from the oldest to the most recent. It takes the tone of `change` (without it, the accent) and its accessible summary.                                                                                                                                                                                                                                                           |
| `changeFormat`    | `number \| percent`                                                                                  |         | How a numeric `change` is formatted: `"percent"` (default), in percentage points out of 100 (`12.5` is "12.5%"), or `"number"`, the number as it is.                                                                                                                                                                                                                                                                             |
| `changeDirection` | `flat \| up \| down`                                                                                 |         | Direction of the change when its sign does not say it, as in a text without a sign; wins over the sign.                                                                                                                                                                                                                                                                                                                          |
| `trendLabel`      | `string`                                                                                             |         | Accessible name of the sparkline, instead of the summary of the `sparkline.label` message.                                                                                                                                                                                                                                                                                                                                       |

Snippets: `label`, `value`, `detail`.

### UIStatusDot props

| Prop         | Type                                                                              | Default | Description                                                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color of the dot: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`; `"success"` by default.                                             |
| `size`       | `sm \| md \| lg`                                                                  |         | Diameter: `sm` (0.375rem), `md` (0.5rem) or `lg` (0.625rem); `"md"` by default.                                                                                            |
| `glow`       | `boolean`                                                                         |         | Soft halo in the color of the dot; `false` by default.                                                                                                                     |
| `pulse`      | `boolean`                                                                         |         | Ring that spreads, only under `motion-safe` (still with `prefers-reduced-motion`); `false` by default.                                                                     |
| `label`      | `string`                                                                          |         | Text for screen readers only (for example, “Online”). Without it, the dot is decorative and hidden with `aria-hidden`: the status must then be in the visible text nearby. |
| `class`      | `string`                                                                          |         | Additional classes of the root element; the same as `ui.base`.                                                                                                             |
| `ui`         | `{ base?, ping? }`                                                                |         | Additional classes of each slot: `base`, `ping`.                                                                                                                           |
| `attributes` | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                             |

### UISteps props

| Prop          | Type                                                                                                             | Default | Description                                                                                                                                                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`       | `readonly UIStepsItem[]`                                                                                         |         | Required. Steps, in order.                                                                                                                                                                                                                                 |
| `current`     | `number`                                                                                                         |         | Index (from 0) of the current step; the ones before it are complete and the ones after it upcoming. Without it, all of them are upcoming.                                                                                                                  |
| `variant`     | `list \| dots \| numbered \| timeline`                                                                           |         | Presentation: `numbered` (indicator with a number), `dots` (indicator with a dot), `timeline` (vertical, with a date) or `list` (list of a process with a big numeral, separated rows and the snippet `aside` in a third column); `"numbered"` by default. |
| `orientation` | `horizontal \| vertical`                                                                                         |         | Direction of `numbered` and `dots`, from `md`; `timeline` and `list` are always vertical, and on narrow screens all of them are; `"horizontal"` by default.                                                                                                |
| `size`        | `sm \| md`                                                                                                       |         | Size of the indicator or, in `list`, of the numeral and the title: `sm` or `md`; `"md"` by default.                                                                                                                                                        |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto`                                |         | Color of the complete and current steps and, in `list`, of the numeral: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`; `"primary"` by default.                                                                       |
| `class`       | `string`                                                                                                         |         | Additional classes of the `<ol>`; the same as `ui.base`.                                                                                                                                                                                                   |
| `ui`          | `{ base?, item?, connector?, indicator?, icon?, dot?, numeral?, content?, date?, title?, description?, aside? }` |         | Additional classes of each slot: `base`, `item`, `connector`, `indicator`, `icon`, `dot`, `numeral`, `content`, `date`, `title`, `description`, `aside`.                                                                                                   |
| `attributes`  | `HTML`                                                                                                           |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                             |

Snippets: `aside(item, index)`.

### UISwitch props

| Prop          | Type                                        | Default | Description                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | `string`                                    |         | Required. Visible and accessible label.                                                                                                                                                                                                                                                                  |
| `description` | `string`                                    |         | Help associated with the control.                                                                                                                                                                                                                                                                        |
| `invalid`     | `boolean`                                   |         | Validation state.                                                                                                                                                                                                                                                                                        |
| `describedBy` | `string`                                    |         | Additional help identifiers.                                                                                                                                                                                                                                                                             |
| `field`       | `UIFormField<boolean \| undefined>`         |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not arrive through props. It accepts the field of an optional key (`boolean \| undefined`), which is painted unchecked while it is `undefined`. |
| `class`       | `string`                                    |         | Additional classes of the root element (`<label>`); the same as `ui.base`.                                                                                                                                                                                                                               |
| `model`       | `boolean`                                   | `false` | Model: bind a signal with `model`.                                                                                                                                                                                                                                                                       |
| `ui`          | `{ content?, description?, base?, input? }` |         | Additional classes of each slot: `content`, `description`, `base`, `input`.                                                                                                                                                                                                                              |
| `attributes`  | `HTML`                                      |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                           |

### UITable props

| Prop          | Type                                                                                             | Default  | Description                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `caption`     | `string`                                                                                         |          | Visible and accessible name of the table.                                                                                                                                                                                                                 |
| `class`       | `string`                                                                                         |          | Additional classes of the `<table>`; those of the container that scrolls it go in `ui.base`.                                                                                                                                                              |
| `rows`        | `readonly T[]`                                                                                   |          | Required. Data rows.                                                                                                                                                                                                                                      |
| `layout`      | `grid \| native`                                                                                 | `native` | Native layout or progressive subgrid.                                                                                                                                                                                                                     |
| `ui`          | `{ base?, table?, caption?, section?, row?, bodyRow?, headerCell?, cell?, empty?, footerCell? }` |          | Additional classes of each slot: `base`, `table`, `caption`, `section`, `row`, `bodyRow`, `headerCell`, `cell`, `empty`, `footerCell`.                                                                                                                    |
| `density`     | `compact \| normal \| comfortable`                                                               |          | Density of the cells.                                                                                                                                                                                                                                     |
| `surface`     | `string`                                                                                         |          | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the table is a solid of that color, with the text that contrasts with it most. It replaces the neutral surface. It goes in `--ui-surface-source`, with the `ui-surface` class. |
| `columns`     | `readonly TableColumn<T>[]`                                                                      |          | Required. Columns correlated with the row.                                                                                                                                                                                                                |
| `rowKey`      | `TableRowKey<T>`                                                                                 |          | Required. Stable identity of each row.                                                                                                                                                                                                                    |
| `hideCaption` | `boolean`                                                                                        |          | Hides the title from view, when a heading already says it; it still names the table and its region.                                                                                                                                                       |
| `emptyText`   | `string`                                                                                         |          | Text without rows.                                                                                                                                                                                                                                        |
| `gridColumns` | `string`                                                                                         |          | Column template for the grid layout.                                                                                                                                                                                                                      |
| `hideHeader`  | `boolean`                                                                                        | `false`  | Hides the row of headers.                                                                                                                                                                                                                                 |
| `rowSelected` | `(row: T) => boolean`                                                                            |          | Says whether a row is selected: the row carries `aria-selected` (`true` or `false`) and, when selected, the background of the accent. Without it, no row carries it.                                                                                      |
| `columnSort`  | `(column: TableColumn<T>) => 'ascending' \| 'descending' \| 'none'`                              |          | The sort of a column, for the `aria-sort` of its `<th>`: `ascending`, `descending`, `none` if it can be sorted and is not yet, or `undefined` if it is not sorted. The table sorts nothing: whoever uses it does.                                         |

Snippets: `cell-<key>(row, value)`, `header-<key>(column)`, `header(column)`, `cell(row, column, value, index)`, `footer(column, rows)`, `empty`, `caption`, `headerStart`, `headerEnd`, `rowStart(row, index)`, `rowEnd(row, index)`.

### UITableOfContents props

| Prop      | Type                                                                        | Default | Description                                                                                                                        |
| --------- | --------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `entries` | `readonly UITableOfContentsEntry[]`                                         |         | Required. Entries, in the order of the page.                                                                                       |
| `active`  | `string`                                                                    |         | `id` of the active entry, if the application controls it; turns off scroll tracking.                                               |
| `layout`  | `aside \| collapsible`                                                      | `aside` | View; `"aside"` by default.                                                                                                        |
| `label`   | `string`                                                                    |         | Title and `aria-label`.                                                                                                            |
| `class`   | `string`                                                                    |         | Additional classes of the root element: the `<nav>` (`ui.base`) or, in the `collapsible` view, the `<details>` (`ui.collapsible`). |
| `ui`      | `{ base?, title?, list?, collapsible?, summary?, chevron?, panel?, link? }` |         | Additional classes of each slot: `base`, `title`, `list`, `collapsible`, `summary`, `chevron`, `panel`, `link`.                    |

### UITabs props

| Prop         | Type                                         | Default     | Description                                                                   |
| ------------ | -------------------------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `items`      | `readonly UITabsItem<Value>[]`               |             | Required. The tabs, in order.                                                 |
| `label`      | `string`                                     |             | `aria-label` of the list of tabs.                                             |
| `labelledBy` | `string`                                     |             | `aria-labelledby` of the list of tabs, if a visible title already names it.   |
| `class`      | `string`                                     |             | Classes of the root element; the same as `ui.base`.                           |
| `id`         | `string`                                     |             | `id` of the root element.                                                     |
| `model`      | `Value \| undefined`                         | `undefined` | Model: bind a signal with `model`.                                            |
| `ui`         | `{ base?, list?, tab?, indicator?, panel? }` |             | Additional classes of each slot: `base`, `list`, `tab`, `indicator`, `panel`. |

Snippets: `panel(item)`, `tab(item)`, `<key>`. Events: `change(value)`.

### UIText props

| Prop         | Type                                                                                                                                                                                                                                                       | Default | Description                                                                                                                                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `as`         | `abbr \| blockquote \| caption \| cite \| code \| dd \| del \| div \| dt \| em \| figcaption \| h1 \| h2 \| h3 \| h4 \| h5 \| h6 \| ins \| label \| legend \| li \| mark \| output \| p \| pre \| q \| s \| small \| span \| strong \| sub \| sup \| time` | `span`  | HTML element of the text, the one that gives its content its semantics; `"span"` by default.                                                                                                                                                                               |
| `size`       | `body \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| heading-sm \| heading-md \| heading-lg \| heading-xl \| display \| lead \| 4xl \| 5xl \| 6xl`                                                                                                         |         | Size: a step of the scale (`xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl`, `4xl`, `5xl`, `6xl`) or a role (`body`, `lead`, `heading-sm`, `heading-md`, `heading-lg`, `heading-xl`, `display`) with its `--ui-text-<role>-*` tokens. Without it, the one of the text around it. |
| `color`      | `muted \| default \| primary \| secondary \| success \| info \| warning \| danger \| auto`                                                                                                                                                                 |         | Color: `default` (the text of the context), `muted` (the muted text) or the step 11 of a tone (`auto`, the accent of the surface, `primary`, `secondary`, `success`, `info`, `warning` or `danger`). Without it, the one of the text around it.                            |
| `weight`     | `bold \| normal \| medium \| semibold`                                                                                                                                                                                                                     |         | Weight: `normal`, `medium`, `semibold` or `bold`. Without it, the one of the text around it.                                                                                                                                                                               |
| `font`       | `display \| sans \| mono`                                                                                                                                                                                                                                  |         | Family: `sans`, `mono` or `display` (`--ui-font-display`, the one of brand headings). Without it, the one of the text around it.                                                                                                                                           |
| `align`      | `start \| end \| center \| justify`                                                                                                                                                                                                                        |         | Alignment: `start`, `center`, `end` or `justify`. Without it, the one of the block that holds it.                                                                                                                                                                          |
| `wrap`       | `normal \| balance \| pretty`                                                                                                                                                                                                                              |         | How the lines break: `normal` (the default), `balance` (lines of similar length, for headings) or `pretty` (no orphans, for paragraphs).                                                                                                                                   |
| `truncate`   | `boolean`                                                                                                                                                                                                                                                  |         | Cuts the text on one line with an ellipsis. It needs a block element or one with a width, such as a `<p>`.                                                                                                                                                                 |
| `class`      | `string`                                                                                                                                                                                                                                                   |         | Additional classes, merged with Tailwind Merge: they win over those of the recipe.                                                                                                                                                                                         |
| `attributes` | `HTML`                                                                                                                                                                                                                                                     |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                             |

Snippets: `default`.

### UITextarea props

| Prop          | Type                  | Default | Description                                                                                                                                                                        |
| ------------- | --------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid`     | `boolean`             |         | Validation state.                                                                                                                                                                  |
| `describedBy` | `string`              |         | Help identifiers.                                                                                                                                                                  |
| `field`       | `UIFormField<string>` |         | The `useForm` field (`form.field('x')`): its signal replaces the model, and it gives the `id`, the `name`, `aria-invalid` and `aria-describedby` that do not arrive through props. |
| `class`       | `string`              |         | Additional classes.                                                                                                                                                                |
| `model`       | `string`              | ``      | Model: bind a signal with `model`.                                                                                                                                                 |
| `attributes`  | `HTML`                |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                     |

### UITextLink props

| Prop            | Type                                                                                                  | Default | Description                                                                                                                                                                                                                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `href`          | `string`                                                                                              |         | Destination URL: another site, an anchor of the page, a `mailto:` or a `tel:`.                                                                                                                                                                                                                                            |
| `external`      | `boolean`                                                                                             |         | Opens the destination in a new tab (`target="_blank"` and `rel="noopener noreferrer"`), with an icon after the text and a notice for screen readers (`externalLabel`). By default, `true` if `href` starts with `http://` or `https://`; `bind:external="false"` opens a domain of your own in the same tab.              |
| `to`            | `never`                                                                                               |         | Route of the application it navigates to with `<MeekoLink>`, typed with the routes of the project; without `to`, `href`.                                                                                                                                                                                                  |
| `params`        | `never`                                                                                               |         | Params of the dynamic route (`/users/[id]`); required when it has them.                                                                                                                                                                                                                                                   |
| `search`        | `never`                                                                                               |         | Search params of the route (`?tab=activity`), typed with the ones it declares.                                                                                                                                                                                                                                            |
| `resolve`       | `boolean`                                                                                             |         | Whether the `href` goes through the link resolvers of the application, such as the language prefix of `@meekojs/i18n`. `true` by default; `bind:resolve="false"` leaves the `href` of the route as it is, as in `<MeekoLink bind:resolve="false">`.                                                                       |
| `match`         | `exact \| prefix`                                                                                     |         | When the link is the one of the current page (`aria-current`), as in `<MeekoLink>`: `"exact"` (the default), only on its route, or `"prefix"`, also on the routes below it.                                                                                                                                               |
| `target`        | `_self \| _blank \| _parent \| _top`                                                                  |         | Where the link opens. With `"_blank"` and no `rel`, it adds `rel="noopener noreferrer"`.                                                                                                                                                                                                                                  |
| `rel`           | `string`                                                                                              |         | Relationship with the destination; wins over the default value of `target="_blank"`.                                                                                                                                                                                                                                      |
| `download`      | `string \| boolean`                                                                                   |         | Downloads the destination, with the given file name or the server's with `true`.                                                                                                                                                                                                                                          |
| `color`         | `muted \| default \| primary \| secondary \| success \| info \| warning \| danger \| auto \| inherit` |         | Color: `auto` (the accent of the surface, the default), `default` (the text of the context), `muted` (the muted text, which turns into the text of the context under the pointer), `inherit` (the one of the text around it) or the step 11 of a tone (`primary`, `secondary`, `success`, `info`, `warning` or `danger`). |
| `underline`     | `none \| always \| hover`                                                                             |         | When it is underlined: `always` (the default), `hover` (under the pointer) or `none`.                                                                                                                                                                                                                                     |
| `size`          | `xs \| sm \| md \| lg \| inherit`                                                                     |         | Size: `inherit` (the one of the text around it, the default) or a step of the scale, `xs`, `sm`, `md` or `lg`.                                                                                                                                                                                                            |
| `weight`        | `inherit \| medium \| semibold`                                                                       |         | Weight: `inherit` (the one of the text around it, the default), `medium` or `semibold`.                                                                                                                                                                                                                                   |
| `externalLabel` | `string`                                                                                              |         | Notice for screen readers of an external link, after the text; by default, the one of `ui.messages` (`textLink.external`).                                                                                                                                                                                                |
| `class`         | `string`                                                                                              |         | Additional classes of the root, merged with Tailwind Merge; the same as `ui.base`.                                                                                                                                                                                                                                        |
| `ui`            | `{ base?, start?, end?, icon? }`                                                                      |         | Additional classes of each slot: `base`, `start`, `end`, `icon`.                                                                                                                                                                                                                                                          |
| `attributes`    | `HTML`                                                                                                |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                                                                                                                            |

Snippets: `default`, `start`, `end`. Events: `click(event)`.

### UIThemeToggle props

| Prop       | Type                                   | Default | Description                                                                                                                                                                                                       |
| ---------- | -------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`     | `select \| cycle`                      |         | `"cycle"` (the default), a button that moves to the next theme; `"select"`, a group of radios.                                                                                                                    |
| `themes`   | `readonly ThemeChoice[]`               |         | Choices and their order; by default, the themes of the configuration and `"system"` if enabled.                                                                                                                   |
| `labels`   | `Partial<Record<ThemeChoice, string>>` |         | Names of each choice; by default, those of `themeToggle.labels` in `ui.messages` and the name of the other themes.                                                                                                |
| `messages` | `ThemeToggleMessages`                  |         | Accessible texts of the button and the group; they win over those of `themeToggle` in `ui.messages`.                                                                                                              |
| `icons`    | `boolean`                              |         | With `mode="cycle"`, paints an icon for `light`, `dark` and `system` instead of its name, which stays in the `aria-label`. A snippet named after the choice wins over the icon, and another theme shows its name. |
| `class`    | `string`                               |         | Classes of the root element, the `<form>`.                                                                                                                                                                        |
| `id`       | `string`                               |         | `id` of the root element, the `<form>`.                                                                                                                                                                           |
| `ui`       | `{ base?, button?, group?, icon? }`    |         | Additional classes of each slot: `base`, `button`, `group`, `icon`.                                                                                                                                               |

Snippets: `<key>`.

### UIToast props

| Prop         | Type                                                                              | Default | Description                                                                                                                                                                                                                                                                                                      |
| ------------ | --------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`       | `string`                                                                          |         | Required. Message of the notification.                                                                                                                                                                                                                                                                           |
| `actions`    | `Snippet<[]>`                                                                     |         | Optional actions of the notice.                                                                                                                                                                                                                                                                                  |
| `variant`    | `soft \| surface \| outline \| solid`                                             |         | Visual treatment: `soft`, `surface`, `outline` or `solid`; `"soft"` by default.                                                                                                                                                                                                                                  |
| `color`      | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`; `"neutral"` by default. `danger` is announced with `role="alert"`. The host of `UIApp` paints the notification, so `auto` is the accent of the context of the app, not of where `useToast().add()` was called.       |
| `surface`    | `string`                                                                          |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`): the notification is a solid of that color, with the text that contrasts with it most. It wins over `variant` and `color`. It goes in `--ui-surface-source`: the notification paints as `variant="solid"` with the `tone-custom` tone. |
| `duration`   | `number`                                                                          |         | Milliseconds until it closes; zero keeps the notice. It pauses on hover or focus.                                                                                                                                                                                                                                |
| `closeLabel` | `string`                                                                          |         | Accessible name of the close button.                                                                                                                                                                                                                                                                             |
| `ui`         | `{ base?, content?, message?, actions?, dismiss? }`                               |         | Additional classes of each slot: `base`, `content`, `message`, `actions`, `dismiss`.                                                                                                                                                                                                                             |

Snippets: `actions`. Events: `dismiss`.

### UIToggle props

| Prop            | Type                                                                              | Default | Description                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `variant`       | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |         | Visual treatment: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` or `link`; `"ghost"` by default.                                                                                                        |
| `color`         | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |         | Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` or `auto`, the accent of the surface it is on; `"neutral"` by default. Pressed, a neutral toggle takes the accent of its surface. |
| `size`          | `xs \| sm \| md \| lg \| xl`                                                      |         | Size of the control, from `xs` to `xl`; `"md"` by default.                                                                                                                                                         |
| `radius`        | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |         | Radius of the outline, from `none` to `full`; `"md"` by default.                                                                                                                                                   |
| `width`         | `auto \| full`                                                                    |         | Width: `auto` (its content) or `full` (its container).                                                                                                                                                             |
| `elevation`     | `none \| xs \| sm \| md \| lg \| xl \| 2xl`                                       |         | Shadow, from `none` to `2xl`.                                                                                                                                                                                      |
| `disabled`      | `boolean`                                                                         | `false` | Disables the button: it takes no focus or clicks and does not change.                                                                                                                                              |
| `class`         | `string`                                                                          |         | Additional classes of the button, merged after those of the recipe: they win in a conflict.                                                                                                                        |
| `iconOnly`      | `boolean`                                                                         |         | Icon-only content: a square as tall as its size, which needs an accessible name (`ariaLabel`).                                                                                                                     |
| `ariaLabel`     | `string`                                                                          |         | Accessible name; required with `iconOnly`, and without it, the text of the button.                                                                                                                                 |
| `model:pressed` | `boolean`                                                                         | `false` | Model: bind a signal with `model:pressed`.                                                                                                                                                                         |
| `attributes`    | `HTML`                                                                            |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                                                     |

Snippets: `default`. Events: `change(pressed)`, `click(event)`.

### UIToggleGroup props

| Prop          | Type                                                                              | Default     | Description                                                                                                        |
| ------------- | --------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------ |
| `items`       | `readonly UIToggleGroupItem<Value>[]`                                             |             | Required. The toggles, in order.                                                                                   |
| `type`        | `Type`                                                                            |             | `single` (at most one, the default) or `multiple` (any number). It decides the type of the model.                  |
| `required`    | `boolean`                                                                         |             | With `type="single"`, pressing the chosen one does not release it: one always stays chosen after the first choice. |
| `orientation` | `horizontal \| vertical`                                                          |             | Direction of the group and of the arrow keys: `horizontal` (the default) or `vertical`.                            |
| `disabled`    | `boolean`                                                                         |             | Disables every toggle.                                                                                             |
| `iconOnly`    | `boolean`                                                                         |             | Shows only the icon of the items that have one: their `label` is their accessible name.                            |
| `variant`     | `link \| soft \| surface \| outline \| solid \| ghost \| subtle`                  |             | Visual treatment of the toggles; `"outline"` by default.                                                           |
| `color`       | `primary \| secondary \| neutral \| success \| info \| warning \| danger \| auto` |             | Color of the toggles; `"neutral"` by default, which when pressed takes the accent of the surface.                  |
| `size`        | `xs \| sm \| md \| lg \| xl`                                                      |             | Size of the toggles, from `xs` to `xl`; `"md"` by default.                                                         |
| `radius`      | `none \| xs \| sm \| md \| lg \| xl \| 2xl \| 3xl \| full`                        |             | Radius of the ends of the group, from `none` to `full`; `"md"` by default.                                         |
| `id`          | `string`                                                                          |             | `id` of the root element.                                                                                          |
| `class`       | `string`                                                                          |             | Additional classes of the root element; the same as `ui.base`.                                                     |
| `model:value` | `ToggleGroupModel<Value, Type>`                                                   | `undefined` | Model: bind a signal with `model:value`.                                                                           |
| `ui`          | `{ base?, item?, icon? }`                                                         |             | Additional classes of each slot: `base`, `item`, `icon`.                                                           |
| `label`       | `string`                                                                          |             | Accessible name of the group: its `aria-label`.                                                                    |
| `labelledBy`  | `never`                                                                           |             | `id` of a visible title that names the group: its `aria-labelledby`.                                               |

Snippets: `item(item, pressed)`. Events: `change(value)`.

### UITooltip props

| Prop           | Type                                                                                                                                         | Default | Description                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`         | `string`                                                                                                                                     |         | The text; or the `default` snippet, for formatted content.                                                                                                                 |
| `placement`    | `top \| bottom \| left \| right \| top-start \| bottom-start \| left-start \| right-start \| top-end \| bottom-end \| left-end \| right-end` |         | Where it opens relative to the trigger; `"top"` by default.                                                                                                                |
| `offset`       | `number`                                                                                                                                     |         | Distance in pixels between the trigger and the tooltip; `6` by default.                                                                                                    |
| `delay`        | `number`                                                                                                                                     |         | Milliseconds the pointer waits over the trigger before opening; `300` by default.                                                                                          |
| `closeDelay`   | `number`                                                                                                                                     |         | Milliseconds before closing when the pointer leaves; `150` by default.                                                                                                     |
| `surface`      | `string`                                                                                                                                     |         | Surface of any color (a CSS color: `#7c3aed`, `oklch(…)`, `var(--brand)`) instead of the raised surface of the tooltip. It goes in `--ui-surface-source`; see `UIPopover`. |
| `class`        | `string`                                                                                                                                     |         | Classes of the tooltip.                                                                                                                                                    |
| `triggerClass` | `string`                                                                                                                                     |         | Classes of the trigger `<button>` that Meeko paints.                                                                                                                       |
| `triggerId`    | `string`                                                                                                                                     |         | `id` of the trigger; by default, one from `useId`.                                                                                                                         |
| `model`        | `boolean`                                                                                                                                    | `false` | Model: bind a signal with `model`.                                                                                                                                         |

Snippets: `default`, `trigger`, `anchor(trigger)`.

### UITrace props

| Prop         | Type                                                                                                                                    | Default | Description                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`      | `readonly UITraceItem[]`                                                                                                                |         | Required. The steps, in order. Each one has `id`, `title` and, optionally, `description`, `status`, `icon`, `detail`, `open`, `openable` and a destination (`href` or `to`).        |
| `label`      | `string`                                                                                                                                |         | Accessible name of the list of steps (`aria-label`); by default, the `trace.label` message.                                                                                         |
| `labelledBy` | `string`                                                                                                                                |         | `aria-labelledby` of the list, if a visible heading already names it; it replaces `label`.                                                                                          |
| `announce`   | `boolean`                                                                                                                               | `true`  | Announces the summary of the process in a hidden status region; `true` by default.                                                                                                  |
| `class`      | `string`                                                                                                                                |         | Additional classes of the root; the same as `ui.base`.                                                                                                                              |
| `ui`         | `{ base?, list?, item?, rail?, marker?, line?, body?, row?, title?, link?, description?, summary?, chevron?, detail?, action?, live? }` |         | Additional classes of each slot: `base`, `list`, `item`, `rail`, `marker`, `line`, `body`, `row`, `title`, `link`, `description`, `summary`, `chevron`, `detail`, `action`, `live`. |
| `attributes` | `HTML`                                                                                                                                  |         | The other attributes, such as `lang` or `dir`, reach the root.                                                                                                                      |

Snippets: `detail(item)`. Events: `open(item)`, `toggle(item, open)`.

<!-- ui-props:end -->
