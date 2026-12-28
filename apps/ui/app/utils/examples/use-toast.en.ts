export const useToastEnglishExamples = {
	usage: `const { add, remove } = useToast()

add({ status: 'success', title: 'Saved' })

// With an action. It lasts 10 seconds, or what you say with duration.
add({
	action: { label: 'Undo', run: restore },
	title: 'Project archived',
})

// One that you remove when it ends.
const id = add({ duration: Infinity, title: 'Uploading…' })
await upload()
remove(id)`,
}
