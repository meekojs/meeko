import type { FormField } from '@meekojs/meeko/framework'
import type { UIContainerGutter, UIContainerSize, UIContainerTag } from '@meekojs/ui'

import type * as App from '../../dist/app/components/App/Index.d.meeko.ts'
import type * as InternalModal from '../../dist/app/components/App/internal/ModalInstance.d.meeko.ts'
import type * as Button from '../../dist/app/components/Button/Index.d.meeko.ts'
import type * as Card from '../../dist/app/components/Card/Index.d.meeko.ts'
import type * as Checkbox from '../../dist/app/components/Checkbox/Index.d.meeko.ts'
import type * as Container from '../../dist/app/components/Container/Index.d.meeko.ts'
import type * as Field from '../../dist/app/components/Field/Index.d.meeko.ts'
import type * as Input from '../../dist/app/components/Input/Index.d.meeko.ts'
import type * as Modal from '../../dist/app/components/Modal/Index.d.meeko.ts'
import type * as RadioGroup from '../../dist/app/components/RadioGroup/Index.d.meeko.ts'
import type * as Slider from '../../dist/app/components/Slider/Index.d.meeko.ts'
import type * as Table from '../../dist/app/components/Table/Index.d.meeko.ts'

type Components = [App.ComponentProps, Button.ComponentProps, Card.ComponentProps, Field.ComponentProps, Input.ComponentProps, Modal.ComponentProps, Table.ComponentProps<{ id: number }>, InternalModal.ComponentProps]
const modal: Modal.ComponentProps = {
	title: 'Confirm',
	onDismiss: (reason) => {
		const checked: 'escape' | 'backdrop' | 'button' | 'native' = reason
		void checked
	},
}
const wrong: Modal.ComponentProps = {
	title: 'Confirm',
	// @ts-expect-error The event argument remains typed after declaration relocation.
	onDismiss: (reason: number) => {
		void reason
	},
}
export type { Components }
void [modal, wrong]
const container: Container.ComponentProps = { size: '4k', gutter: 'md', as: 'section', ariaLabel: 'Projects' }
const size: UIContainerSize = 'full'
const gutter: UIContainerGutter = 'none'
const tag: UIContainerTag = 'main'
// @ts-expect-error Unsupported sizes are rejected by the shipped declaration.
const invalidContainerSize: Container.ComponentProps = { size: '8k' }
// @ts-expect-error Only structural tags supported by the component are accepted.
const invalidContainerTag: Container.ComponentProps = { as: 'button' }
// @ts-expect-error Gutters use the public finite size contract.
const invalidContainerGutter: Container.ComponentProps = { gutter: 24 }
void [container, size, gutter, tag, invalidContainerSize, invalidContainerTag, invalidContainerGutter]

// `bind:field` takes useForm's `form.field('x')`: a field of the control's value type, also an optional checkbox.
declare const email: FormField<string>
declare const terms: FormField<boolean | undefined>
declare const accepted: FormField<boolean>
declare const plan: FormField<'free' | 'pro'>
declare const volume: FormField<number>
const emailInput: Input.ComponentProps = { field: email, type: 'email' }
const emailField: Field.ComponentProps = { field: email, label: 'Correo' }
const ownField: Field.ComponentProps = { id: 'own', label: 'Correo' }
const termsBox: Checkbox.ComponentProps = { field: terms, label: 'Acepto' }
const acceptedBox: Checkbox.ComponentProps = { field: accepted, label: 'Acepto' }
const planGroup: RadioGroup.ComponentProps = { field: plan, legend: 'Plan', options: [] }
const volumeSlider: Slider.ComponentProps = { field: volume, label: 'Volumen' }
// @ts-expect-error A <UIField> needs the control's id: `id` or `field`.
const anonymousField: Field.ComponentProps = { label: 'Correo' }
// @ts-expect-error The field of a text input holds text.
const numberInput: Input.ComponentProps = { field: volume }
void [emailInput, emailField, ownField, termsBox, acceptedBox, planGroup, volumeSlider, anonymousField, numberInput]
