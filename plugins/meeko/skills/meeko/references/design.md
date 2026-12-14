# Meeko design: forms and screens

Applies to `@meekojs/meeko` 2.1.x with `@meekojs/ui`. How to lay out a form or a screen so that it is easy to use. These are defaults: follow them unless the user, the project's design system or an existing screen says otherwise, and keep the screens of one app consistent. Component props are in ui-components.md; the form API is in forms.md.

## Before you write a screen

- Name the one thing the user comes to do. That is the primary action; everything else is quieter.
- Count the steps to do it and remove the ones that only serve the code.
- Look at a similar screen of the project first and reuse its structure and words.

## Where a form goes

| Form                                                                 | Where                                                |
| -------------------------------------------------------------------- | ---------------------------------------------------- |
| One value (a name, a status)                                         | Edit in place                                        |
| Short, up to about 6 fields, started from a list or a page           | `UIModal`                                            |
| Medium, or the user needs to see the page behind while filling it in | `UIDrawer`                                           |
| Long, with sections, steps, files or a rich editor                   | Its own page, with `UIPage` and `UIPageHeader`       |
| Settings in several sections                                         | `UISettingsModal` (2.1) or a page with one form each |

- Creating and editing the same record use the same form in the same place.
- Never open a modal from a modal to fill in another form. A confirmation over a modal is fine.
- A form that people link to, return to or leave half done needs a URL: use a page.
- A modal or drawer with a form passes `beforeDismiss`, so a click outside does not lose what was typed.

**A modal in the URL.** Ask whether someone would send its link or expect it after a reload:

| Modal                                        | In the URL                         |
| -------------------------------------------- | ---------------------------------- |
| View or edit a record, a section of settings | Yes: `?customer=42`                |
| Create something                             | Only if other screens link to it   |
| Confirmation, notice, picker                 | Never: a reload must not reopen it |

- Use `useModalParam('customer')` (2.1): Back closes it and the page stays mounted. Do not use `useSearchParam` for it: writing it mounts the page again and loses what was typed.
- With a form, pass the same `beforeDismiss` to the component and to `useModalParam`, which asks on Back.
- Only an identifier goes in the URL, never personal data or the text of the form. The server checks the permissions of the record, and one that does not exist shows an error, not an empty modal.
- Content that is large or important on its own is a page (`/customers/42`), not a parameter.

## Form layout

- **One column by default.** It is read and completed in one direction. Use two only for short values that belong together: postal code and city, start and end date, first and last name. `UIFieldGroup columns="2"` does it and goes back to one column on a phone.
- **Width follows the value.** A field that fills half a screen for a one-digit number suggests a longer answer. Limit the control, not the label.

| Value                                        | Width of the control      |
| -------------------------------------------- | ------------------------- |
| Quantity, percentage, year, short code       | About 6 to 8 characters   |
| Date, time, postal code, phone               | About 10 to 18 characters |
| Name, email, title, select with short labels | The column                |
| Description, notes                           | The column, `UITextarea`  |

- **The column has a limit too**: about 32 to 40 rem on a page. Do not stretch a form to the full width of the screen.
- **Order**: what the user already knows first, what depends on an earlier answer right after it, rare options last.
- **Group** with a `UIFieldGroup` and a `legend` from about 7 fields on, or when the topics differ. Do not put each group in its own card.
- Hide rare options behind a `UIDisclosure` named for what it holds ("Shipping options", not "Advanced").

## Labels and help

- **A label is a few words**, a noun: "Tax ID", not "Enter the tax identification number of the company". The explanation goes in `description`.
- Write a description only when it answers a real doubt: the format, where to find the value, who will see it. Do not repeat the label.
- `UIField` shows the error in place of the description, so an error must make sense alone.
- A placeholder is an example, never the label or an instruction: it disappears when typing.
- Sentence case, no colon at the end.
- Ask only for what is used now. If nearly every field is required, mark the optional ones with `hint="Optional"`; if nearly all are optional, mark the required ones with `required`. Never both.

## Which control

| Choice                                      | Control                                          |
| ------------------------------------------- | ------------------------------------------------ |
| Yes or no, saved with the form              | `UICheckbox`                                     |
| On or off, applied at once                  | `UISwitch`                                       |
| One of 2 to 5                               | `UIRadioGroup`, or `UISegmentedControl` if short |
| One of 6 to about 15                        | `UISelect`                                       |
| One of many, or several                     | `UICombobox`                                     |
| Quantity                                    | `UINumberInput`                                  |
| Number that is not a quantity (phone, code) | `UIInput` with the right `type` or `inputmode`   |
| Near date / known date such as a birthday   | `UIDatePicker` / `UIDateField`                   |

- Fill in what is already known or most common, but never preselect something with a cost, a consent or a legal effect.
- Set `type`, `inputmode` and `autocomplete` so phones show the right keyboard and browsers can fill in the form.
- Accept what people paste: trim spaces and allow separators, then normalize in the schema.

## Validation and submit

- Use `validateOn: 'blur'` and `focusInvalid: true`. Do not show an error while the user types the first answer.
- An error says how to fix it, next to its field: "Enter a date after 1 March", not "Invalid value". An error of the whole form goes in a `UIAlert` above the buttons.
- **The button says what happens**: "Create customer", "Save changes". Not "OK", "Submit" or "Accept".
- One primary button, after the last field. Cancel is next to it and quieter.
- Do not disable the submit button because the form is incomplete: let the user press it and show what is missing. While it sends, use `loading`.
- If it fails, keep everything typed and say what to do next. If it succeeds, close the modal, show the result in the list and confirm with a toast.
- A form on a page keeps working without JavaScript (forms.md). One in a modal cannot open without it.

## Example: a short form in a modal

```meeko
<script lang="ts">
const open = defineModel<boolean>({ default: false })
const emit = defineEmits<{ saved: [] }>()
const modal = useModal()

const form = useForm({
	schema: customerInput,
	initial: { name: '', taxId: '', postalCode: '', city: '' },
	validateOn: 'blur',
	focusInvalid: true,
	async submit(values) {
		await api.customers.post({ body: values })
		open.value = false
		emit('saved')
	},
})

const canClose = () => !form.dirty.value || modal.confirm({ title: 'Discard the changes?', confirmLabel: 'Discard', color: 'danger' })
</script>

<template>
	<UIModal
		model="open"
		title="New customer"
		size="sm"
		bind:beforeDismiss="canClose"
	>
		<form on:submit="form.submit" novalidate>
			<UIFieldGroup>
				<UIAlert if="form.error.value" color="danger" bind:description="form.error.value" />
				<UIAutoField bind:field="form.field('name')" label="Name" />
				<UIAutoField bind:field="form.field('taxId')" label="Tax ID" description="It appears on the invoices." />
				<UIFieldGroup columns="2">
					<UIAutoField bind:field="form.field('postalCode')" label="Postal code" />
					<UIAutoField bind:field="form.field('city')" label="City" />
				</UIFieldGroup>
				<UIButton type="submit" bind:loading="form.pending.value">Create customer</UIButton>
			</UIFieldGroup>
		</form>
	</UIModal>
</template>
```

## Screens

**Actions**

- One primary button per screen, at the end of the `UIPageHeader`. Secondary actions are quieter; from the third on, use a `UIMenu`.
- The actions of a row go in that row; the ones of a selection appear when something is selected.
- `UIIconButton` only for icons everyone knows, always with a `label` that says the action.

**Deleting**

- Prefer undo to a confirmation when the server can restore it: delete, then a toast with "Undo".
- Confirm only what cannot be undone, with `useModal().confirm({ color: 'danger' })`. The title names the object and the button names the action: "Delete the invoice 2041?", "Delete invoice".

**States.** Every screen that loads data has four, and none is a blank area:

- Loading: `UISkeleton` with the shape of the content. Keep the old data visible while it refreshes.
- Empty: `UIEmpty` that says what will be here, with the action that creates the first one. "No results" for a filter is another text, with a button that clears the filter.
- Error: what failed and a retry, without losing the rest of the screen.
- Success: the change is visible where it happened; a toast only confirms it.

**Tables and lists**

- Show the columns people compare or search by; the rest goes in the detail. The first column identifies the row and links to it.
- Numbers align to the end, with the same decimals and the unit in the header. Text aligns to the start.
- Filters, sort and page live in the URL (`useSearchParam`), so that a reload or a shared link keeps them.
- On a phone, show two or three columns or turn rows into cards. The page never scrolls sideways.

**Look**

- Use the tokens, sizes and variants of `@meekojs/ui`, not loose colors or pixels.
- Space shows what belongs together: less inside a group, more between groups. Try space before a border or a card, and never put a card in a card.
- Color is never the only signal: add a text or an icon to a status.
- Everything works with the keyboard, focus is visible, and text has enough contrast in light and dark.

## Check before you finish

1. Is the main action obvious in a few seconds, and is there only one?
2. Can any field, column or button go away?
3. Does each control have the width of its value, and each label only a few words?
4. Are loading, empty, error and success done?
5. Does it work at 375 px wide, and with the keyboard alone?
6. Can the user lose what they typed by a click outside, an error or a reload?
