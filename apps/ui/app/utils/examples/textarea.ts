/** Ejemplos copiables de /components/textarea. */
export const textareaExamples = {
	textarea: `<UIField id="comment" label="Comentario" bind:counter="comment.value.length + '/200'">
  <snippet name="default" params="id, describedBy">
    <UITextarea model="comment" bind:id="id" bind:describedBy="describedBy"
      name="comment" bind:rows="4" bind:maxlength="200" />
  </snippet>
</UIField>`,
	plain: `<label for="notes">Notas</label>
<UITextarea id="notes" name="notes" model="notes" bind:rows="3" />`,
}

export const textareaEnglishExamples = {
	textarea: `<UIField id="comment" label="Comment" bind:counter="comment.value.length + '/200'">
  <snippet name="default" params="id, describedBy">
    <UITextarea model="comment" bind:id="id" bind:describedBy="describedBy"
      name="comment" bind:rows="4" bind:maxlength="200" />
  </snippet>
</UIField>`,
	plain: `<label for="notes">Notes</label>
<UITextarea id="notes" name="notes" model="notes" bind:rows="3" />`,
}
