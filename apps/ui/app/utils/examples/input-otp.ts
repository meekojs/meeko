/** Ejemplos copiables de la página de input-otp. */
export const inputOtpExamples = {
	otp: `<script lang="ts">
  const code = signal('')
  function verify(value: string) {
    // Se emite cuando el código está completo, escrito o pegado
  }
</script>

<template>
  <UIInputOTP model:value="code" name="code" aria-label="Código de verificación" on:complete="verify" />
</template>`,
	groups: `<!-- Dos grupos de tres: 123–456 -->
<UIInputOTP model:value="code" bind:groups="[3, 3]" />

<!-- Letras y cifras, ocho casillas en dos grupos, más pequeño -->
<UIInputOTP model:value="licence" type="alphanumeric" bind:length="8" bind:groups="[4, 4]" size="sm" />

<!-- Una expresión de un carácter para un código propio -->
<UIInputOTP model:value="hex" pattern="[0-9A-F]" bind:length="4" />`,
	field: `<UIField id="code" label="Código de verificación" description="Te lo hemos enviado por SMS." bind:error="error.value">
  <snippet name="default" params="id, describedBy">
    <UIInputOTP
      model:value="code"
      bind:groups="[3, 3]"
      bind:id="id"
      bind:describedBy="describedBy"
      bind:invalid="Boolean(error.value)"
      on:complete="verify"
    />
  </snippet>
</UIField>`,
	useForm: `<script lang="ts">
  import { useForm } from '@meekojs/meeko/framework'

  const form = useForm({
    action: '/api/verify',
    initial: { code: '' },
    submit: () => undefined,
  })
</script>

<template>
  <form method="post" action="/api/verify" on:submit="form.submit">
    <UIField bind:field="form.field('code')" label="Código">
      <snippet name="default" params="id, describedBy">
        <UIInputOTP bind:field="form.field('code')" bind:groups="[3, 3]" />
      </snippet>
    </UIField>
    <UIButton type="submit">Verificar</UIButton>
  </form>
</template>`,
}

/** The same examples, in English. */
export const inputOtpEnglishExamples = {
	otp: `<script lang="ts">
  const code = signal('')
  function verify(value: string) {
    // Emitted when the code is full, typed or pasted
  }
</script>

<template>
  <UIInputOTP model:value="code" name="code" aria-label="Verification code" on:complete="verify" />
</template>`,
	groups: `<!-- Two groups of three: 123–456 -->
<UIInputOTP model:value="code" bind:groups="[3, 3]" />

<!-- Letters and digits, eight boxes in two groups, smaller -->
<UIInputOTP model:value="licence" type="alphanumeric" bind:length="8" bind:groups="[4, 4]" size="sm" />

<!-- A one-character expression for a code of your own -->
<UIInputOTP model:value="hex" pattern="[0-9A-F]" bind:length="4" />`,
	field: `<UIField id="code" label="Verification code" description="We sent it to you by SMS." bind:error="error.value">
  <snippet name="default" params="id, describedBy">
    <UIInputOTP
      model:value="code"
      bind:groups="[3, 3]"
      bind:id="id"
      bind:describedBy="describedBy"
      bind:invalid="Boolean(error.value)"
      on:complete="verify"
    />
  </snippet>
</UIField>`,
	useForm: `<script lang="ts">
  import { useForm } from '@meekojs/meeko/framework'

  const form = useForm({
    action: '/api/verify',
    initial: { code: '' },
    submit: () => undefined,
  })
</script>

<template>
  <form method="post" action="/api/verify" on:submit="form.submit">
    <UIField bind:field="form.field('code')" label="Code">
      <snippet name="default" params="id, describedBy">
        <UIInputOTP bind:field="form.field('code')" bind:groups="[3, 3]" />
      </snippet>
    </UIField>
    <UIButton type="submit">Verify</UIButton>
  </form>
</template>`,
}
