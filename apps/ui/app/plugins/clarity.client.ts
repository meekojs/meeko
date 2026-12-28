import { definePlugin } from '@meekojs/meeko/framework'
import { clarityPlugin } from 'meeko-docs/clarity'

import { isScreenPath } from '../utils/screens'

// Microsoft Clarity, project «ui.meekojs.com»: cookies only once the reader accepts the notice of the shell
// (DocsConsent); until then, and after rejecting, without them. Only in production builds.
const clarity = clarityPlugin('zuph26sslu')

// The whole screens of /demo do not count, and most are seen inside a frame of a page that already does.
export default definePlugin((app) => (isScreenPath(app.route.path.value) ? undefined : clarity.setup(app, undefined)))
