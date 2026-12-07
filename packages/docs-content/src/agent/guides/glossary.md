# Spanish → English glossary

Wording only; it describes no behavior. Preferred English, with usage notes after the dash.

## Components and reactivity

- señal → signal — `signal` for the API, "a signal" for the concept; señal de solo lectura → read-only signal (`ReadonlySignal`).
- valor derivado, calculado → computed value — never a writable signal.
- reactividad → reactivity ("reactive"); efecto → effect; observador → observer ("subscriber" only for a subscription); dependencia → dependency (reactive vs package).
- lote, agrupar escrituras → batch, batch writes.
- raíz, raíz activa → root, active root ("reactive root" when needed, not the project root).
- contexto → context (reactive vs request context); proveer, inyectar → provide, inject.
- componente → component; componente integrado, etiqueta propia → built-in component, built-in tag; etiqueta de componente → component tag; elemento personalizado → custom element (an HTML custom element only).
- plantilla → template; snippet → snippet (never "slot"); prop → prop ("property" for plain object properties); atributo → attribute; directiva → directive; interpolación → interpolation.
- enlace, vinculación de datos → binding ("link" is for navigation); enlace bidireccional → two-way binding; atributos en bloque → bulk attributes (`bind="object"`).
- ámbito, scope → scope ("scoped styles", "scope attribute").
- ciclo de vida → lifecycle; montar, desmontar → mount, unmount; liberar recursos, limpieza → dispose of resources (a root), cleanup (a callback).
- renderizar, pintar → render; renderizado en servidor → server-side rendering (SSR); hidratación, hidratar → hydration, hydrate; prerender → prerender, prerendering, prerendered; streaming → streaming (mode `"stream"`).
- motor independiente, motor aislado → standalone engine (not the framework).

## Application and server

- aplicación → application ("app" in short instructions); enrutamiento → routing ("file-based routing"); ruta → route (endpoint or page) or path (file or URL).
- layout → layout ("named layout"); outlet → outlet; capa → layer; módulo → module (a Meeko module vs a JavaScript module); plugin → plugin.
- autoimport, importación automática → auto-import, "automatically import", "auto-imported".
- alias de ruta → path alias; descubrimiento → discovery; manifiesto → manifest; entrada cliente/servidor → client/server entry point.
- middleware → middleware ("route middleware", "server route middleware", "server middleware" are distinct); guarda → guard; handler, manejador → handler.
- petición, solicitud → request; respuesta → response; valores por petición → per-request values (`locals`, `services`); cargador → loader; consulta → query; mutación → mutation; schema, esquema de validación → schema.
- canal, sala → channel, room; sesión, store de sesiones → session, session store; revocación, rotación → revocation, rotation; origen → origin (`Origin` header).
- despliegue → deployment ("deploy"); build, compilación → build (output, pipeline) or compilation (compiler work); adaptador → adapter; entorno de ejecución → runtime.
- contrato público → public contract; obsoleto, deprecado → deprecated (not "removed"); corrección, patch → fix, patch release.
- valor por defecto → default value ("by default" in prose, "Default" in tables); sobrecarga → overload; comprobación de tipos → type checking ("type-check"); inferencia de tipos → type inference; límite actual → current limitation.

## Never translated

API, macro and type names; package names and subpaths (`@meekojs/meeko/server`); symbol ids (`syntax:bind`, `cli:dev`, `config:server`, `autoimport:useApi`); directives and syntax (`if:when`, `bind:`, `on:`, `each:of`, `ref:`, `model`, `model:name`, `html`, `<snippet>`, `<render>`, `<component is>`), including schematic Spanish tokens inside examples such as `bind:nombre`; diagnostic codes (`MEEK001`, `TS2322`), error identifiers, literal output, HTTP methods and statuses, environment variables, commands and flags, URLs and paths (`.meeko`, `meeko.config.ts`, `.meeko/`); product names and acronyms (Meeko, TypeScript, Vite, Node.js, Bun, Deno, Cloudflare Workers, Durable Objects, Standard Schema, SSR, DOM, API, RPC, CSP, CSRF, ESM).

## Headings and labels

Uso → Usage; Tipo → Type (generated); Parámetros → Parameters; Props → Props; Opciones → Options; Atributos → Attributes; Valor devuelto → Return value; Resultado → Result; Ejemplos → Examples; Errores comunes → Common mistakes; Notas → Notes; Relacionado → Related (generated). Table labels: Nombre → Name, Tipo → Type, Por defecto → Default, Descripción → Description, Obligatoria → Required, Valor → Value.
