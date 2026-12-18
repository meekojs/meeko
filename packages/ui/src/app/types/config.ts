import type { VariantProps } from 'tailwind-variants/lite'

import type { markdownEditorTheme } from '../../editor/components/MarkdownEditor/theme'
import type { accordionTheme } from '../components/Accordion/theme'
import type { accountSwitcherTheme } from '../components/AccountSwitcher/theme'
import type { alertTheme } from '../components/Alert/theme'
import type { aspectRatioTheme } from '../components/AspectRatio/theme'
import type { attachmentGroupTheme } from '../components/Attachment/Group/theme'
import type { attachmentTheme } from '../components/Attachment/theme'
import type { avatarTheme } from '../components/Avatar/theme'
import type { badgeTheme } from '../components/Badge/theme'
import type { barListTheme } from '../components/BarList/theme'
import type { blogArticleTheme } from '../components/Blog/Article/theme'
import type { blogPostsTheme } from '../components/Blog/Posts/theme'
import type { breadcrumbTheme } from '../components/Breadcrumb/theme'
import type { bubbleGroupTheme } from '../components/Bubble/Group/theme'
import type { bubbleTheme } from '../components/Bubble/theme'
import type { buttonTheme } from '../components/Button/theme'
import type { buttonGroupTheme } from '../components/ButtonGroup/theme'
import type { calendarTheme } from '../components/Calendar/theme'
import type { cardTheme } from '../components/Card/theme'
import type { carouselTheme } from '../components/Carousel/theme'
import type { chartTheme } from '../components/Chart/theme'
import type { checkboxTheme } from '../components/Checkbox/theme'
import type { codeTheme } from '../components/Code/theme'
import type { codeBlockTheme } from '../components/CodeBlock/theme'
import type { colorInputTheme } from '../components/ColorInput/theme'
import type { comboboxTheme } from '../components/Combobox/theme'
import type { commandPaletteTheme } from '../components/CommandPalette/theme'
import type { composerTheme } from '../components/Composer/theme'
import type { containerTheme } from '../components/Container/theme'
import type { contextMenuTheme } from '../components/ContextMenu/theme'
import type { conversationsTheme } from '../components/Conversations/theme'
import type { copyButtonTheme } from '../components/CopyButton/theme'
import type { dataTableTheme } from '../components/DataTable/theme'
import type { dateFieldTheme } from '../components/DateField/theme'
import type { datePickerTheme } from '../components/DatePicker/theme'
import type { dateRangeTheme } from '../components/DateRange/theme'
import type { descriptionListTheme } from '../components/DescriptionList/theme'
import type { diffTheme } from '../components/Diff/theme'
import type { disclosureTheme } from '../components/Disclosure/theme'
import type { drawerTheme } from '../components/Drawer/theme'
import type { emptyTheme } from '../components/Empty/theme'
import type { fieldTheme } from '../components/Field/theme'
import type { fieldGroupTheme } from '../components/FieldGroup/theme'
import type { fileInputTheme } from '../components/FileInput/theme'
import type { footerTheme } from '../components/Footer/theme'
import type { formErrorsTheme } from '../components/FormErrors/theme'
import type { headerTheme } from '../components/Header/theme'
import type { UIHeaderMenuMode } from '../components/Header/types'
import type { hintTheme } from '../components/Hint/theme'
import type { hoverCardTheme } from '../components/HoverCard/theme'
import type { iconButtonTheme } from '../components/IconButton/theme'
import type { inputTheme } from '../components/Input/theme'
import type { inputGroupTheme } from '../components/InputGroup/theme'
import type { inputOtpTheme } from '../components/InputOTP/theme'
import type { itemGroupTheme } from '../components/Item/Group/theme'
import type { itemTheme } from '../components/Item/theme'
import type { kbdTheme } from '../components/Kbd/theme'
import type { layoutAuthTheme } from '../components/Layout/Auth/theme'
import type { layoutBlogTheme } from '../components/Layout/Blog/theme'
import type { layoutChatTheme } from '../components/Layout/Chat/theme'
import type { layoutDashboardTheme } from '../components/Layout/Dashboard/theme'
import type { layoutDefaultTheme } from '../components/Layout/Default/theme'
import type { layoutDocsTheme } from '../components/Layout/Docs/theme'
import type { layoutLandingTheme } from '../components/Layout/Landing/theme'
import type { linkCardTheme } from '../components/LinkCard/theme'
import type { localeSuggestionTheme } from '../components/LocaleSuggestion/theme'
import type { localeSwitcherTheme } from '../components/LocaleSwitcher/theme'
import type { markerTheme } from '../components/Marker/theme'
import type { menuTheme } from '../components/Menu/theme'
import type { menubarTheme } from '../components/Menubar/theme'
import type { messageTheme } from '../components/Message/theme'
import type { messageScrollerTheme } from '../components/MessageScroller/theme'
import type { modalTheme } from '../components/Modal/theme'
import type { navigationMenuTheme } from '../components/NavigationMenu/theme'
import type { navigationTabsTheme } from '../components/NavigationTabs/theme'
import type { navigationTreeTheme } from '../components/NavigationTree/theme'
import type { numberInputTheme } from '../components/NumberInput/theme'
import type { pageTheme } from '../components/Page/theme'
import type { pageFeedbackTheme } from '../components/PageFeedback/theme'
import type { pageHeaderTheme } from '../components/PageHeader/theme'
import type { pageNavigationTheme } from '../components/PageNavigation/theme'
import type { paginationTheme } from '../components/Pagination/theme'
import type { postMetaTheme } from '../components/PostMeta/theme'
import type { progressTheme } from '../components/Progress/theme'
import type { questionnaireTheme } from '../components/Questionnaire/theme'
import type { radioGroupTheme } from '../components/RadioGroup/theme'
import type { resizableTheme } from '../components/Resizable/theme'
import type { scrollAreaTheme } from '../components/ScrollArea/theme'
import type { sectionTheme } from '../components/Section/theme'
import type { sectionHeaderTheme } from '../components/SectionHeader/theme'
import type { segmentedControlTheme } from '../components/SegmentedControl/theme'
import type { selectTheme } from '../components/Select/theme'
import type { separatorTheme } from '../components/Separator/theme'
import type { settingsModalTheme } from '../components/SettingsModal/theme'
import type { sidebarTheme } from '../components/Sidebar/theme'
import type { skeletonTheme } from '../components/Skeleton/theme'
import type { sliderTheme } from '../components/Slider/theme'
import type { sparklineTheme } from '../components/Sparkline/theme'
import type { spinnerTheme } from '../components/Spinner/theme'
import type { splitViewTheme } from '../components/SplitView/theme'
import type { statTheme } from '../components/Stat/theme'
import type { statusDotTheme } from '../components/StatusDot/theme'
import type { stepsTheme } from '../components/Steps/theme'
import type { switchTheme } from '../components/Switch/theme'
import type { tableTheme } from '../components/Table/theme'
import type { tableOfContentsTheme } from '../components/TableOfContents/theme'
import type { tabsTheme } from '../components/Tabs/theme'
import type { textTheme } from '../components/Text/theme'
import type { textareaTheme } from '../components/Textarea/theme'
import type { textLinkTheme } from '../components/TextLink/theme'
import type { themeToggleTheme } from '../components/ThemeToggle/theme'
import type { toastTheme } from '../components/Toast/theme'
import type { toggleTheme } from '../components/Toggle/theme'
import type { toggleGroupTheme } from '../components/ToggleGroup/theme'
import type { tourTheme } from '../components/Tour/theme'
import type { traceTheme } from '../components/Trace/theme'
import type { UIDensity } from './forms'
import type { UIMessageOverrides } from './messages'
import type { UIVariantSlots } from './theme'

/** Aplana una intersección para que el editor muestre las claves como un solo objeto. */
type Simplify<T> = { [K in keyof T]: T[K] } & {}

/**
 * Dónde van las acciones de una `UICard` respecto a su título: `inline` a su lado, `below` siempre debajo y
 * `auto` debajo cuando la cabecera de la card es estrecha.
 *
 * @since 1.10.0
 * @example `<UICard title="Pedidos" actionsWrap="auto">…</UICard>`
 */
export type UICardActionsWrap = 'inline' | 'below' | 'auto'

/**
 * Lo que `ui.defaults` acepta para un componente: `class`, que se suma a la de cada instancia; `ui`, con
 * clases por slot (los de su `tv()`), si el componente tiene varias partes; y, en algunos componentes, el
 * valor de base de ciertas variantes (`V`). `T` es la función que devuelve `tv()`; un componente sin ella
 * (`UIProse`, `UITooltip`) sólo admite `class`.
 *
 * @since 1.10.0
 * @example
 * ```ts
 * import type { statTheme } from '../components/Stat/theme'
 *
 * type StatDefaults = UIComponentDefaults<typeof statTheme> // { class?: string; ui?: { base?, label?, value?, detail?, change?, … } }
 * ```
 */
export type UIComponentDefaults<T extends ((...args: never[]) => unknown) | undefined = undefined, V = NonNullable<unknown>> = Simplify<
	{
		/** Clases que se suman a las de cada instancia en su elemento raíz (allí donde llega su `class`). */
		readonly class?: string
	} & (T extends (...args: never[]) => unknown ? Readonly<UIVariantSlots<T>> : NonNullable<unknown>) &
		Readonly<V>
>

/** Las variantes de botón que admiten un valor por aplicación: tratamiento, color, tamaño y radio. */
type UIActionChoices = 'color' | 'radius' | 'size' | 'variant'

/** Las variantes de una card enlazada que admiten un valor por aplicación: tratamiento, color, radio y sombra. */
type UILinkCardChoices = 'color' | 'elevation' | 'radius' | 'variant'

/** Las variantes de `UICard` que admiten un valor por aplicación: las de `UILinkCard` y el padding. */
type UICardChoices = 'padding' | UILinkCardChoices

/** Variantes de una acción (`UIButton`, `UILink`) que admiten un valor por aplicación. */
type UIActionDefaults = UIComponentDefaults<typeof buttonTheme, Pick<VariantProps<typeof buttonTheme>, UIActionChoices>>

/**
 * Valores por defecto por aplicación, por componente: la clave es su nombre en camelCase sin el prefijo
 * (`card` es `UICard`, `descriptionList` es `UIDescriptionList`). Cada componente que acepta `class` o `ui`
 * admite aquí las dos, que **se suman** a las de cada instancia: primero las del componente, después las de
 * `ui.defaults` y al final las de la instancia, sin fusionarlas. En un conflicto decide la cascada: las
 * reglas sin capa de la aplicación ganan a las de UI.
 *
 * Además, unas pocas variantes de apariencia general admiten un valor de base: `variant`, `color`, `size` y
 * `radius` en `button`, `link`, `iconButton`, `copyButton`, `themeToggle`, `input` y `textarea`; `size`, `variant`, `color` y `radius` en
 * `avatar`; `variant`, `color` y `radius` en `badge`; `variant`, `color`, `radius`, `elevation`, `padding`,
 * `density` y `actionsWrap` en `card`; `variant`, `color`, `radius` y `elevation` en `linkCard`; `size` en
 * `segmentedControl` y `numberInput`; `size` y `radius` en `composer`; `gap` en
 * `fieldGroup`; `width` en `field`; `variant`, `color` y `size` en `code`; `color` y `underline` en `textLink`; `color`, `size` y `variant` en `progress`; `color` y `size` en `statusDot`;
 * `variant`, `orientation`, `size` y `color` en `steps`, y `density` en `table`. La prop explícita de la instancia gana siempre. Los mensajes
 * (`alert`, `toast`) toman `variant` y `color` sólo por instancia.
 *
 * @since 1.10.0 acepta `class` y `ui` en cada componente, y `padding`, `density`, `actionsWrap` en `card` y
 * `density` en `table`. Antes sólo admitía las variantes de `button`, `link` y `card`.
 * @since 1.12.0 acepta `variant`, `color`, `size` y `radius` en `input`, `variant`, `color` y `radius` en
 * `badge` y `avatar` (que deja `shape`), y ya no `appearance` ni `tone`.
 * @since 1.16.0 `code` (`variant`, `color` y `size`), `fieldGroup` (`gap`), `numberInput` (`size`), `progress`
 * (`color`, `size` y `variant`), `sectionHeader`, `splitView`, `statusDot` (`color` y `size`), `steps`
 * (`variant`, `orientation`, `size` y `color`), `text` y `textLink` (`color` y `underline`).
 * @example
 * ```ts
 * export default defineMeekoConfig({
 * 	modules: ['@meekojs/ui'],
 * 	ui: {
 * 		defaults: {
 * 			card: { padding: 'sm', ui: { header: 'panel-card-header' } },
 * 			table: { density: 'compact', class: 'panel-table' },
 * 			stat: { ui: { value: 'panel-stat-value' } },
 * 		},
 * 	},
 * })
 * ```
 */
export interface UIDefaults {
	/**
	 * `UIAccordion`: `class` llega al elemento raíz, y `layout` (`divided` o `card`) es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly accordion?: UIComponentDefaults<typeof accordionTheme, Pick<VariantProps<typeof accordionTheme>, 'layout'>>
	/** `UIAccountSwitcher`, desde `2.0`. */
	readonly accountSwitcher?: UIComponentDefaults<typeof accountSwitcherTheme>
	readonly alert?: UIComponentDefaults<typeof alertTheme>
	readonly aspectRatio?: UIComponentDefaults<typeof aspectRatioTheme, Pick<VariantProps<typeof aspectRatioTheme>, 'radius'>>
	/**
	 * `UIAttachment`: `class` llega a la raíz, y `orientation` (`row` o `card`) y `size` (`sm` o `md`) son sus valores de base.
	 *
	 * @since 1.15.0
	 */
	readonly attachment?: UIComponentDefaults<typeof attachmentTheme, Pick<VariantProps<typeof attachmentTheme>, 'orientation' | 'size'>>
	/**
	 * `UIAttachmentGroup`: `class` llega al `<ul>`, y `layout` (`list`, `grid` o `scroll`) es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly attachmentGroup?: UIComponentDefaults<typeof attachmentGroupTheme, Pick<VariantProps<typeof attachmentGroupTheme>, 'layout'>>
	/**
	 * `UIAvatar`: `class` llega a la caja, y `size`, `variant`, `color` y `radius` son sus valores de base.
	 *
	 * @since 1.10.0
	 * @since 1.12.0 `variant`, `color` y `radius` sustituyen a `shape`.
	 */
	readonly avatar?: UIComponentDefaults<typeof avatarTheme, Pick<VariantProps<typeof avatarTheme>, 'color' | 'radius' | 'size' | 'variant'>>
	/**
	 * `UIBadge`: `class` llega a la etiqueta, y `variant`, `color` y `radius` son sus valores de base.
	 *
	 * @since 1.12.0 `variant`, `color` y `radius`.
	 */
	readonly badge?: UIComponentDefaults<typeof badgeTheme, Pick<VariantProps<typeof badgeTheme>, 'color' | 'radius' | 'variant'>>
	/**
	 * `UIBarList`: `class` llega a la lista, y `color`, `size` y `variant` son los valores de base de sus barras; `ui` añade clases a `base`, `item`, `label`, `link`, `value`, `note`, `bar` e `indicator`.
	 *
	 * @since 2.4.0
	 */
	readonly barList?: UIComponentDefaults<typeof barListTheme, Pick<VariantProps<typeof barListTheme>, 'color' | 'size' | 'variant'>>
	readonly breadcrumb?: UIComponentDefaults<typeof breadcrumbTheme>
	/**
	 * `UIBubble`: `class` llega a la raíz, y `variant` y `align` son sus valores de base; `ui` añade clases a `base`, `content`, `toggle` y `reactions`.
	 *
	 * @since 1.15.0
	 */
	readonly bubble?: UIComponentDefaults<typeof bubbleTheme, Pick<VariantProps<typeof bubbleTheme>, 'align' | 'variant'>>
	/**
	 * `UIBubbleGroup`: `class` llega al `<div>`, y `align` es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly bubbleGroup?: UIComponentDefaults<typeof bubbleGroupTheme, Pick<VariantProps<typeof bubbleGroupTheme>, 'align'>>
	readonly button?: UIActionDefaults
	/**
	 * `UIButtonGroup`: `class` llega al `role="group"`, como la prop de la instancia.
	 *
	 * @since 1.15.0
	 */
	readonly buttonGroup?: UIComponentDefaults<typeof buttonGroupTheme>
	/**
	 * `UICalendar`: `class` llega al elemento raíz, como la prop de la instancia.
	 *
	 * @since 1.15.0
	 */
	readonly calendar?: UIComponentDefaults<typeof calendarTheme>
	/** `UICard`: `variant`, `color`, `radius`, `elevation` y `padding` son valores de base de su receta (`cardTheme`). */
	readonly card?: UIComponentDefaults<
		typeof cardTheme,
		Pick<VariantProps<typeof cardTheme>, UICardChoices> & {
			/** Densidad de base; un `padding` de `ui.defaults` o de la instancia gana sobre ella. */
			readonly density?: UIDensity
			/**
			 * Posición de base de las acciones; la prop `actionsWrap` de la instancia gana sobre ella.
			 *
			 * @since 1.10.0
			 */
			readonly actionsWrap?: UICardActionsWrap
		}
	>
	/**
	 * `UICarousel`: `class` llega a la región, y `orientation` es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly carousel?: UIComponentDefaults<typeof carouselTheme, Pick<VariantProps<typeof carouselTheme>, 'orientation'>>
	/**
	 * `UIChart`: `class` llega al `<figure>`, `ui` a sus slots y `size` es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly chart?: UIComponentDefaults<typeof chartTheme, Pick<VariantProps<typeof chartTheme>, 'size'>>
	readonly checkbox?: UIComponentDefaults<typeof checkboxTheme, Pick<VariantProps<typeof checkboxTheme>, 'size'>>
	/**
	 * `UICode`: `class` llega al `<code>`, y `variant`, `color` y `size` son sus valores de base.
	 *
	 * @since 1.18.0
	 */
	readonly code?: UIComponentDefaults<typeof codeTheme, Pick<VariantProps<typeof codeTheme>, 'color' | 'size' | 'variant'>>
	readonly codeBlock?: UIComponentDefaults<typeof codeBlockTheme>
	/**
	 * `UIColorInput`: `class` llega a la fila, `ui` a sus slots (`base`, `swatches`, `swatch`, `custom`, `pick`, `picker`, `value`
	 * y `clear`) y `size` es su valor de base.
	 *
	 * @since 2.4.0
	 */
	readonly colorInput?: UIComponentDefaults<typeof colorInputTheme, Pick<VariantProps<typeof colorInputTheme>, 'size'>>
	readonly combobox?: UIComponentDefaults<typeof comboboxTheme, Pick<VariantProps<typeof inputTheme>, UIActionChoices>>
	readonly commandPalette?: UIComponentDefaults<typeof commandPaletteTheme>
	/**
	 * `UIComposer`: `class` llega a la raíz (el `<form>`), `ui` a sus slots (`base`, `field`, `attachments`, `input`,
	 * `toolbar`, `actions`, `submit` y `footer`), y `size` y `radius` son sus valores de base.
	 *
	 * @since 1.18.0
	 */
	readonly composer?: UIComponentDefaults<typeof composerTheme, Pick<VariantProps<typeof composerTheme>, 'radius' | 'size'>>
	readonly container?: UIComponentDefaults<typeof containerTheme>
	/**
	 * `UIContextMenu`: `class` llega a la zona que abre el menú, como la prop de la instancia.
	 *
	 * @since 1.15.0
	 */
	readonly contextMenu?: UIComponentDefaults<typeof contextMenuTheme>
	/** `UIConversations`, desde `2.0`. */
	readonly conversations?: UIComponentDefaults<typeof conversationsTheme>
	/**
	 * `UICopyButton`: `class` llega al botón, y `variant`, `color`, `size` y `radius` son sus valores de base.
	 *
	 * @since 1.10.0
	 */
	readonly copyButton?: UIComponentDefaults<typeof copyButtonTheme, Pick<VariantProps<typeof copyButtonTheme>, UIActionChoices>>
	/**
	 * `UIDateField`: `class` llega al campo y `ui` a sus slots (`base`, `field`, `segment`, `literal` y `error`); el aspecto del campo (`variant`, `color`, `size` y `radius`) sale de `ui.defaults.input`.
	 *
	 * @since 1.16.0
	 */
	readonly dateField?: UIComponentDefaults<typeof dateFieldTheme>
	/**
	 * `UIDatePicker`: `class` llega al `<input>`, `ui` a sus slots (`base`, `input`, `trigger` y `popover`) y `size` es su valor de base; el resto del aspecto del campo (`variant`, `color` y `radius`) sale de `ui.defaults.input`.
	 *
	 * @since 1.15.0
	 */
	readonly datePicker?: UIComponentDefaults<typeof datePickerTheme, Pick<VariantProps<typeof datePickerTheme>, 'size'>>
	/**
	 * `UIDataTable`: `class` llega al elemento raíz, como la prop de la instancia.
	 *
	 * @since 1.15.0
	 */
	readonly dataTable?: UIComponentDefaults<typeof dataTableTheme>
	/**
	 * `UIDateRange`: `class` llega al `<fieldset>`, como la prop de la instancia.
	 *
	 * @since 1.11.0
	 */
	readonly dateRange?: UIComponentDefaults<typeof dateRangeTheme, Pick<VariantProps<typeof dateRangeTheme>, 'size'>>
	readonly descriptionList?: UIComponentDefaults<typeof descriptionListTheme>
	readonly diff?: UIComponentDefaults<typeof diffTheme>
	readonly disclosure?: UIComponentDefaults<typeof disclosureTheme>
	readonly drawer?: UIComponentDefaults<typeof drawerTheme>
	readonly empty?: UIComponentDefaults<typeof emptyTheme>
	readonly field?: UIComponentDefaults<typeof fieldTheme, Pick<VariantProps<typeof fieldTheme>, 'width'>>
	/**
	 * `UIFieldGroup`: `class` llega al elemento raíz, `ui` a sus slots (`base`, `legend`, `description`, `items` y
	 * `footer`) y `gap` es su valor de base.
	 *
	 * @since 1.18.0
	 */
	readonly fieldGroup?: UIComponentDefaults<typeof fieldGroupTheme, Pick<VariantProps<typeof fieldGroupTheme>, 'gap'>>
	readonly fileInput?: UIComponentDefaults<typeof fileInputTheme>
	readonly footer?: UIComponentDefaults<typeof footerTheme>
	/**
	 * `UIFormErrors`: `class` llega al `<UIAlert>` y `ui`, a sus slots (`base`, `list` y `link`).
	 *
	 * @since 2.1.0
	 */
	readonly formErrors?: UIComponentDefaults<typeof formErrorsTheme>
	/**
	 * `UIHeader`: `class` llega a la raíz, `ui` a sus slots y `menuMode` (`dropdown` o `drawer`) es cómo se abre su menú
	 * de pantallas estrechas; la prop de la instancia gana.
	 *
	 * @since 1.18.0
	 */
	readonly header?: UIComponentDefaults<typeof headerTheme, { readonly menuMode?: UIHeaderMenuMode }>
	/**
	 * `UIHint`: `class` llega al botón, como la prop de la instancia.
	 *
	 * @since 1.10.0
	 */
	readonly hint?: UIComponentDefaults<typeof hintTheme>
	/**
	 * `UIHoverCard`: `class` llega al contenido de la tarjeta, como la prop de la instancia.
	 *
	 * @since 1.15.0
	 */
	readonly hoverCard?: UIComponentDefaults<typeof hoverCardTheme>
	/**
	 * `UIIconButton`: `class` llega al botón o al enlace, y `variant`, `color`, `size` y `radius` son sus valores de base.
	 *
	 * @since 1.10.0
	 */
	readonly iconButton?: UIComponentDefaults<typeof iconButtonTheme, Pick<VariantProps<typeof iconButtonTheme>, UIActionChoices>>
	/** `UIInput`: `class` llega al `<input>`, y `variant`, `color`, `size` y `radius` son sus valores de base. */
	readonly input?: UIComponentDefaults<typeof inputTheme, Pick<VariantProps<typeof inputTheme>, UIActionChoices>>
	/**
	 * `UIInputGroup`: `class` llega a la caja del campo, y `ui` a sus slots (`base`, `top`, `start`, `control`, `end` y `bottom`).
	 *
	 * @since 1.15.0
	 */
	readonly inputGroup?: UIComponentDefaults<typeof inputGroupTheme>
	/**
	 * `UIInputOTP`: `class` llega al elemento raíz, y `size` es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly inputOtp?: UIComponentDefaults<typeof inputOtpTheme, Pick<VariantProps<typeof inputOtpTheme>, 'size'>>
	/** `UIBlogArticle`, desde `2.0`. */
	readonly blogArticle?: UIComponentDefaults<typeof blogArticleTheme>
	/** `UIPageFeedback`, desde `2.0`. */
	readonly pageFeedback?: UIComponentDefaults<typeof pageFeedbackTheme>
	/** `UIPostMeta`, desde `2.0`. */
	readonly postMeta?: UIComponentDefaults<typeof postMetaTheme>
	/** `UIBlogPosts`, desde `2.0`: `layout` (`list` o `grid`) es su valor de base. */
	readonly blogPosts?: UIComponentDefaults<typeof blogPostsTheme, Pick<VariantProps<typeof blogPostsTheme>, 'layout'>>
	/**
	 * `UIItem`: `class` llega a la fila, y `variant` y `size` son sus valores de base.
	 *
	 * @since 1.15.0
	 */
	readonly item?: UIComponentDefaults<typeof itemTheme, Pick<VariantProps<typeof itemTheme>, 'size' | 'variant'>>
	/**
	 * `UIItemGroup`: `class` llega a la lista (`<ul>` u `<ol>`), y `layout` (`divided`, `card` o `spaced`) es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly itemGroup?: UIComponentDefaults<typeof itemGroupTheme, Pick<VariantProps<typeof itemGroupTheme>, 'layout'>>
	readonly kbd?: UIComponentDefaults<typeof kbdTheme, Pick<VariantProps<typeof kbdTheme>, 'size'>>
	/** `UILayoutAuth`, desde `1.16`. */
	readonly layoutAuth?: UIComponentDefaults<typeof layoutAuthTheme>
	/** `UILayoutBlog`, desde `1.16`. */
	readonly layoutBlog?: UIComponentDefaults<typeof layoutBlogTheme>
	/** `UILayoutChat`, desde `1.16`. */
	readonly layoutChat?: UIComponentDefaults<typeof layoutChatTheme>
	/** `UILayoutDashboard`, desde `1.16`; `align` (`center` o `start`), desde `2.2`. */
	readonly layoutDashboard?: UIComponentDefaults<typeof layoutDashboardTheme, Pick<VariantProps<typeof layoutDashboardTheme>, 'align'>>
	/** `UILayoutDefault`, desde `1.15`. */
	readonly layoutDefault?: UIComponentDefaults<typeof layoutDefaultTheme>
	/** `UILayoutDocs`, desde `2.0`. */
	readonly layoutDocs?: UIComponentDefaults<typeof layoutDocsTheme>
	/** `UILayoutLanding`, desde `1.16`. */
	readonly layoutLanding?: UIComponentDefaults<typeof layoutLandingTheme>
	readonly link?: UIActionDefaults
	/** `UILinkCard`: `variant`, `color`, `radius` y `elevation` son valores de base de su receta (`linkCardTheme`). */
	readonly linkCard?: UIComponentDefaults<typeof linkCardTheme, Pick<VariantProps<typeof linkCardTheme>, UILinkCardChoices>>
	readonly localeSuggestion?: UIComponentDefaults<typeof localeSuggestionTheme>
	readonly localeSwitcher?: UIComponentDefaults<typeof localeSwitcherTheme>
	/** `UIMarkdownEditor`, del módulo `@meekojs/ui/editor`. */
	readonly markdownEditor?: UIComponentDefaults<typeof markdownEditorTheme>
	/**
	 * `UIMarker`: `class` llega a la raíz, y `variant` es su valor de base; `ui` añade clases a `base`, `icon`, `label` y `dots`.
	 *
	 * @since 1.15.0
	 */
	readonly marker?: UIComponentDefaults<typeof markerTheme, Pick<VariantProps<typeof markerTheme>, 'variant'>>
	/**
	 * `class` llega a la lista del menú, como la prop de la instancia.
	 *
	 * @since 1.10.0
	 */
	readonly menu?: UIComponentDefaults<typeof menuTheme>
	/**
	 * `UIMenubar`: `class` llega a la barra, y `ui` a sus slots (`base`, `wrapper`, `trigger`, `menu`, `submenu`, `item`,
	 * `icon`, `label`, `shortcut`, `separator`, `group`, `groupLabel`, `indicator` y `chevron`).
	 *
	 * @since 1.15.0
	 */
	readonly menubar?: UIComponentDefaults<typeof menubarTheme>
	/**
	 * `UIMessage`: `class` llega al `<article>`, y `align` es su valor de base; `ui` añade clases a sus slots.
	 *
	 * @since 1.15.0
	 */
	readonly message?: UIComponentDefaults<typeof messageTheme, Pick<VariantProps<typeof messageTheme>, 'align' | 'continued'>>
	/**
	 * `UIMessageScroller`: `class` llega a la raíz, y `ui` a sus slots (`base`, `scroller`, `list`, `sentinel`, `controls`,
	 * `button`, `count`, `loading` e `indicator`); `position` y `maxHeight` son sus valores de base.
	 *
	 * @since 1.15.0
	 */
	readonly messageScroller?: UIComponentDefaults<typeof messageScrollerTheme, Pick<VariantProps<typeof messageScrollerTheme>, 'maxHeight' | 'position'>>
	readonly modal?: UIComponentDefaults<typeof modalTheme>
	/**
	 * `UINavigationMenu`: `class` llega a la navegación, y `ui` a sus slots (`base`, `list`, `item`, `link`, `trigger`,
	 * `chevron`, `panel`, `grid`, `entry`, `title`, `description` y `icon`).
	 *
	 * @since 1.15.0
	 */
	readonly navigationMenu?: UIComponentDefaults<typeof navigationMenuTheme>
	readonly navigationTabs?: UIComponentDefaults<typeof navigationTabsTheme, Pick<VariantProps<typeof navigationTabsTheme>, 'radius'>>
	readonly navigationTree?: UIComponentDefaults<typeof navigationTreeTheme>
	/**
	 * `UINumberInput`: `class` llega al `<input>`, `ui` a sus slots (`base`, `input`, `stepper` y `button`) y `size`
	 * es su valor de base; el resto del aspecto del campo (`variant`, `color` y `radius`) sale de `ui.defaults.input`.
	 *
	 * @since 1.18.0
	 */
	readonly numberInput?: UIComponentDefaults<typeof numberInputTheme, Pick<VariantProps<typeof numberInputTheme>, 'size'>>
	readonly page?: UIComponentDefaults<typeof pageTheme>
	readonly pageHeader?: UIComponentDefaults<typeof pageHeaderTheme>
	readonly pageNavigation?: UIComponentDefaults<typeof pageNavigationTheme>
	readonly pagination?: UIComponentDefaults<typeof paginationTheme>
	/** `class` llega al contenido del popover, como la prop de la instancia. */
	readonly popover?: UIComponentDefaults
	readonly prose?: UIComponentDefaults
	/**
	 * `UIQuestionnaire`: `class` llega al `<form>`, y `ui` a sus slots (`base`, `progress`, `status`, `bar`, `question`,
	 * `title`, `optional`, `description`, `options`, `error`, `actions`, `end`, `summary`, `summaryList`, `summaryItem`,
	 * `summaryTerm` y `summaryAnswer`).
	 *
	 * @since 1.15.0
	 */
	/**
	 * `UIProgress`: `color`, `size` y `variant` de base; `class` llega a la pista y `ui` a `base` e `indicator`.
	 *
	 * @since 1.18.0
	 */
	readonly progress?: UIComponentDefaults<typeof progressTheme, Pick<VariantProps<typeof progressTheme>, 'color' | 'size' | 'variant'>>
	readonly questionnaire?: UIComponentDefaults<typeof questionnaireTheme>
	readonly radioGroup?: UIComponentDefaults<typeof radioGroupTheme, Pick<VariantProps<typeof radioGroupTheme>, 'radius'>>
	/**
	 * `UIResizable`: `class` llega al grupo, y `orientation` es su valor de base.
	 *
	 * @since 1.15.0
	 */
	readonly resizable?: UIComponentDefaults<typeof resizableTheme, Pick<VariantProps<typeof resizableTheme>, 'orientation'>>
	/**
	 * `UIScrollArea`: `class` llega a la caja, y `orientation` y `maxHeight` son sus valores de base.
	 *
	 * @since 1.15.0
	 */
	readonly scrollArea?: UIComponentDefaults<typeof scrollAreaTheme, Pick<VariantProps<typeof scrollAreaTheme>, 'maxHeight' | 'orientation'>>
	/**
	 * `UISection`: `class` llega a la banda, y `ui` a sus partes (`base` y `container`).
	 *
	 * @since 1.18.0
	 */
	readonly section?: UIComponentDefaults<typeof sectionTheme>
	/**
	 * `UISectionHeader`: `class` llega al bloque, y `ui` a sus partes.
	 *
	 * @since 1.18.0
	 */
	readonly sectionHeader?: UIComponentDefaults<typeof sectionHeaderTheme>
	/**
	 * `size` de base; la prop de la instancia gana sobre él.
	 *
	 * @since 1.10.0
	 */
	readonly segmentedControl?: UIComponentDefaults<typeof segmentedControlTheme, Pick<VariantProps<typeof segmentedControlTheme>, 'radius' | 'size'>>
	readonly select?: UIComponentDefaults<typeof selectTheme, Pick<VariantProps<typeof inputTheme>, UIActionChoices>>
	readonly separator?: UIComponentDefaults<typeof separatorTheme>
	/** `UISettingsModal`, desde `2.1`. */
	readonly settingsModal?: UIComponentDefaults<typeof settingsModalTheme>
	readonly sidebar?: UIComponentDefaults<typeof sidebarTheme>
	readonly skeleton?: UIComponentDefaults<typeof skeletonTheme>
	readonly slider?: UIComponentDefaults<typeof sliderTheme, Pick<VariantProps<typeof sliderTheme>, 'size'>>
	/**
	 * `UISparkline`, también el de `UIStat trend`: `class` llega al `<svg>`, y `ui` a `base`, `area` y `line`.
	 *
	 * @since 1.10.0
	 */
	readonly sparkline?: UIComponentDefaults<typeof sparklineTheme>
	readonly spinner?: UIComponentDefaults<typeof spinnerTheme, Pick<VariantProps<typeof spinnerTheme>, 'color' | 'size'>>
	/**
	 * `UISplitView`: `class` llega a la card, y `ui` a `base` y `body` (los de la card) y a los paneles.
	 *
	 * @since 1.18.0
	 */
	readonly splitView?: UIComponentDefaults<typeof splitViewTheme>
	readonly stat?: UIComponentDefaults<typeof statTheme>
	/**
	 * `UIStatusDot`: `color` y `size` de base; `class` llega al punto y `ui` a `base` y `ping`.
	 *
	 * @since 1.18.0
	 */
	readonly statusDot?: UIComponentDefaults<typeof statusDotTheme, Pick<VariantProps<typeof statusDotTheme>, 'color' | 'size'>>
	/**
	 * `UISteps`: `variant`, `orientation`, `size` y `color` de base; `class` llega al `<ol>` y `ui` a sus slots.
	 *
	 * @since 1.18.0
	 */
	readonly steps?: UIComponentDefaults<typeof stepsTheme, Pick<VariantProps<typeof stepsTheme>, 'color' | 'orientation' | 'size' | 'variant'>>
	readonly switch?: UIComponentDefaults<typeof switchTheme, Pick<VariantProps<typeof switchTheme>, 'size'>>
	/** `class` llega a la `<table>`, como la prop de la instancia; el contenedor es `ui.base`. */
	readonly table?: UIComponentDefaults<typeof tableTheme, Pick<VariantProps<typeof tableTheme>, 'density'>>
	readonly tableOfContents?: UIComponentDefaults<typeof tableOfContentsTheme>
	readonly tabs?: UIComponentDefaults<typeof tabsTheme>
	/**
	 * `UIText`: `class` llega al elemento del texto.
	 *
	 * @since 1.18.0
	 */
	readonly text?: UIComponentDefaults<typeof textTheme>
	/**
	 * `UITextarea`: `class` llega al `<textarea>`, y `variant`, `color`, `size` y `radius` son sus valores de base, como en `input`.
	 *
	 * @since 1.16.0 admite `variant`, `color`, `size` y `radius`.
	 */
	readonly textarea?: UIComponentDefaults<typeof textareaTheme, Pick<VariantProps<typeof textareaTheme>, UIActionChoices>>
	/**
	 * `UITextLink`: `class` llega al enlace, `ui` a sus slots (`base`, `start`, `end` e `icon`), y `color` y
	 * `underline` son sus valores de base.
	 *
	 * @since 1.18.0
	 */
	readonly textLink?: UIComponentDefaults<typeof textLinkTheme, Pick<VariantProps<typeof textLinkTheme>, 'color' | 'underline'>>
	/**
	 * `UIThemeToggle`: `class` llega al `<form>`, `ui` a sus slots, y `variant`, `color`, `size` y `radius` son sus
	 * valores de base, desde 2.1.0.
	 */
	readonly themeToggle?: UIComponentDefaults<typeof themeToggleTheme, Pick<VariantProps<typeof themeToggleTheme>, UIActionChoices>>
	/** Sólo `ui`: un `UIToast` no recibe `class`. También se aplica a los avisos de `useToast()`. */
	readonly toast?: Omit<UIComponentDefaults<typeof toastTheme>, 'class'>
	/**
	 * `UIToggle`: `class` llega al botón, y `variant`, `color`, `size` y `radius` son sus valores de base.
	 *
	 * @since 1.15.0
	 */
	readonly toggle?: UIComponentDefaults<typeof toggleTheme, Pick<VariantProps<typeof toggleTheme>, UIActionChoices>>
	/**
	 * `UIToggleGroup`: `class` llega al `role="group"`, `ui` a sus slots (`base`, `item` e `icon`), y `variant`, `color`,
	 * `size` y `radius` son sus valores de base.
	 *
	 * @since 1.15.0
	 */
	readonly toggleGroup?: UIComponentDefaults<typeof toggleGroupTheme, Pick<VariantProps<typeof toggleGroupTheme>, UIActionChoices>>
	readonly tooltip?: UIComponentDefaults
	/**
	 * `UITrace`: `class` llega a la raíz y `ui` a sus slots (`list`, `item`, `marker`, `line`, `title`, `detail`…).
	 *
	 * @since 1.15.0
	 */
	readonly trace?: UIComponentDefaults<typeof traceTheme>
	/** `UITour`, desde `2.1`. */
	readonly tour?: UIComponentDefaults<typeof tourTheme>
}

/**
 * Sustituciones de los tokens `--ui-*` para una aplicación; admiten valores CSS o referencias a sus
 * variables. `packages/ui/DESIGN.md` explica cada token.
 *
 * Un color de marca (`primary`, `secondary`, `success`, `info`, `warning` o `danger`) es el paso 9 de su escala, en
 * los dos temas: el resto de pasos y su texto se derivan de él en el navegador (`styles/palette.css`), así que un
 * literal, un `var(…)` o cualquier color CSS cambian la escala entera.
 *
 * @example
 * ```ts
 * export default defineMeekoConfig({
 * 	modules: ['@meekojs/ui'],
 * 	ui: { tokens: { primary: '#2563eb', radius: '0.5rem' } },
 * })
 * ```
 */
export interface UITokens {
	/** El color primario: un color literal genera su escala; otro valor sustituye `--ui-color-primary` y el paso 9. */
	readonly primary?: string
	readonly primaryHover?: string
	readonly onPrimary?: string
	readonly surface?: string
	readonly surfaceHover?: string
	readonly text?: string
	readonly textSoft?: string
	readonly muted?: string
	readonly border?: string
	/**
	 * Borde fuerte: el de un panel discreto (`--ui-color-border-strong`) y el de los controles de formulario
	 * (`--ui-color-control-border`, que es `--ui-border-strong` en la página y en las superficies neutras). Debe
	 * llegar a 3:1 sobre el fondo de la página y el de los campos.
	 */
	readonly borderStrong?: string
	readonly controlPadding?: string
	/** El color de peligro: un color literal genera su escala; otro valor sustituye los pasos 9 y 11. */
	readonly danger?: string
	/** El color secundario: un color literal genera su escala; otro valor sustituye el paso 9. */
	readonly secondary?: string
	/** El color de éxito: un color literal genera su escala; otro valor sustituye `--ui-color-success` y el paso 9. */
	readonly success?: string
	/** El color informativo: un color literal genera su escala; otro valor sustituye `--ui-color-info` y el paso 9. */
	readonly info?: string
	/** El color de aviso: un color literal genera su escala; otro valor sustituye `--ui-color-warning` y el paso 9. */
	readonly warning?: string
	/**
	 * El color del anillo de foco de la página y de las superficies neutras: uno literal se mueve en luminosidad hasta
	 * 3:1 sobre ellas en cada tema (también el que se deriva de un `primary` literal); otro valor se escribe tal cual.
	 */
	readonly ring?: string
	readonly radius?: string
	readonly font?: string
	/**
	 * La fuente monoespaciada (`--ui-font-mono`), la del código y los textos técnicos.
	 *
	 * @since 1.18.0
	 */
	readonly fontMono?: string
	readonly controlHeight?: string
	readonly controlWeight?: string
	readonly controlFontSize?: string
	readonly accentSoft?: string
	readonly accentText?: string
	/**
	 * El neutro de la página por tema: `surface` es el fondo (`--ui-color-surface-1`) y `text` el texto
	 * (`--ui-color-surface-12`), de los que se derivan el resto de pasos neutros. Sin esta opción, `surface` y `text`
	 * escriben un único valor para los dos temas.
	 *
	 * @since 1.18.0
	 * @example
	 * ```ts
	 * ui: { tokens: { page: { light: { surface: '#f8fafc', text: '#0f172a' }, dark: { surface: '#0f172a', text: '#f1f5f9' } } } }
	 * ```
	 */
	readonly page?: UIPageTokens
}

/**
 * El fondo y el texto de la página en un tema; véase {@link UITokens.page}.
 *
 * @since 1.18.0
 */
export interface UIPageNeutral {
	/** Fondo de la página (`--ui-color-surface-1`). */
	readonly surface?: string
	/** Texto de la página (`--ui-color-surface-12`). */
	readonly text?: string
}

/**
 * El neutro de la página en cada tema; véase {@link UITokens.page}.
 *
 * @since 1.18.0
 */
export interface UIPageTokens {
	readonly light?: UIPageNeutral
	readonly dark?: UIPageNeutral
}

/**
 * Lo que el Tailwind Merge de UI debe saber de las utilidades del proyecto para fusionar bien las clases de un
 * componente (`class`, `ui`, `ui.defaults`) con las de su receta.
 *
 * El módulo lee solo los `--text-*`, `--tracking-*`, `--font-weight-*` y `--radius-*` del `@theme` de
 * `app/styles/main.css` y de sus `@import` (locales y de paquetes que se resuelven), y los suma a estas listas: solo
 * hay que escribirlas para un nombre que no sale de ahí (un `@theme` en otro archivo, o un `@source inline`).
 *
 * @since 1.18.0
 */
export interface UIMergeOptions {
	/**
	 * Nombres de los tamaños de texto propios del proyecto, sin `text-`: `['body', 'lead']` para `--text-body` y
	 * `--text-lead` en su `@theme`. Sin registrarlo, Tailwind Merge toma `text-body` por un color y lo fusiona con el
	 * de la receta (`text-ui-muted`), que desaparece sin aviso. Los tamaños de Tailwind (`text-sm`, `text-2xl`…) y los
	 * papeles de `UIText` ya se reconocen.
	 *
	 * @since 1.18.0
	 * @example
	 * ```ts
	 * export default defineMeekoConfig({ modules: ['@meekojs/ui'], ui: { merge: { textSizes: ['body', 'lead'] } } })
	 * ```
	 */
	readonly textSizes?: readonly string[]
	/**
	 * Nombres de los interletrados propios (`--tracking-wide-xl` → `'wide-xl'`), que Tailwind Merge confundiría con
	 * otra utilidad `tracking-*`.
	 *
	 * @since 2.0.0
	 */
	readonly trackings?: readonly string[]
	/**
	 * Nombres de los pesos de fuente propios (`--font-weight-heavy` → `'heavy'`), que Tailwind Merge tomaría por una
	 * familia (`font-heavy`).
	 *
	 * @since 2.0.0
	 */
	readonly fontWeights?: readonly string[]
	/**
	 * Nombres de los radios propios (`--radius-pill` → `'pill'`) que Tailwind Merge no reconoce en `rounded-pill`.
	 *
	 * @since 2.0.0
	 */
	readonly radii?: readonly string[]
}

/** Configuración del módulo UI en `meeko.config.ts`. */
export interface UIOptions {
	readonly tokens?: UITokens
	readonly defaults?: UIDefaults
	/**
	 * Carga la base global de UI: reset, `body`, selección y foco, en la capa `ui-base`, que cualquier
	 * regla sin capa de la aplicación sobrescribe. `true` por defecto; `false` la omite y la aplicación
	 * escribe la suya.
	 */
	readonly base?: boolean
	/**
	 * Idioma de los textos propios de los componentes sin `@meekojs/i18n` (`"es"` por defecto). Con
	 * ese módulo manda el idioma del documento y éste es el respaldo de un idioma sin textos.
	 */
	readonly locale?: string
	/** Textos por idioma: sobrescriben los del paquete (`es`, `en`) o añaden otros idiomas. */
	readonly messages?: Readonly<Record<string, UIMessageOverrides>>
	/**
	 * Utilidades del proyecto que el Tailwind Merge de los componentes debe reconocer, como sus tamaños de texto.
	 *
	 * @since 1.18.0
	 */
	readonly merge?: UIMergeOptions
}
