/** Ejemplos copiables de la página de field-group, en español. */
export const fieldGroupExamples = {
	usage: `<UIFieldGroup legend="Datos de contacto"
  description="Los campos marcados con asterisco son obligatorios." columns="2">
  <UIField id="name" label="Nombre" required>
    <snippet name="default" params="id, describedBy">
      <UIInput name="name" autocomplete="name" required
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIField id="email" label="Correo" required>
    <snippet name="default" params="id, describedBy">
      <UIInput type="email" name="email" autocomplete="email" required
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <!-- Un campo que ocupa las dos columnas -->
  <UIField id="message" label="Mensaje" class="sm:col-span-2">
    <snippet name="default" params="id, describedBy">
      <UITextarea name="message" bind:rows="3" bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <snippet name="footer">
    <p class="me-auto text-sm text-ui-muted">Responderemos en un día laborable.</p>
    <UIButton type="submit" color="primary">Enviar</UIButton>
  </snippet>
</UIFieldGroup>`,
	legend: `<!-- Oculta a la vista, pero anunciada por los lectores de pantalla -->
<UIFieldGroup hideLegend>
  <snippet name="legend">Datos de acceso</snippet>
  <UIField id="user" label="Nombre">…</UIField>
</UIFieldGroup>

<!-- Una leyenda con contenido propio y menos separación -->
<UIFieldGroup gap="sm">
  <snippet name="legend">Datos del equipo <UIBadge variant="soft" color="primary">Nuevo</UIBadge></snippet>
  <UIField id="team" label="Nombre">…</UIField>
</UIFieldGroup>`,
	horizontal: `<UICard>
  <UIFieldGroup divided layout="horizontal">
    <UIField id="name" label="Nombre público" hint="Se ve en tu perfil y en tus comentarios.">
      <snippet name="default" params="id, describedBy">
        <UIInput name="name" bind:id="id" bind:describedBy="describedBy" />
      </snippet>
    </UIField>
    <UIField id="email" label="Correo de contacto">
      <snippet name="default" params="id, describedBy">
        <UIInput type="email" name="email" bind:id="id" bind:describedBy="describedBy" />
      </snippet>
    </UIField>
  </UIFieldGroup>
</UICard>`,
	rows: `<UICard>
  <UIFieldGroup divided>
    <UISwitch model="notifications" label="Notificaciones"
      description="Un aviso en cada comentario nuevo." />
    <UISwitch model="digest" label="Resumen semanal"
      description="Un correo con la actividad de la semana." />
  </UIFieldGroup>
</UICard>`,
	disabled: `<UIFieldGroup legend="Datos de envío" bind:disabled="locked.value">
  <UIField id="first" label="Primer campo">…</UIField>
  <UIField id="second" label="Segundo campo">…</UIField>
</UIFieldGroup>`,
	useForm: `<form method="post" on:submit="form.submit">
  <UIFieldGroup legend="Cuenta" bind:disabled="form.pending.value">
    <UIField bind:field="form.field('email')" label="Correo">
      <snippet name="default" params="id, describedBy">
        <UIInput type="email" bind:field="form.field('email')" />
      </snippet>
    </UIField>
    <snippet name="footer">
      <UIButton type="submit" color="primary" bind:loading="form.pending.value">Guardar</UIButton>
    </snippet>
  </UIFieldGroup>
</form>`,
}

/** The copyable examples of the field-group page, in English. */
export const fieldGroupEnglishExamples = {
	usage: `<UIFieldGroup legend="Contact details"
  description="The fields marked with an asterisk are required." columns="2">
  <UIField id="name" label="Name" required>
    <snippet name="default" params="id, describedBy">
      <UIInput name="name" autocomplete="name" required
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <UIField id="email" label="Email" required>
    <snippet name="default" params="id, describedBy">
      <UIInput type="email" name="email" autocomplete="email" required
        bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <!-- A field that takes both columns -->
  <UIField id="message" label="Message" class="sm:col-span-2">
    <snippet name="default" params="id, describedBy">
      <UITextarea name="message" bind:rows="3" bind:id="id" bind:describedBy="describedBy" />
    </snippet>
  </UIField>
  <snippet name="footer">
    <p class="me-auto text-sm text-ui-muted">We will answer within one business day.</p>
    <UIButton type="submit" color="primary">Send</UIButton>
  </snippet>
</UIFieldGroup>`,
	legend: `<!-- Hidden from sight, but announced by screen readers -->
<UIFieldGroup hideLegend>
  <snippet name="legend">Sign-in details</snippet>
  <UIField id="user" label="Name">…</UIField>
</UIFieldGroup>

<!-- A legend with content of its own and less spacing -->
<UIFieldGroup gap="sm">
  <snippet name="legend">Team details <UIBadge variant="soft" color="primary">New</UIBadge></snippet>
  <UIField id="team" label="Name">…</UIField>
</UIFieldGroup>`,
	horizontal: `<UICard>
  <UIFieldGroup divided layout="horizontal">
    <UIField id="name" label="Public name" hint="It shows on your profile and your comments.">
      <snippet name="default" params="id, describedBy">
        <UIInput name="name" bind:id="id" bind:describedBy="describedBy" />
      </snippet>
    </UIField>
    <UIField id="email" label="Contact email">
      <snippet name="default" params="id, describedBy">
        <UIInput type="email" name="email" bind:id="id" bind:describedBy="describedBy" />
      </snippet>
    </UIField>
  </UIFieldGroup>
</UICard>`,
	rows: `<UICard>
  <UIFieldGroup divided>
    <UISwitch model="notifications" label="Notifications"
      description="A notice on every new comment." />
    <UISwitch model="digest" label="Weekly digest"
      description="An email with the activity of the week." />
  </UIFieldGroup>
</UICard>`,
	disabled: `<UIFieldGroup legend="Shipping details" bind:disabled="locked.value">
  <UIField id="first" label="First field">…</UIField>
  <UIField id="second" label="Second field">…</UIField>
</UIFieldGroup>`,
	useForm: `<form method="post" on:submit="form.submit">
  <UIFieldGroup legend="Account" bind:disabled="form.pending.value">
    <UIField bind:field="form.field('email')" label="Email">
      <snippet name="default" params="id, describedBy">
        <UIInput type="email" bind:field="form.field('email')" />
      </snippet>
    </UIField>
    <snippet name="footer">
      <UIButton type="submit" color="primary" bind:loading="form.pending.value">Save</UIButton>
    </snippet>
  </UIFieldGroup>
</form>`,
}
