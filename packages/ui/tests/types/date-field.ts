import type { UIDefaults } from '@meekojs/ui'
import type { DateFieldIssue, UIDateFieldProps } from '@meekojs/ui/runtime'

import type { ComponentEmits, ComponentModels, ComponentProps } from '../../dist/app/components/DateField/Index.d.meeko.ts'

// The public type and the props of the compiled component accept the same thing.
const dateField = (props: ComponentProps & UIDateFieldProps): void => void props

dateField({})
dateField({ id: 'birthday', name: 'birthday', form: 'profile', required: true, disabled: false, readonly: false, min: '2026-01-01', max: '2026-12-31' })
dateField({ label: 'Fecha', labelledBy: 'title', invalid: true, describedBy: 'hint', variant: 'soft', color: 'primary', size: 'lg', radius: 'full', class: 'mine', ui: { base: 'a', field: 'b', segment: 'c', literal: 'd', error: 'e' } })
dateField({ modelValue: '2026-11-22', onChange: (value) => void value.length })

// @ts-expect-error The slots are those of the component.
dateField({ ui: { input: 'x' } })
// @ts-expect-error The value is a text `YYYY-MM-DD`.
dateField({ modelValue: new Date() })

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const change: Equal<ComponentEmits['change'], [value: string]> = true
const models: Equal<keyof ComponentModels, 'default'> = true
const issue: DateFieldIssue = 'incomplete'
const defaults: UIDefaults = { dateField: { class: 'field', ui: { segment: 'segment' } } }

void [change, models, issue, defaults]
