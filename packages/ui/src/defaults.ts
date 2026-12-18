// What `ui.defaults` accepts for each component, read from its tv(): the slots of `ui` and the values of the
// variants that take an application default. It runs only in Node, when the module loads: the components
// read the validated defaults, never this table, so the browser does not get every variant.
import type { UIDefaults } from './app/types/config'

import { accordionTheme } from './app/components/Accordion/theme'
import { accountSwitcherTheme } from './app/components/AccountSwitcher/theme'
import { alertTheme } from './app/components/Alert/theme'
import { aspectRatioTheme } from './app/components/AspectRatio/theme'
import { attachmentGroupTheme } from './app/components/Attachment/Group/theme'
import { attachmentTheme } from './app/components/Attachment/theme'
import { avatarTheme } from './app/components/Avatar/theme'
import { badgeTheme } from './app/components/Badge/theme'
import { barListTheme } from './app/components/BarList/theme'
import { blogArticleTheme } from './app/components/Blog/Article/theme'
import { blogPostsTheme } from './app/components/Blog/Posts/theme'
import { breadcrumbTheme } from './app/components/Breadcrumb/theme'
import { bubbleGroupTheme } from './app/components/Bubble/Group/theme'
import { bubbleTheme } from './app/components/Bubble/theme'
import { buttonTheme } from './app/components/Button/theme'
import { buttonGroupTheme } from './app/components/ButtonGroup/theme'
import { calendarTheme } from './app/components/Calendar/theme'
import { cardTheme } from './app/components/Card/theme'
import { carouselTheme } from './app/components/Carousel/theme'
import { chartTheme } from './app/components/Chart/theme'
import { checkboxTheme } from './app/components/Checkbox/theme'
import { codeTheme } from './app/components/Code/theme'
import { codeBlockTheme } from './app/components/CodeBlock/theme'
import { colorInputTheme } from './app/components/ColorInput/theme'
import { comboboxTheme } from './app/components/Combobox/theme'
import { commandPaletteTheme } from './app/components/CommandPalette/theme'
import { composerTheme } from './app/components/Composer/theme'
import { containerTheme } from './app/components/Container/theme'
import { contextMenuTheme } from './app/components/ContextMenu/theme'
import { conversationsTheme } from './app/components/Conversations/theme'
import { copyButtonTheme } from './app/components/CopyButton/theme'
import { dataTableTheme } from './app/components/DataTable/theme'
import { dateFieldTheme } from './app/components/DateField/theme'
import { datePickerTheme } from './app/components/DatePicker/theme'
import { dateRangeTheme } from './app/components/DateRange/theme'
import { descriptionListTheme } from './app/components/DescriptionList/theme'
import { diffTheme } from './app/components/Diff/theme'
import { disclosureTheme } from './app/components/Disclosure/theme'
import { drawerTheme } from './app/components/Drawer/theme'
import { emptyTheme } from './app/components/Empty/theme'
import { fieldTheme } from './app/components/Field/theme'
import { fieldGroupTheme } from './app/components/FieldGroup/theme'
import { fileInputTheme } from './app/components/FileInput/theme'
import { footerTheme } from './app/components/Footer/theme'
import { formErrorsTheme } from './app/components/FormErrors/theme'
import { headerTheme } from './app/components/Header/theme'
import { hintTheme } from './app/components/Hint/theme'
import { hoverCardTheme } from './app/components/HoverCard/theme'
import { iconButtonTheme } from './app/components/IconButton/theme'
import { inputTheme } from './app/components/Input/theme'
import { inputGroupTheme } from './app/components/InputGroup/theme'
import { inputOtpTheme } from './app/components/InputOTP/theme'
import { itemGroupTheme } from './app/components/Item/Group/theme'
import { itemTheme } from './app/components/Item/theme'
import { kbdTheme } from './app/components/Kbd/theme'
import { layoutAuthTheme } from './app/components/Layout/Auth/theme'
import { layoutBlogTheme } from './app/components/Layout/Blog/theme'
import { layoutChatTheme } from './app/components/Layout/Chat/theme'
import { layoutDashboardTheme } from './app/components/Layout/Dashboard/theme'
import { layoutDefaultTheme } from './app/components/Layout/Default/theme'
import { layoutDocsTheme } from './app/components/Layout/Docs/theme'
import { layoutLandingTheme } from './app/components/Layout/Landing/theme'
import { linkCardTheme } from './app/components/LinkCard/theme'
import { localeSuggestionTheme } from './app/components/LocaleSuggestion/theme'
import { localeSwitcherTheme } from './app/components/LocaleSwitcher/theme'
import { markerTheme } from './app/components/Marker/theme'
import { menuTheme } from './app/components/Menu/theme'
import { menubarTheme } from './app/components/Menubar/theme'
import { messageTheme } from './app/components/Message/theme'
import { messageScrollerTheme } from './app/components/MessageScroller/theme'
import { modalTheme } from './app/components/Modal/theme'
import { navigationMenuTheme } from './app/components/NavigationMenu/theme'
import { navigationTabsTheme } from './app/components/NavigationTabs/theme'
import { navigationTreeTheme } from './app/components/NavigationTree/theme'
import { numberInputTheme } from './app/components/NumberInput/theme'
import { pageTheme } from './app/components/Page/theme'
import { pageFeedbackTheme } from './app/components/PageFeedback/theme'
import { pageHeaderTheme } from './app/components/PageHeader/theme'
import { pageNavigationTheme } from './app/components/PageNavigation/theme'
import { paginationTheme } from './app/components/Pagination/theme'
import { postMetaTheme } from './app/components/PostMeta/theme'
import { progressTheme } from './app/components/Progress/theme'
import { questionnaireTheme } from './app/components/Questionnaire/theme'
import { radioGroupTheme } from './app/components/RadioGroup/theme'
import { resizableTheme } from './app/components/Resizable/theme'
import { scrollAreaTheme } from './app/components/ScrollArea/theme'
import { sectionTheme } from './app/components/Section/theme'
import { sectionHeaderTheme } from './app/components/SectionHeader/theme'
import { segmentedControlTheme } from './app/components/SegmentedControl/theme'
import { selectTheme } from './app/components/Select/theme'
import { separatorTheme } from './app/components/Separator/theme'
import { settingsModalTheme } from './app/components/SettingsModal/theme'
import { sidebarTheme } from './app/components/Sidebar/theme'
import { skeletonTheme } from './app/components/Skeleton/theme'
import { sliderTheme } from './app/components/Slider/theme'
import { sparklineTheme } from './app/components/Sparkline/theme'
import { spinnerTheme } from './app/components/Spinner/theme'
import { splitViewTheme } from './app/components/SplitView/theme'
import { statTheme } from './app/components/Stat/theme'
import { statusDotTheme } from './app/components/StatusDot/theme'
import { stepsTheme } from './app/components/Steps/theme'
import { switchTheme } from './app/components/Switch/theme'
import { tableTheme } from './app/components/Table/theme'
import { tableOfContentsTheme } from './app/components/TableOfContents/theme'
import { tabsTheme } from './app/components/Tabs/theme'
import { textTheme } from './app/components/Text/theme'
import { textareaTheme } from './app/components/Textarea/theme'
import { textLinkTheme } from './app/components/TextLink/theme'
import { themeToggleTheme } from './app/components/ThemeToggle/theme'
import { toastTheme } from './app/components/Toast/theme'
import { toggleTheme } from './app/components/Toggle/theme'
import { toggleGroupTheme } from './app/components/ToggleGroup/theme'
import { tourTheme } from './app/components/Tour/theme'
import { traceTheme } from './app/components/Trace/theme'
import { markdownEditorTheme } from './editor/components/MarkdownEditor/theme'

/** The part of a tv() that the validation reads. */
interface Look {
	readonly slots?: Readonly<Record<string, unknown>>
	readonly variants?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
}

interface Entry {
	readonly look?: Look
	/** Variants of `look` that take an application default. */
	readonly variants?: readonly string[]
	/** Defaults that are props of the component, not variants of its tv(). */
	readonly props?: Readonly<Record<string, readonly string[]>>
	/** `UIToast` takes no `class`. */
	readonly noClass?: true
}

/** The variant defaults of the table, the same keys as those of `UIDefaults`. */
type Option<K extends keyof UIDefaults> = Exclude<keyof NonNullable<UIDefaults[K]>, 'class' | 'ui'>
interface Choices<K extends keyof UIDefaults> {
	readonly variants?: readonly Option<K>[]
	readonly props?: Readonly<Partial<Record<Option<K>, readonly string[]>>>
}

/** The variants of a button that take an application default. */
const buttonChoices = ['variant', 'color', 'size', 'radius'] as const

const action = { look: buttonTheme, variants: buttonChoices } as const

/** The variants of a text field that take an application default: the same as those of a button. */
const inputChoices = buttonChoices

/** The values of `variant`, `color`, `size` and `radius` of a text field, for the components whose trigger is one. */
const inputValues = Object.fromEntries(inputChoices.map((name) => [name, Object.keys(inputTheme.variants?.[name] ?? {})])) as unknown as Readonly<Record<(typeof inputChoices)[number], readonly string[]>>

const components = {
	accordion: { look: accordionTheme, variants: ['layout'] },
	accountSwitcher: { look: accountSwitcherTheme },
	alert: { look: alertTheme },
	aspectRatio: { look: aspectRatioTheme, variants: ['radius'] },
	attachment: { look: attachmentTheme, variants: ['orientation', 'size'] },
	attachmentGroup: { look: attachmentGroupTheme, variants: ['layout'] },
	avatar: { look: avatarTheme, variants: ['size', 'variant', 'color', 'radius'] },
	badge: { look: badgeTheme, variants: ['variant', 'color', 'radius'] },
	barList: { look: barListTheme, variants: ['color', 'size', 'variant'] },
	breadcrumb: { look: breadcrumbTheme },
	bubble: { look: bubbleTheme, variants: ['variant', 'align'] },
	bubbleGroup: { look: bubbleGroupTheme, variants: ['align'] },
	button: action,
	buttonGroup: { look: buttonGroupTheme },
	calendar: { look: calendarTheme },
	card: { look: cardTheme, variants: ['variant', 'color', 'radius', 'elevation', 'padding', 'actionsWrap'], props: { density: ['compact', 'normal', 'comfortable'] } },
	carousel: { look: carouselTheme, variants: ['orientation'] },
	chart: { look: chartTheme, variants: ['size'] },
	checkbox: { look: checkboxTheme, variants: ['size'] },
	code: { look: codeTheme, variants: ['variant', 'color', 'size'] },
	codeBlock: { look: codeBlockTheme },
	colorInput: { look: colorInputTheme, variants: ['size'] },
	combobox: { look: comboboxTheme, props: inputValues },
	commandPalette: { look: commandPaletteTheme },
	composer: { look: composerTheme, variants: ['size', 'radius'] },
	container: { look: containerTheme },
	contextMenu: { look: contextMenuTheme },
	conversations: { look: conversationsTheme },
	copyButton: { look: copyButtonTheme, variants: buttonChoices },
	dateField: { look: dateFieldTheme },
	datePicker: { look: datePickerTheme, variants: ['size'] },
	dataTable: { look: dataTableTheme },
	dateRange: { look: dateRangeTheme, variants: ['size'] },
	descriptionList: { look: descriptionListTheme },
	diff: { look: diffTheme },
	disclosure: { look: disclosureTheme },
	drawer: { look: drawerTheme },
	empty: { look: emptyTheme },
	field: { look: fieldTheme, variants: ['width'] },
	fieldGroup: { look: fieldGroupTheme, variants: ['gap'] },
	fileInput: { look: fileInputTheme },
	footer: { look: footerTheme },
	formErrors: { look: formErrorsTheme },
	header: { look: headerTheme, props: { menuMode: ['dropdown', 'drawer'] } },
	hint: { look: hintTheme },
	hoverCard: { look: hoverCardTheme },
	iconButton: { look: iconButtonTheme, variants: buttonChoices },
	inputGroup: { look: inputGroupTheme },
	input: { look: inputTheme, variants: inputChoices },
	inputOtp: { look: inputOtpTheme, variants: ['size'] },
	kbd: { look: kbdTheme, variants: ['size'] },
	blogArticle: { look: blogArticleTheme },
	blogPosts: { look: blogPostsTheme, variants: ['layout'] },
	pageFeedback: { look: pageFeedbackTheme },
	postMeta: { look: postMetaTheme },
	item: { look: itemTheme, variants: ['variant', 'size'] },
	itemGroup: { look: itemGroupTheme, variants: ['layout'] },
	layoutAuth: { look: layoutAuthTheme },
	layoutBlog: { look: layoutBlogTheme },
	layoutChat: { look: layoutChatTheme },
	layoutDashboard: { look: layoutDashboardTheme, variants: ['align'] },
	layoutDefault: { look: layoutDefaultTheme },
	layoutDocs: { look: layoutDocsTheme },
	layoutLanding: { look: layoutLandingTheme },
	link: action,
	linkCard: { look: linkCardTheme, variants: ['variant', 'color', 'radius', 'elevation'] },
	localeSuggestion: { look: localeSuggestionTheme },
	localeSwitcher: { look: localeSwitcherTheme },
	markdownEditor: { look: markdownEditorTheme },
	marker: { look: markerTheme, variants: ['variant'] },
	menu: { look: menuTheme },
	menubar: { look: menubarTheme },
	message: { look: messageTheme, variants: ['align'] },
	messageScroller: { look: messageScrollerTheme, variants: ['position', 'maxHeight'] },
	modal: { look: modalTheme },
	navigationMenu: { look: navigationMenuTheme },
	navigationTabs: { look: navigationTabsTheme, variants: ['radius'] },
	navigationTree: { look: navigationTreeTheme },
	numberInput: { look: numberInputTheme, variants: ['size'] },
	page: { look: pageTheme },
	pageHeader: { look: pageHeaderTheme },
	pageNavigation: { look: pageNavigationTheme },
	pagination: { look: paginationTheme },
	popover: {},
	prose: {},
	progress: { look: progressTheme, variants: ['color', 'size', 'variant'] },
	questionnaire: { look: questionnaireTheme },
	radioGroup: { look: radioGroupTheme, variants: ['radius'] },
	resizable: { look: resizableTheme, variants: ['orientation'] },
	scrollArea: { look: scrollAreaTheme, variants: ['orientation', 'maxHeight'] },
	section: { look: sectionTheme },
	sectionHeader: { look: sectionHeaderTheme },
	segmentedControl: { look: segmentedControlTheme, variants: ['radius', 'size'] },
	select: { look: selectTheme, props: inputValues },
	separator: { look: separatorTheme },
	settingsModal: { look: settingsModalTheme },
	sidebar: { look: sidebarTheme },
	skeleton: { look: skeletonTheme },
	slider: { look: sliderTheme, variants: ['size'] },
	sparkline: { look: sparklineTheme },
	spinner: { look: spinnerTheme, variants: ['size', 'color'] },
	splitView: { look: splitViewTheme },
	stat: { look: statTheme },
	statusDot: { look: statusDotTheme, variants: ['color', 'size'] },
	steps: { look: stepsTheme, variants: ['color', 'orientation', 'size', 'variant'] },
	switch: { look: switchTheme, variants: ['size'] },
	table: { look: tableTheme, variants: ['density'] },
	tableOfContents: { look: tableOfContentsTheme },
	tabs: { look: tabsTheme },
	text: { look: textTheme },
	textarea: { look: textareaTheme, variants: inputChoices },
	textLink: { look: textLinkTheme, variants: ['color', 'underline'] },
	themeToggle: { look: themeToggleTheme, variants: buttonChoices },
	toast: { look: toastTheme, noClass: true },
	toggle: { look: toggleTheme, variants: buttonChoices },
	toggleGroup: { look: toggleGroupTheme, variants: buttonChoices },
	tooltip: {},
	tour: { look: tourTheme },
	trace: { look: traceTheme },
} satisfies { readonly [K in keyof Required<UIDefaults>]: Entry & Choices<K> }

const list = (values: readonly string[]): string => values.join(', ')

function plainObject(value: unknown, name: string): asserts value is Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`ui: ${name} must be an object`)
}

function classes(value: unknown, name: string): void {
	if (typeof value !== 'string' || !value.trim()) throw new TypeError(`ui: ${name} must be a non-empty string of classes`)
}

/** The slots of a component's `ui`: none when its tv() has a single element. */
const slotsOf = (entry: Entry): readonly string[] => Object.keys(entry.look?.slots ?? {})

/** The values that each variant default of a component accepts. */
function choicesOf(entry: Entry): Readonly<Record<string, readonly string[]>> {
	const choices: Record<string, readonly string[]> = { ...entry.props }
	for (const variant of entry.variants ?? []) choices[variant] = Object.keys(entry.look?.variants?.[variant] ?? {})
	return choices
}

/** Valida `ui.defaults`: componentes, claves, slots de `ui` y valores, con un error que dice qué se admite. */
export function validateDefaults(defaults: unknown): void {
	plainObject(defaults, 'defaults')
	for (const [component, settings] of Object.entries(defaults)) {
		if (!Object.hasOwn(components, component)) throw new TypeError(`ui: unknown defaults component ${component}; use one of ${list(Object.keys(components))}`)
		const entry: Entry = components[component as keyof typeof components]
		const name = `defaults.${component}`
		plainObject(settings, name)
		const choices = choicesOf(entry)
		const slots = slotsOf(entry)
		for (const [key, value] of Object.entries(settings)) {
			if (value === undefined) continue
			if (key === 'class' && !entry.noClass) {
				classes(value, `${name}.class`)
			} else if (key === 'ui' && slots.length) {
				plainObject(value, `${name}.ui`)
				for (const [slot, slotClasses] of Object.entries(value)) {
					if (!slots.includes(slot)) throw new TypeError(`ui: unknown slot ${slot} in ${name}.ui; its slots are ${list(slots)}`)
					if (slotClasses !== undefined) classes(slotClasses, `${name}.ui.${slot}`)
				}
			} else if (Object.hasOwn(choices, key)) {
				if (!choices[key]!.includes(value as string)) throw new TypeError(`ui: invalid ${name}.${key}; use one of ${list(choices[key]!)}`)
			} else {
				const accepted = [...(entry.noClass ? [] : ['class']), ...(slots.length ? ['ui'] : []), ...Object.keys(choices)]
				throw new TypeError(`ui: unknown option ${name}.${key}; ${component} accepts ${list(accepted)}`)
			}
		}
	}
}

/**
 * Una copia de `ui.defaults` ya validados con sólo lo que llega al cliente: objetos planos de textos, sin
 * claves `undefined` ni componentes vacíos.
 */
export function normalizeDefaults(defaults: UIDefaults): UIDefaults {
	const copy = (value: object): Record<string, unknown> => {
		const result: Record<string, unknown> = {}
		for (const [key, entry] of Object.entries(value)) {
			if (entry === undefined) continue
			const next = typeof entry === 'object' && entry !== null ? copy(entry) : entry
			if (typeof next !== 'object' || Object.keys(next as object).length) result[key] = next
		}
		return result
	}
	return copy(defaults) as UIDefaults
}
