# Diseño de la documentación de Meeko UI

## Dirección

Modo de lectura: documentación técnica con ejemplos interactivos. **Esta web no escribe diseño:** la autoridad visual es [el `DESIGN.md` de `@meekojs/ui`](https://github.com/meekojs/ui/blob/main/DESIGN.md): neutros, bordes finos, la fuente Geist y los temas claro y oscuro, sin color de marca. `/colors` deja probar una en toda la web.

## Estructura

Cabecera del ecosistema y portada a ancho completo con los patrones de `@meekojs/ui`. Las guías tienen navegación lateral por tareas y una columna de lectura. En móvil, el menú de las guías se abre desde la cabecera; la documentación y los enlaces de recuperación funcionan sin JavaScript. La búsqueda (Ctrl K) mira nombres y descripciones de la navegación.

La portada muestra piezas que funcionan. La página de un componente enseña todos sus casos, cada uno con su código a un clic, y termina con la API y las páginas relacionadas. Las tablas y el código pueden desplazarse horizontalmente dentro de su contenedor; la página no debe desbordarse.

## Componentes y estados

Usa `@meekojs/ui` en las acciones, formularios, metadatos y ejemplos. Las superficies editoriales no necesitan convertirse en cards. Mantén un único encabezado principal, nombres accesibles, foco visible y texto para errores y estados. Los modales y View Transitions conservan el soporte de movimiento reducido del runtime.

Una pantalla entera para copiar (grupo «Pantallas») se ve sola, como la tendrá quien la copie: su layout, sin la cabecera ni el menú de esta web. Su página enseña cada una en un marco, con su código en otra pestaña.

Los tokens viven en `@meekojs/ui` y esta web no define los suyos. Su CSS sólo dispone los ejemplos (`app/styles/examples.css`) y da la coreografía de la demo de transiciones (`app/styles/main.css`). Lo que comparten las webs (`.docs-row`, `.docs-grid`) está en `packages/docs`. Si falta algo, se añade a UI. Los ejemplos son datos locales; no sugieren persistencia ni peticiones que no existan.
