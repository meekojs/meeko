import * as v from 'valibot'

/** Un texto de una lista. Su tipo es `string` porque un formulario empieza sin nada elegido (`''`). */
const oneOf = (values: readonly string[]) =>
	v.pipe(
		v.string(),
		v.check((value) => values.includes(value)),
	)

/** Lo que se envía a `/api/projects`, el servidor real de los ejemplos de formularios. */
export const projectInput = v.object({
	areas: v.pipe(v.array(oneOf(['design', 'code', 'sales', 'support'])), v.maxLength(4)),
	name: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(100)),
	notify: v.boolean(),
	plan: oneOf(['free', 'team', 'company']),
})
