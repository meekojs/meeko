import { definePlugin } from '@meekojs/meeko/framework'

import type { UIMergeOptions } from '../types/config'

import { registerTextSizes } from '../utils/theme'

export default definePlugin<Required<UIMergeOptions>>((_app, config) => {
	registerTextSizes(config.textSizes)
})
