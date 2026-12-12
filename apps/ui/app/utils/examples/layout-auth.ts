export const layoutAuthExamples = {
	usage: `<!-- app/pages/login.meeko -->
<script lang="ts">
  const form = useForm({
    schema: loginInput, // from shared/schemas
    initial: { email: '', password: '' },
    submit: (values) => api.auth.login.post({ body: values }),
    onSuccess: () => navigate('/dashboard'),
    focusInvalid: true,
  })
</script>

<template>
  <UILayoutAuth variant="card">
    <snippet name="brand"><UILink href="/">Meeko</UILink></snippet>
    <UIPage class="flex flex-col gap-6">
      <UISectionHeader align="center" size="sm" headingLevel="1" title="Iniciar sesión" description="Entra con tu cuenta." />
      <form on:submit="form.submit" novalidate class="flex flex-col gap-4">
        <p if:when="form.error.value" role="alert">{form.error.value}</p>
        <UIFieldGroup>
          <UIField bind:field="form.field('email')" label="Correo" required>
            <snippet name="default" params="id, describedBy">
              <UIInput type="email" autocomplete="username" bind:field="form.field('email')" bind:id="id" bind:describedBy="describedBy" />
            </snippet>
          </UIField>
          <UIField bind:field="form.field('password')" label="Contraseña" required>
            <snippet name="default" params="id, describedBy">
              <UIInput type="password" autocomplete="current-password" reveal bind:field="form.field('password')" bind:id="id" bind:describedBy="describedBy" />
            </snippet>
          </UIField>
        </UIFieldGroup>
        <UIButton type="submit" color="primary" width="full" bind:loading="form.pending.value">Entrar</UIButton>
      </form>
    </UIPage>
    <snippet name="footer">
      ¿No tienes cuenta? <UITextLink href="/registro">Regístrate</UITextLink>
    </snippet>
  </UILayoutAuth>
</template>`,
	centered: `<UILayoutAuth>
  <snippet name="header">
    <UILink href="/">← Volver al sitio</UILink>
    <UILocaleSwitcher bind:items="locales" label="Idioma" />
  </snippet>
  <snippet name="brand">…</snippet>
  <UIPage>
    …
    <form>…</form>
  </UIPage>
  <snippet name="footer">…</snippet>
</UILayoutAuth>`,
	card: `<UILayoutAuth variant="card">
  …
  <snippet name="footer">¿Olvidaste la contraseña? <UITextLink href="/recuperar">Recupérala</UITextLink></snippet>
</UILayoutAuth>`,
	split: `<UILayoutAuth layout="split">
  …
  <snippet name="aside">
    <UISection as="div" variant="accent" class="flex items-center">
      <blockquote>…</blockquote>
    </UISection>
  </snippet>
</UILayoutAuth>

<!-- El panel a la izquierda; el orden del documento no cambia. -->
<UILayoutAuth layout="split" asideSide="start">…</UILayoutAuth>`,
	width: `<!-- Sin width: 26rem (--ui-layout-auth-width). -->
<UILayoutAuth>…</UILayoutAuth>

<!-- Un formulario de registro más ancho, alineado a la izquierda. -->
<UILayoutAuth width="sm" align="start">…</UILayoutAuth>

/* Para toda la aplicación */
:root { --ui-layout-auth-width: 30rem; }`,
	theme: `<UILayoutAuth bind:ui="{ panel: 'shadow-lg', footer: 'text-xs' }">…</UILayoutAuth>

// Para todas las instancias
ui.defaults.layoutAuth = { ui: { column: 'bg-ui-surface' } }`,
}

export const layoutAuthEnglishExamples = {
	usage: `<!-- app/pages/login.meeko -->
<script lang="ts">
  const form = useForm({
    schema: loginInput, // from shared/schemas
    initial: { email: '', password: '' },
    submit: (values) => api.auth.login.post({ body: values }),
    onSuccess: () => navigate('/dashboard'),
    focusInvalid: true,
  })
</script>

<template>
  <UILayoutAuth variant="card">
    <snippet name="brand"><UILink href="/">Meeko</UILink></snippet>
    <UIPage class="flex flex-col gap-6">
      <UISectionHeader align="center" size="sm" headingLevel="1" title="Sign in" description="Use your account." />
      <form on:submit="form.submit" novalidate class="flex flex-col gap-4">
        <p if:when="form.error.value" role="alert">{form.error.value}</p>
        <UIFieldGroup>
          <UIField bind:field="form.field('email')" label="Email" required>
            <snippet name="default" params="id, describedBy">
              <UIInput type="email" autocomplete="username" bind:field="form.field('email')" bind:id="id" bind:describedBy="describedBy" />
            </snippet>
          </UIField>
          <UIField bind:field="form.field('password')" label="Password" required>
            <snippet name="default" params="id, describedBy">
              <UIInput type="password" autocomplete="current-password" reveal bind:field="form.field('password')" bind:id="id" bind:describedBy="describedBy" />
            </snippet>
          </UIField>
        </UIFieldGroup>
        <UIButton type="submit" color="primary" width="full" bind:loading="form.pending.value">Sign in</UIButton>
      </form>
    </UIPage>
    <snippet name="footer">
      No account? <UITextLink href="/register">Sign up</UITextLink>
    </snippet>
  </UILayoutAuth>
</template>`,
	centered: `<UILayoutAuth>
  <snippet name="header">
    <UILink href="/">← Back to the site</UILink>
    <UILocaleSwitcher bind:items="locales" label="Language" />
  </snippet>
  <snippet name="brand">…</snippet>
  <UIPage>
    …
    <form>…</form>
  </UIPage>
  <snippet name="footer">…</snippet>
</UILayoutAuth>`,
	card: `<UILayoutAuth variant="card">
  …
  <snippet name="footer">Forgot your password? <UITextLink href="/recover">Recover it</UITextLink></snippet>
</UILayoutAuth>`,
	split: `<UILayoutAuth layout="split">
  …
  <snippet name="aside">
    <UISection as="div" variant="accent" class="flex items-center">
      <blockquote>…</blockquote>
    </UISection>
  </snippet>
</UILayoutAuth>

<!-- The panel on the left; the order of the document does not change. -->
<UILayoutAuth layout="split" asideSide="start">…</UILayoutAuth>`,
	width: `<!-- Without width: 26rem (--ui-layout-auth-width). -->
<UILayoutAuth>…</UILayoutAuth>

<!-- A wider sign-up form, aligned to the start. -->
<UILayoutAuth width="sm" align="start">…</UILayoutAuth>

/* For the whole application */
:root { --ui-layout-auth-width: 30rem; }`,
	theme: `<UILayoutAuth bind:ui="{ panel: 'shadow-lg', footer: 'text-xs' }">…</UILayoutAuth>

// For every instance
ui.defaults.layoutAuth = { ui: { column: 'bg-ui-surface' } }`,
}
