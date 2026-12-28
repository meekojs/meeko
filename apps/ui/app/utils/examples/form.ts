/** The route of the page of `UIForm`. */
export const formCode = {
	route: `export default defineApiRoute({
	auth: 'public',
	body: projectSchema,
	response: projectSchema,
	status: 201,
	// Sin JavaScript, el formulario vuelve con lo que se escribió.
	form: { echo: ['areas', 'name', 'notify', 'plan'] },
	handler: ({ body }) => {
		// El error llega a su campo.
		if (body.name === 'Web') {
			throw new ApiError('NAME_TAKEN', 409, { issues: [{ message: 'Ya hay un proyecto con este nombre.', path: 'name' }] })
		}
		return body
	},
})`,
}
