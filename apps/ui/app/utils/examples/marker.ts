/** Ejemplos copiables de la página de marker. */
export const markerExamples = {
	marker: `<!-- Texto pequeño atenuado, con un icono decorativo opcional -->
<UIMarker icon="info" label="Luis Gómez se unió a la conversación" />`,
	variants: `<UIMarker variant="default" icon="info" label="Ana cambió el nombre del grupo" />
<UIMarker variant="border" icon="info" label="Ana cambió el nombre del grupo" />
<UIMarker variant="separator" label="Ayer" />`,
	status: `<!-- Un marcador vivo: role="status" y un indicador decorativo -->
<UIMarker status indicator="dots" label="Ana está escribiendo" />
<UIMarker status indicator="spinner" label="Pensando…" />

<!-- Su texto puede cambiar mientras el marcador sigue en la página -->
<UIMarker status bind:label="streaming.value ? 'Escribiendo la respuesta…' : 'Respuesta completa'" />`,
	slots: `<!-- Un icono propio y un texto con formato -->
<UIMarker variant="border">
  <snippet name="icon"><svg viewBox="0 0 16 16"><path d="M8 2v12M2 8h12" /></svg></snippet>
  Hay <strong>3 mensajes</strong> sin leer
</UIMarker>`,
	conversation: `<!-- El historial es una única región role="log"; cada mensaje, un <article> -->
<div role="log" aria-label="Conversación">
  <UIMarker variant="separator" label="Hoy" />
  <UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z" timeZone="UTC">
    <UIBubbleGroup>
      <UIBubble>Buenos días, ¿has visto el informe?</UIBubble>
      <UIBubble>Lo subí a la carpeta compartida esta mañana.</UIBubble>
    </UIBubbleGroup>
    <snippet name="actions">
      <UICopyButton iconOnly value="Buenos días, ¿has visto el informe? Lo subí a la carpeta compartida esta mañana." label="Copiar mensaje" />
    </snippet>
  </UIMessage>
  <UIMessage align="end" label="Tu mensaje" time="2026-12-04T09:43:00Z" timeZone="UTC" status="read">
    <UIBubble variant="primary" align="end">
      Sí, ahora mismo lo leo. Gracias.
      <snippet name="reactions"><UIBadge variant="outline">👍 1</UIBadge></snippet>
    </UIBubble>
  </UIMessage>
  <UIMarker icon="info" label="Luis Gómez se unió a la conversación" />
  <UIMarker status indicator="dots" label="Ana está escribiendo" />
</div>`,
}

/** The copyable examples of the marker page, in English. */
export const markerEnglishExamples = {
	marker: `<!-- Small muted text, with an optional decorative icon -->
<UIMarker icon="info" label="Luis Gómez joined the conversation" />`,
	variants: `<UIMarker variant="default" icon="info" label="Ana renamed the group" />
<UIMarker variant="border" icon="info" label="Ana renamed the group" />
<UIMarker variant="separator" label="Yesterday" />`,
	status: `<!-- A live marker: role="status" and a decorative indicator -->
<UIMarker status indicator="dots" label="Ana is typing" />
<UIMarker status indicator="spinner" label="Thinking…" />

<!-- Its text can change while the marker stays on the page -->
<UIMarker status bind:label="streaming.value ? 'Writing the reply…' : 'Reply complete'" />`,
	slots: `<!-- An icon of your own and a text with formatting -->
<UIMarker variant="border">
  <snippet name="icon"><svg viewBox="0 0 16 16"><path d="M8 2v12M2 8h12" /></svg></snippet>
  There are <strong>3 unread messages</strong>
</UIMarker>`,
	conversation: `<!-- The history is a single role="log" region; each message is an <article> -->
<div role="log" aria-label="Conversation">
  <UIMarker variant="separator" label="Today" />
  <UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z" timeZone="UTC">
    <UIBubbleGroup>
      <UIBubble>Good morning, have you seen the report?</UIBubble>
      <UIBubble>I put it in the shared folder this morning.</UIBubble>
    </UIBubbleGroup>
    <snippet name="actions">
      <UICopyButton iconOnly value="Good morning, have you seen the report? I put it in the shared folder this morning." label="Copy message" />
    </snippet>
  </UIMessage>
  <UIMessage align="end" label="Your message" time="2026-12-04T09:43:00Z" timeZone="UTC" status="read">
    <UIBubble variant="primary" align="end">
      Yes, reading it right now. Thanks.
      <snippet name="reactions"><UIBadge variant="outline">👍 1</UIBadge></snippet>
    </UIBubble>
  </UIMessage>
  <UIMarker icon="info" label="Luis Gómez joined the conversation" />
  <UIMarker status indicator="dots" label="Ana is typing" />
</div>`,
}
