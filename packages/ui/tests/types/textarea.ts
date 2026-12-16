import type { UITextareaProps } from '@meekojs/ui/runtime'

import type { ComponentProps } from '../../dist/app/components/Textarea/Index.d.meeko.ts'

// The public type and the props of the compiled component accept the same thing.
const textarea = (props: ComponentProps & UITextareaProps): void => void props

textarea({})
textarea({ name: 'comment', rows: 4, variant: 'soft', color: 'primary', size: 'sm', radius: 'lg', class: 'mine' })
// `maxRows` is a number of lines, although the recipe also has a variant with that name.
textarea({ autoGrow: true, maxRows: 8 })

// @ts-expect-error The lines are a number.
textarea({ autoGrow: true, maxRows: true })
// @ts-expect-error The lines are a number.
textarea({ autoGrow: true, maxRows: '8' })
