import article from 'meeko-docs/article.css?raw'

// What the iframe of the preview loads: the sheets that dress a snapshot, the same the site serves, as text. Its
// own document cannot reach the dashboard's styles, and a copy would drift. From @meekojs/ui, only what a long
// text needs; it exports none of these sheets, so they are read by their path inside the package.
import base from '../../node_modules/@meekojs/ui/src/app/styles/base.css?raw'
import prose from '../../node_modules/@meekojs/ui/src/app/styles/components/prose.css?raw'
import fonts from '../../node_modules/@meekojs/ui/src/app/styles/fonts.css?raw'
import layers from '../../node_modules/@meekojs/ui/src/app/styles/layers.css?raw'
import reset from '../../node_modules/@meekojs/ui/src/app/styles/reset.css?raw'
import themes from '../../node_modules/@meekojs/ui/src/app/styles/themes.css?raw'
import color from '../../node_modules/@meekojs/ui/src/app/styles/tokens/color.css?raw'
import shape from '../../node_modules/@meekojs/ui/src/app/styles/tokens/shape.css?raw'
import typography from '../../node_modules/@meekojs/ui/src/app/styles/tokens/typography.css?raw'

/**
 * The reading styles of the site, for the document of the preview. The first sheet orders the layers. The preview
 * is a new document each time, without the preload of the page: a font that is not there yet swaps in, or it would
 * keep the fallback of the system.
 */
export const previewStyles = [layers, fonts.replaceAll('font-display: optional', 'font-display: swap'), reset, color, shape, typography, themes, base, prose, article].join('\n')
