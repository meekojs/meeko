import type { SfcSection } from '../parser/sfc'

import { sectionAttribute } from '../generic'
import { compileError } from '../parser/sfc'

/** Code of a `keep-mounted` with a value or where it has no effect. */
export const keepMountedCode = 'MEEK163'

/** Attribute of `<script lang="ts">`: new props update in place a component whose script awaits data. */
export const keepMountedAttribute = 'keep-mounted'

/**
 * Si el `<script lang="ts">` de un componente lleva `keep-mounted`: con él, unas props nuevas
 * actualizan en su sitio un componente cuyo `await` de datos las usa, en lugar de montarlo de nuevo.
 * MEEK163 si lleva un valor, si está en `<script server>` o si el componente es una página, cuyas
 * props no cambia ningún padre.
 */
export function keepsMounted(source: string, filename: string, script: SfcSection, server: SfcSection | undefined): boolean {
	const misplaced = server && sectionAttribute(source, server, keepMountedAttribute)
	if (misplaced) throw compileError(source, filename, keepMountedCode, 'keep-mounted va en el <script lang="ts"> del componente, no en <script server>', misplaced.start)
	const attribute = sectionAttribute(source, script, keepMountedAttribute)
	if (!attribute) return false
	if (attribute.value !== '') throw compileError(source, filename, keepMountedCode, 'El atributo keep-mounted no lleva valor: escribe <script lang="ts" keep-mounted>, o quítalo para que el componente se monte de nuevo', attribute.start)
	if (server) throw compileError(source, filename, keepMountedCode, keepMountedPlacementMessage, attribute.start)
	return true
}

/** Message of `keep-mounted` in a file whose props come from Meeko instead of a parent's template. */
export const keepMountedPlacementMessage = 'keep-mounted no tiene efecto en las páginas, los layouts, app.meeko ni las páginas de error: sus props no vienen de la plantilla de un padre, sino de Meeko. Quítalo o ponlo en el componente de app/components que espera los datos'
