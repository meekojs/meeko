# Roadmap

Plan por versión de lo que entra a continuación. El detalle de cada punto (qué falta, por qué y su prioridad) está en [IDEAS.md](../IDEAS.md); aquí sólo se decide el orden.

- Cada punto es el título exacto de una entrada de `IDEAS.md`. Si el triaje renombra o fusiona una entrada, actualiza aquí su título.
- Al resolver una idea se borra de `IDEAS.md` y se deja aquí: la página de seguimiento (`scripts/tracking`) cuenta como hecho todo punto que ya no está en `IDEAS.md`.
- Las fechas son orientativas. Lo que no aparece en ningún hito sigue sin planificar.
- Al publicar una versión, borra su hito.

## 1.18 — Bloqueos de las apps y publicación de UI

- **Fecha objetivo:** 2026-12-15
- **Meta:** que las apps dejen de depender de paquetes enlazados y de rodeos, y cerrar lo que las versiones anteriores dejaron a medias en la documentación.

- Publicar en npm los componentes de UI que ya usan las apps enlazadas
- La versión de `@meekojs/ui` sigue en 1.15.0 con componentes marcados `@since 1.16.0`
- El Tailwind Merge de UI toma por colores los tamaños de texto del proyecto
- `meeko build` detecta `redis` a través de `NODE_PATH` y falla con paquetes enlazados
- `meeko check` no avisa de una señal de sólo lectura pasada a `model`
- Los formularios nativos aceptan un nivel menos que los tipos
- `useForm` envía el valor ya validado y el servidor lo valida otra vez
- Tope de entrada de una ejecución del agente
- El menú de pantallas estrechas de `UIHeader` no atrapa el foco ni tiene botón de cerrar
- El cambio de color contextual de UI no figura como incompatible
- No hay guía de migración de la 1.9 a la 1.11 ni de la 1.13 a la 1.15

## 1.19 — Tipos y diagnósticos contra los fallos silenciosos

- **Fecha objetivo:** 2026-12-29
- **Meta:** que un error de uso se vea al escribirlo o en `meeko check`, y no como una página que se pinta mal sin avisar.

- `definePage({ load })` tipa `context` como `unknown`
- `auth.user` en `defineServerRuntime` rompe la inferencia de `context.services`
- `UIButton` (y `UILink`) con `to` de una unión de rutas
- Un icono dinámico que falta en `icon.include` se pinta vacío sin avisar
- Una clase de Tailwind construida por interpolación en una receta no se pinta y nada avisa
- Aviso cuando una clase usa `var(--spacing)`
- Diagnóstico cuando `<script server>` usa una utilidad que depende de autoimportaciones
- El ESLint de npm necesita TypeScript 6 en la raíz de la app
- La documentación de auth omite o deja ambiguos tres detalles
- Marcador de hidratación terminada para las pruebas en el navegador

## 1.20 — Rendimiento y piezas de servidor

- **Fecha objetivo:** 2027-01-12
- **Meta:** medir el servidor HTTP con un presupuesto, subir su techo y dar a las apps las piezas de servidor que hoy copian entre sí.

- No hay benchmark de peticiones por segundo
- Una página SSR con `load` rinde cuatro veces menos que una ruta API
- El proceso llega a 500–600 MB bajo carga
- El servidor de producción usa un solo núcleo
- Leer el cuerpo con un límite de bytes, como API pública
- Protección SSRF para URLs que da un tercero
- Claves de API por cliente para rutas de servidor a servidor
- `authorize` que entrega el sujeto al handler
- Cabeceras de seguridad y CSP por página
- Tareas periódicas en el servidor
