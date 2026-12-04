/** Ejemplos copiables de la página de message. */
export const messageExamples = {
	message: `<!-- Avatar, cabecera con el nombre y la hora, contenido y pie -->
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z">
  <UIBubble>Buenos días, ¿has visto el informe?</UIBubble>
</UIMessage>`,
	own: `<!-- El propio mensaje va al final, con su estado de entrega -->
<UIMessage align="end" label="Tu mensaje" time="2026-12-04T09:43:00Z" status="read">
  <UIBubble variant="primary" align="end">Sí, ahora mismo lo leo.</UIBubble>
</UIMessage>`,
	actions: `<!-- Las acciones aparecen al señalar o enfocar el mensaje -->
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z">
  <UIBubble>Buenos días, ¿has visto el informe?</UIBubble>
  <snippet name="actions">
    <UICopyButton iconOnly value="Buenos días, ¿has visto el informe?" label="Copiar mensaje" />
    <UIIconButton icon="info" label="Detalles" />
  </snippet>
</UIMessage>`,
	time: `<!-- La hora es un <time datetime> escrito con Intl en el idioma del documento -->
<UIMessage author="Ana" time="2026-12-04T09:41:00Z" timeFormat="datetime" timeZone="Europe/Madrid" />
<UIMessage author="Ana" time="2026-12-04T09:41:00Z" timeFormat="relative" />`,
	continued: `<!-- Los siguientes mensajes del mismo autor no repiten el avatar -->
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z">
  <UIBubble>Buenos días.</UIBubble>
</UIMessage>
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:30Z" continued>
  <UIBubble>¿Has visto el informe?</UIBubble>
</UIMessage>`,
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

/** The copyable examples of the message page, in English. */
export const messageEnglishExamples = {
	message: `<!-- Avatar, header with the name and the time, content and footer -->
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z">
  <UIBubble>Good morning, have you seen the report?</UIBubble>
</UIMessage>`,
	own: `<!-- Your own message goes to the end, with its delivery state -->
<UIMessage align="end" label="Your message" time="2026-12-04T09:43:00Z" status="read">
  <UIBubble variant="primary" align="end">Yes, reading it right now.</UIBubble>
</UIMessage>`,
	actions: `<!-- The actions appear when the message is pointed at or focused -->
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z">
  <UIBubble>Good morning, have you seen the report?</UIBubble>
  <snippet name="actions">
    <UICopyButton iconOnly value="Good morning, have you seen the report?" label="Copy message" />
    <UIIconButton icon="info" label="Details" />
  </snippet>
</UIMessage>`,
	time: `<!-- The time is a <time datetime> written with Intl in the language of the document -->
<UIMessage author="Ana" time="2026-12-04T09:41:00Z" timeFormat="datetime" timeZone="Europe/Madrid" />
<UIMessage author="Ana" time="2026-12-04T09:41:00Z" timeFormat="relative" />`,
	continued: `<!-- The next messages of the same author do not repeat the avatar -->
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:00Z">
  <UIBubble>Good morning.</UIBubble>
</UIMessage>
<UIMessage author="Ana Pérez" time="2026-12-04T09:41:30Z" continued>
  <UIBubble>Have you seen the report?</UIBubble>
</UIMessage>`,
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
