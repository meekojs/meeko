import { ApiError, defineApiRoute } from '@meekojs/meeko/server'

import en from '../../app/locales/en/components/form.json' with { type: 'json' }
import es from '../../app/locales/es/components/form.json' with { type: 'json' }
import { projectInput } from '../../shared/schemas/project'

// El servidor real de los ejemplos de formularios. No guarda nada: sólo comprueba y contesta. «Web» ya
// existe y «Error» falla sin ser de ningún campo, con un 422: un 5xx llegaría al registro de errores.
export default defineApiRoute({
	auth: 'public',
	body: projectInput,
	response: projectInput,
	status: 201,
	form: { echo: ['areas', 'name', 'notify', 'plan'] },
	rateLimit: { limit: 20, window: '1m' },
	handler: ({ body, context }) => {
		if (body.name === 'Error') throw new ApiError('NOT_SAVED', 422)
		if (body.name === 'Web') {
			const page = context.request.headers.get('referer') ?? ''
			const { demo } = (/^https?:\/\/[^/]+\/en\//.test(page) ? en : es).form
			throw new ApiError('NAME_TAKEN', 409, { issues: [{ message: demo.nameTaken, path: 'name' }] })
		}
		return body
	},
})
