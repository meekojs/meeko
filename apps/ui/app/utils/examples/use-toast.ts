export const useToastExamples = {
	usage: `const { add, remove } = useToast()

add({ status: 'success', title: 'Guardado' })

// Con una acción. Dura 10 segundos, y con duration, lo que digas.
add({
	action: { label: 'Deshacer', run: restore },
	title: 'Proyecto archivado',
})

// Uno que quitas tú cuando termina.
const id = add({ duration: Infinity, title: 'Subiendo…' })
await upload()
remove(id)`,
}
