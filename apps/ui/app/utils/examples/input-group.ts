/** Ejemplos copiables de la página de input-group, en español. */
export const inputGroupExamples = {
	text: `<UIField id="site" label="Sitio web">
  <snippet name="default" params="id">
    <UIInputGroup>
      <snippet name="start"><span id="site-prefix">https://</span></snippet>
      <UIInput name="site" describedBy="site-prefix" model="site" bind:id="id" />
      <snippet name="end"><span>.com</span></snippet>
    </UIInputGroup>
  </snippet>
</UIField>

<UIField id="price" label="Precio">
  <snippet name="default" params="id">
    <UIInputGroup class="max-w-xs">
      <snippet name="start"><span aria-hidden="true">€</span></snippet>
      <UIInput type="number" name="price" describedBy="price-unit" model="price" bind:id="id" />
      <snippet name="end"><span id="price-unit">EUR</span></snippet>
    </UIInputGroup>
  </snippet>
</UIField>`,
	actions: `<UIField id="search" label="Buscar">
  <snippet name="default" params="id">
    <UIInputGroup>
      <snippet name="start"><UIIcon name="lucide:search" /></snippet>
      <UIInput type="search" name="q" model="query" bind:id="id" placeholder="Buscar en la guía…" />
      <snippet name="end"><UIButton size="xs" bind:disabled="query.value === ''">Buscar</UIButton></snippet>
    </UIInputGroup>
  </snippet>
</UIField>

<UIField id="link" label="Enlace para compartir">
  <snippet name="default" params="id">
    <UIInputGroup>
      <UIInput readonly model="link" bind:id="id" />
      <snippet name="end"><UICopyButton iconOnly size="xs" bind:value="link.value" label="Copiar el enlace" /></snippet>
    </UIInputGroup>
  </snippet>
</UIField>

<UIField id="password" label="Contraseña">
  <snippet name="default" params="id">
    <UIInputGroup>
      <snippet name="start"><UIIcon name="lucide:lock" /></snippet>
      <UIInput reveal type="password" name="password" autocomplete="new-password" model="password" bind:id="id" />
    </UIInputGroup>
  </snippet>
</UIField>`,
	rows: `<UIField id="message" label="Mensaje" bind:counter="message.value.length + '/280'">
  <snippet name="default" params="id, describedBy">
    <UIInputGroup>
      <snippet name="top"><span>Para: todo el equipo</span></snippet>
      <UITextarea model="message" bind:id="id" bind:describedBy="describedBy" bind:maxlength="280" />
      <snippet name="bottom">
        <UIIconButton size="sm" icon="check" label="Adjuntar un archivo" />
        <UIButton size="sm" class="ms-auto" bind:disabled="message.value === ''">Enviar</UIButton>
      </snippet>
    </UIInputGroup>
  </snippet>
</UIField>`,
	states: `<!-- size es el de los complementos: pon el mismo en el control -->
<UIField id="site" label="Sitio web" error="Escribe un dominio válido.">
  <snippet name="default" params="id, describedBy">
    <UIInputGroup size="sm">
      <snippet name="start"><span>https://</span></snippet>
      <UIInput size="sm" name="site" invalid bind:id="id" bind:describedBy="describedBy" />
    </UIInputGroup>
  </snippet>
</UIField>

<!-- Un <select> nativo también es un control del grupo -->
<UIField id="country" label="País">
  <snippet name="default" params="id">
    <UIInputGroup class="max-w-xs">
      <snippet name="start"><UIIcon name="lucide:globe" /></snippet>
      <select name="country" model="country" bind:id="id">
        <option value="es">España</option>
        <option value="mx">México</option>
      </select>
    </UIInputGroup>
  </snippet>
</UIField>`,
}

/** The copyable examples of the input-group page, in English. */
export const inputGroupEnglishExamples = {
	text: `<UIField id="site" label="Website">
  <snippet name="default" params="id">
    <UIInputGroup>
      <snippet name="start"><span id="site-prefix">https://</span></snippet>
      <UIInput name="site" describedBy="site-prefix" model="site" bind:id="id" />
      <snippet name="end"><span>.com</span></snippet>
    </UIInputGroup>
  </snippet>
</UIField>

<UIField id="price" label="Price">
  <snippet name="default" params="id">
    <UIInputGroup class="max-w-xs">
      <snippet name="start"><span aria-hidden="true">€</span></snippet>
      <UIInput type="number" name="price" describedBy="price-unit" model="price" bind:id="id" />
      <snippet name="end"><span id="price-unit">EUR</span></snippet>
    </UIInputGroup>
  </snippet>
</UIField>`,
	actions: `<UIField id="search" label="Search">
  <snippet name="default" params="id">
    <UIInputGroup>
      <snippet name="start"><UIIcon name="lucide:search" /></snippet>
      <UIInput type="search" name="q" model="query" bind:id="id" placeholder="Search the guide…" />
      <snippet name="end"><UIButton size="xs" bind:disabled="query.value === ''">Search</UIButton></snippet>
    </UIInputGroup>
  </snippet>
</UIField>

<UIField id="link" label="Link to share">
  <snippet name="default" params="id">
    <UIInputGroup>
      <UIInput readonly model="link" bind:id="id" />
      <snippet name="end"><UICopyButton iconOnly size="xs" bind:value="link.value" label="Copy the link" /></snippet>
    </UIInputGroup>
  </snippet>
</UIField>

<UIField id="password" label="Password">
  <snippet name="default" params="id">
    <UIInputGroup>
      <snippet name="start"><UIIcon name="lucide:lock" /></snippet>
      <UIInput reveal type="password" name="password" autocomplete="new-password" model="password" bind:id="id" />
    </UIInputGroup>
  </snippet>
</UIField>`,
	rows: `<UIField id="message" label="Message" bind:counter="message.value.length + '/280'">
  <snippet name="default" params="id, describedBy">
    <UIInputGroup>
      <snippet name="top"><span>To: the whole team</span></snippet>
      <UITextarea model="message" bind:id="id" bind:describedBy="describedBy" bind:maxlength="280" />
      <snippet name="bottom">
        <UIIconButton size="sm" icon="check" label="Attach a file" />
        <UIButton size="sm" class="ms-auto" bind:disabled="message.value === ''">Send</UIButton>
      </snippet>
    </UIInputGroup>
  </snippet>
</UIField>`,
	states: `<!-- size is the one of the complements: put the same on the control -->
<UIField id="site" label="Website" error="Enter a valid domain.">
  <snippet name="default" params="id, describedBy">
    <UIInputGroup size="sm">
      <snippet name="start"><span>https://</span></snippet>
      <UIInput size="sm" name="site" invalid bind:id="id" bind:describedBy="describedBy" />
    </UIInputGroup>
  </snippet>
</UIField>

<!-- A native <select> is also a control of the group -->
<UIField id="country" label="Country">
  <snippet name="default" params="id">
    <UIInputGroup class="max-w-xs">
      <snippet name="start"><UIIcon name="lucide:globe" /></snippet>
      <select name="country" model="country" bind:id="id">
        <option value="es">Spain</option>
        <option value="mx">Mexico</option>
      </select>
    </UIInputGroup>
  </snippet>
</UIField>`,
}
