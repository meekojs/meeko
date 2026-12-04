/** Ejemplos copiables de la página de bubble. */
export const bubbleExamples = {
	bubble: `<!-- Por defecto es un relleno neutro con borde; primary es el propio mensaje -->
<UIBubble>Hola, ¿qué tal?</UIBubble>
<UIBubble variant="primary" align="end">Muy bien, gracias.</UIBubble>`,
	variants: `<UIBubble variant="default">default</UIBubble>
<UIBubble variant="primary">primary</UIBubble>
<UIBubble variant="soft">soft</UIBubble>
<UIBubble variant="outline">outline</UIBubble>
<UIBubble variant="ghost">ghost</UIBubble>
<UIBubble variant="danger">danger</UIBubble>`,
	group: `<!-- Varias burbujas del mismo autor, con las esquinas encadenadas -->
<UIBubbleGroup align="end" aria-label="Mensajes de Luis">
  <UIBubble variant="primary" align="end">Ya salgo.</UIBubble>
  <UIBubble variant="primary" align="end">Llego en diez minutos.</UIBubble>
  <UIBubble variant="primary" align="end">¿Pido algo para ti?</UIBubble>
</UIBubbleGroup>`,
	reactions: `<!-- Las reacciones cuelgan del borde inferior -->
<UIBubble>
  ¿Quedamos a las cinco?
  <snippet name="reactions">
    <UIBadge variant="outline">👍 2</UIBadge>
    <UIBadge variant="outline">❤️ 1</UIBadge>
  </snippet>
</UIBubble>`,
	collapsible: `<!-- Más de tres líneas: se pliega y aparece «Ver más» -->
<UIBubble collapsible bind:maxLines="3">
  <UIProse bind:html="message.html" />
</UIBubble>`,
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

/** The copyable examples of the bubble page, in English. */
export const bubbleEnglishExamples = {
	bubble: `<!-- By default it is a neutral fill with a border; primary is your own message -->
<UIBubble>Hi, how are you?</UIBubble>
<UIBubble variant="primary" align="end">Very well, thanks.</UIBubble>`,
	variants: `<UIBubble variant="default">default</UIBubble>
<UIBubble variant="primary">primary</UIBubble>
<UIBubble variant="soft">soft</UIBubble>
<UIBubble variant="outline">outline</UIBubble>
<UIBubble variant="ghost">ghost</UIBubble>
<UIBubble variant="danger">danger</UIBubble>`,
	group: `<!-- Several bubbles of the same author, with chained corners -->
<UIBubbleGroup align="end" aria-label="Luis's messages">
  <UIBubble variant="primary" align="end">I'm leaving now.</UIBubble>
  <UIBubble variant="primary" align="end">I'll be there in ten minutes.</UIBubble>
  <UIBubble variant="primary" align="end">Shall I get you something?</UIBubble>
</UIBubbleGroup>`,
	reactions: `<!-- The reactions hang from the lower border -->
<UIBubble>
  Shall we meet at five?
  <snippet name="reactions">
    <UIBadge variant="outline">👍 2</UIBadge>
    <UIBadge variant="outline">❤️ 1</UIBadge>
  </snippet>
</UIBubble>`,
	collapsible: `<!-- More than three lines: it folds and "See more" appears -->
<UIBubble collapsible bind:maxLines="3">
  <UIProse bind:html="message.html" />
</UIBubble>`,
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
