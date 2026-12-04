/** Ejemplos copiables de la página de questionnaire. */
export const questionnaireExamples = {
	questionnaire: `<script lang="ts">
  import { signal } from '@meekojs/meeko'
  import type { UIQuestionnaireAnswers, UIQuestionnaireItem } from '@meekojs/ui/runtime'

  const questions: UIQuestionnaireItem[] = [
    { name: 'role', title: '¿Cuál es tu rol?', type: 'single', options: ['Diseño', 'Ingeniería', 'Producto'], required: true },
    { name: 'tools', title: '¿Qué herramientas usas?', type: 'multiple', options: ['Figma', 'Git', 'Linear'], skippable: true },
    { name: 'email', title: '¿A qué correo te respondemos?', type: 'text', inputType: 'email', required: true },
  ]
  const answers = signal<UIQuestionnaireAnswers>({})

  async function send(value: UIQuestionnaireAnswers) {
    await api.survey.post({ body: value })
  }
</script>

<template>
  <UIQuestionnaire label="Alta" bind:items="questions" model:answers="answers" on:submit="send" />
</template>`,
	items: `const questions: UIQuestionnaireItem[] = [
  // Una opción: UIRadioGroup. Las opciones son textos u objetos
  { name: 'plan', title: 'Plan', type: 'single', required: true, options: [
    { value: 'free', label: 'Gratis' },
    { value: 'pro', label: 'Pro', disabled: false },
  ] },
  // Varias: un fieldset de UICheckbox; la respuesta es una lista, en el orden de las opciones
  { name: 'topics', title: 'Temas', description: 'Marca los que quieras.', type: 'multiple', skippable: true,
    options: [{ value: 'news', label: 'Novedades', description: 'Una vez al mes' }, 'Ofertas'] },
  // Texto libre: UIInput (con inputType) o UITextarea (con multiline)
  { name: 'phone', title: 'Teléfono', type: 'text', inputType: 'tel', autocomplete: 'tel', skippable: true },
  { name: 'comment', title: 'Comentario', type: 'text', multiline: true, placeholder: 'Escribe aquí', skippable: true },
]`,
	summary: `<script lang="ts">
  const answers = signal<UIQuestionnaireAnswers>({})
  const step = signal(0)
</script>

<!-- El último paso es un resumen con un botón «Editar» por pregunta; el paso items.length es el resumen -->
<UIQuestionnaire summary bind:items="questions" model:answers="answers" model:step="step" on:submit="send" />`,
	native: `<!-- Sin JavaScript es un formulario normal: todas las preguntas, y el navegador valida y envía -->
<UIQuestionnaire action="/api/survey" method="post" bind:items="questions" label="Encuesta" />

<!-- Con action y el script: valida, emite submit y deja que el navegador envíe el formulario -->`,
}

/** The same examples, in English. */
export const questionnaireEnglishExamples = {
	questionnaire: `<script lang="ts">
  import { signal } from '@meekojs/meeko'
  import type { UIQuestionnaireAnswers, UIQuestionnaireItem } from '@meekojs/ui/runtime'

  const questions: UIQuestionnaireItem[] = [
    { name: 'role', title: 'What is your role?', type: 'single', options: ['Design', 'Engineering', 'Product'], required: true },
    { name: 'tools', title: 'Which tools do you use?', type: 'multiple', options: ['Figma', 'Git', 'Linear'], skippable: true },
    { name: 'email', title: 'Which email do we reply to?', type: 'text', inputType: 'email', required: true },
  ]
  const answers = signal<UIQuestionnaireAnswers>({})

  async function send(value: UIQuestionnaireAnswers) {
    await api.survey.post({ body: value })
  }
</script>

<template>
  <UIQuestionnaire label="Sign-up" bind:items="questions" model:answers="answers" on:submit="send" />
</template>`,
	items: `const questions: UIQuestionnaireItem[] = [
  // One option: UIRadioGroup. Options are texts or objects
  { name: 'plan', title: 'Plan', type: 'single', required: true, options: [
    { value: 'free', label: 'Free' },
    { value: 'pro', label: 'Pro', disabled: false },
  ] },
  // Several: a fieldset of UICheckbox; the answer is a list, in the order of the options
  { name: 'topics', title: 'Topics', description: 'Check the ones you want.', type: 'multiple', skippable: true,
    options: [{ value: 'news', label: 'News', description: 'Once a month' }, 'Offers'] },
  // Free text: UIInput (with inputType) or UITextarea (with multiline)
  { name: 'phone', title: 'Phone', type: 'text', inputType: 'tel', autocomplete: 'tel', skippable: true },
  { name: 'comment', title: 'Comment', type: 'text', multiline: true, placeholder: 'Write here', skippable: true },
]`,
	summary: `<script lang="ts">
  const answers = signal<UIQuestionnaireAnswers>({})
  const step = signal(0)
</script>

<!-- The last step is a summary with an «Edit» button per question; step items.length is the summary -->
<UIQuestionnaire summary bind:items="questions" model:answers="answers" model:step="step" on:submit="send" />`,
	native: `<!-- Without JavaScript it is a plain form: every question, and the browser validates and sends -->
<UIQuestionnaire action="/api/survey" method="post" bind:items="questions" label="Survey" />

<!-- With action and the script: it validates, emits submit and lets the browser send the form -->`,
}
