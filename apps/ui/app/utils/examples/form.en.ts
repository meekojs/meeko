/** The route of the page of `UIForm`, in English. */
export const englishFormCode = {
	route: `export default defineApiRoute({
	auth: 'public',
	body: projectSchema,
	response: projectSchema,
	status: 201,
	// Without JavaScript, the form comes back with what was written.
	form: { echo: ['areas', 'name', 'notify', 'plan'] },
	handler: ({ body }) => {
		// The error reaches its field.
		if (body.name === 'Web') {
			throw new ApiError('NAME_TAKEN', 409, { issues: [{ message: 'There is already a project with this name.', path: 'name' }] })
		}
		return body
	},
})`,
}
