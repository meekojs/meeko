import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { UIChoiceOwnProps } from '../Checkbox/types'
import type { switchTheme } from './theme'

/**
 * Interruptor con el mismo contrato booleano que Checkbox. `ui` añade clases a sus slots: `base`, `input`,
 * `content` y `description`.
 * @example `<UISwitch label="Notificaciones" />`
 * @example `<UISwitch label="Notificaciones" hideLabel model="on" />`
 */
export type UISwitchProps = Omit<ElementAttributes<'input'>, 'type' | 'checked' | 'class' | 'size'> & UIThemeProps<typeof switchTheme, UIChoiceOwnProps>
