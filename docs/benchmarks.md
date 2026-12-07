# Comparativa reproducible: Meeko y Vue

**Registro histórico:** las cifras de esta página provienen de corridas locales de octubre de 2026 sobre las revisiones identificadas abajo. No miden la versión npm actual (`1.9.0` al 5 de noviembre de 2026) ni fijan un presupuesto de rendimiento. Para medir el checkout actual, ejecuta los comandos de reproducción y conserva el JSON con versiones y revisión.

Esta prueba usa el mismo caso funcional en ambos motores: un botón renderizado en el servidor con valor inicial `0`, valor derivado `doble`, hidratación y un clic que actualiza ambos valores. El ejemplo de Meeko es [`Counter.meeko`](../packages/meeko/examples/counter/Counter.meeko); la contraparte de Vue está en [`benchmarks/vue-counter.ts`](../packages/meeko/benchmarks/vue-counter.ts). Vue usa una función `render` escrita a mano y su runtime de producción, sin compilador de plantillas en el navegador. Meeko usa el módulo producido por su compilador. Se comprueba el texto visible antes y después de cada clic.

## Cómo repetirla

En PowerShell 7, con Node.js 24 o posterior, `pnpm install` y Google Chrome instalados:

```powershell
pnpm run benchmark
$env:MEEKO_BENCH_ORDER = 'vue-first'
try { pnpm run benchmark } finally { Remove-Item Env:MEEKO_BENCH_ORDER }
```

El comando compila Meeko, genera el componente de ejemplo, verifica los tipos del benchmark y ejecuta [`benchmarks/run.ts`](../packages/meeko/benchmarks/run.ts). No descarga Chrome. Para usar otro ejecutable compatible, define `MEEKO_CHROME_PATH`. El resultado completo sale como JSON por stdout e incluye versiones, CPU, orden de ejecución y estado Git.

## Método

- **Tamaño:** esbuild 0.28.2 empaqueta cada cliente en ESM `es2022` con `minify`, `treeShaking` y `NODE_ENV=production`. Se mide el JS entregado y su tamaño con gzip. Se excluyen HTML, CSS, encabezados HTTP y dependencias de desarrollo.
- **SSR:** se crea una instancia por render. Meeko llama a `renderToString`; Vue crea una aplicación SSR y llama a [`vue/server-renderer` `renderToString`](https://vuejs.org/api/ssr). Hay dos rondas de calentamiento y nueve medidas de 500 renders. Cada cifra es el tiempo total de una ronda dividido entre 500; el `await` se aplica a ambos.
- **Carga:** Chrome headless navega a dos páginas SSR servidas por HTTP en `127.0.0.1`. El tiempo es `loadEventEnd - startTime` de Navigation Timing, con caché caliente tras dos navegaciones de calentamiento. Son nueve navegaciones medidas por motor. Esta cifra local no representa carga de red real ni Web Vitals.
- **Hidratación:** cada cliente mide `performance.now()` justo antes y después de `hydrate` de Meeko o `createSSRApp(...).mount` de Vue. Se usan las mismas nueve navegaciones medidas.
- **Actualización:** el navegador hace clic 400 veces por ronda y comprueba el texto tras cada clic. En Vue espera `nextTick()` antes de comprobar el DOM; Meeko actualiza sin esa espera. Dos rondas de calentamiento, nueve rondas medidas; cada resultado se divide entre 400.
- **Memoria:** se solicita GC mediante Chrome DevTools Protocol y se lee `JSHeapUsedSize` de la página hidratada antes de la prueba de clics. Es una sola instantánea de heap total por página; no aísla el coste de una instancia ni mide memoria máxima.

Las columnas de tiempo expresan la **mediana** de nueve rondas y, entre paréntesis, mínimo–máximo. El orden puede invertirse con `MEEKO_BENCH_ORDER=vue-first` para detectar sesgo por ejecutar siempre el mismo motor primero.

## Registro local del 23 de octubre de 2026

Windows 11 `10.0.26300`, Intel Core Ultra 9 285K, Node 24.21.0, Chrome 155.0.8059.85, Vue 3.5.44, esbuild 0.28.2. Revisión base `02096fc` con cambios locales aún sin commit; orden de esta corrida: Vue → Meeko. Se repitió con el compilador y la transferencia de estado finales. Una segunda corrida invirtió el orden: ambos motores registraron 5,00 ms de carga mediana, por lo que esa diferencia no es concluyente.

| Métrica               |                        Meeko |                          Vue |
| --------------------- | ---------------------------: | ---------------------------: |
| JS minificado         |                      3.522 B |                     80.359 B |
| JS gzip               |                      1.586 B |                     32.166 B |
| SSR por instancia     | 0,00306 ms (0,00266–0,02375) | 0,01040 ms (0,00717–0,03290) |
| Carga HTTP local      |          5,00 ms (4,30–5,30) |          5,00 ms (4,70–5,30) |
| Hidratación           |          0,10 ms (0,00–0,10) |          0,20 ms (0,10–0,40) |
| Clic y actualización  | 0,00250 ms (0,00250–0,00300) | 0,00275 ms (0,00250–0,00350) |
| Heap JS tras hidratar |                  1.287.168 B |                  1.517.856 B |

En este contador, la diferencia de tamaño es clara. Las medidas de carga y actualización se solapan, y la hidratación está cerca de la resolución del temporizador: no permiten afirmar una ventaja práctica. El heap es orientativo por ser una sola instantánea. Vue incluye funciones maduras que Meeko todavía no ofrece, y una plantilla Vue compilada podría dar cifras distintas a su función `render`. Como explica la [guía de rendimiento de Vue](https://vuejs.org/guide/best-practices/performance), el coste depende de la arquitectura y del trabajo real de cada aplicación.

## Escenarios ampliados: árbol, lista y navegación

```powershell
pnpm run benchmark:scenarios
$env:MEEKO_BENCH_ORDER = 'vue-first'
try { pnpm run benchmark:scenarios } finally { Remove-Item Env:MEEKO_BENCH_ORDER }
```

Para aislar una carga, define `MEEKO_BENCH_SCENARIO` como `tree`, `list`, `navigation` o `navigation-mount`. El runner de [escenarios](../packages/meeko/benchmarks/scenarios.ts) comprueba el HTML SSR, el contenido e identidad de los nodos tras cada paso y la URL de navegación. Las implementaciones de [Vue](../packages/meeko/benchmarks/vue-scenarios.ts) usan funciones `render` escritas a mano y su runtime de producción, sin compilador de plantillas en el navegador.

| Caso                   | Operación verificada                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Árbol                  | 16 ramas × 8 hojas interactivas (145 componentes con la raíz). Se incrementa la primera hoja y se comprueban las 128.                         |
| Lista                  | 1.000 filas con claves estables. Se rota la última al inicio; se comprueban cardinalidad y claves.                                            |
| Navegación, reutilizar | Tres vistas de 40 filas. Cada cambio conserva el mismo `section` y las filas, y actualiza texto, atributo y URL mediante `history.pushState`. |
| Navegación, montar     | Las mismas vistas y URL; cada cambio sustituye el `section` y sus 40 filas en ambos motores.                                                  |

Hay dos rondas de calentamiento y siete medidas. SSR crea una instancia nueva por render: 30 renders por ronda para árbol y lista, 100 para cada navegación. El navegador hace siete cargas medidas por caso y motor con caché caliente; se mide `loadEventEnd - startTime`, hidratación con `performance.now()` y una instantánea de heap tras solicitar GC. La actualización promedia 100 pasos por ronda para árbol, 30 para lista y 60 para cada navegación. Incluye el clic, la reacción y `nextTick()` de Vue; la comprobación del DOM se hace después del temporizador. El bundle de cada motor incluye los cuatro casos y se mide una sola vez; excluye HTML, CSS y encabezados HTTP.

### Registro local del 23 de octubre de 2026

Windows 11 `10.0.26300`, Intel Core Ultra 9 285K, Node 24.21.0, Chrome 155.0.8059.85, Vue 3.5.44 y esbuild 0.28.2. Revisión base `8bb0da1` con cambios locales aún sin commit. Se ejecutó Meeko → Vue y luego Vue → Meeko, sin otros benchmarks concurrentes. La tabla contiene medianas de la primera corrida. Los tiempos están en milisegundos; actualización es por paso. El heap está en MiB y sólo es una instantánea.

| Caso                   | Métrica          |    Meeko |      Vue |
| ---------------------- | ---------------- | -------: | -------: |
| Árbol                  | SSR              |    0,505 |    1,058 |
| Árbol                  | Carga HTTP local |      7,3 |      7,3 |
| Árbol                  | Hidratación      |      1,3 |      1,3 |
| Árbol                  | Actualización    |    0,003 |    0,003 |
| Árbol                  | Heap JS          | 1,80 MiB | 1,89 MiB |
| Lista                  | SSR              |    0,638 |    0,526 |
| Lista                  | Carga HTTP local |     14,1 |     11,7 |
| Lista                  | Hidratación      |      3,3 |      1,9 |
| Lista                  | Actualización    |    0,263 |    0,437 |
| Lista                  | Heap JS          | 3,17 MiB | 2,15 MiB |
| Navegación, reutilizar | SSR              |    0,040 |    0,015 |
| Navegación, reutilizar | Hidratación      |      0,5 |      0,3 |
| Navegación, reutilizar | Actualización    |    0,055 |    0,067 |
| Navegación, montar     | SSR              |    0,029 |    0,013 |
| Navegación, montar     | Hidratación      |      0,5 |      0,3 |
| Navegación, montar     | Actualización    |    0,283 |    0,075 |

Bundle conjunto: Meeko 19.617 B (6.254 B gzip); Vue 83.084 B (32.958 B gzip). Al invertir el orden, la actualización de lista fue 0,260 frente a 0,433 ms; la navegación que reutiliza nodos, 0,055 frente a 0,065 ms; y el montaje completo, 0,283 frente a 0,070 ms. El nuevo algoritmo de listas mejora la actualización, pero su hidratación y heap siguen por encima de Vue en este caso. El montaje completo de una vista también sigue siendo más lento. La comparación anterior de navegación mezclaba montaje en Meeko con reutilización en Vue; se sustituyó por las dos cargas equivalentes.

Estas cifras pertenecen a una máquina y dos implementaciones concretas. La carga HTTP local no mide red real ni Web Vitals; las diferencias pequeñas de actualización se acercan a la resolución del temporizador. Falta validar una aplicación de producción y una contraparte Vue con plantilla compilada.

### Optimización de memoria en desarrollo de 0.0.3

En la misma máquina y con el mismo runner, después de omitir escrituras DOM iniciales redundantes y asignar conjuntos de suscriptores y señales de índice sólo cuando se usan, se repitió la suite en ambos órdenes. La lista de 1.000 filas pasó de **3,17 MiB** en el registro anterior a **2,87 MiB** de heap JS tras hidratar (3.007.284 y 3.007.096 B); Vue registró 2,15 MiB (2.255.532 y 2.259.476 B). Su actualización pasó de 0,263 ms a 0,223 y 0,217 ms por paso; Vue registró 0,433 y 0,437 ms.

La hidratación de lista marcó 3,9 y 3,1 ms en Meeko frente a 1,8 y 1,9 ms en Vue. La variación entre corridas impide atribuir un cambio preciso a esta optimización, y el coste sigue por encima de Vue. El montaje completo de navegación marcó 0,252 y 0,230 ms por paso en Meeko frente a 0,077 y 0,072 ms en Vue. Las instantáneas de heap y medianas locales siguen siendo indicadores del escenario, no garantías de producción.

### Hidratación de listas: registro local del 30 de noviembre de 2026

Linux `6.18.58.1-microsoft-standard-WSL2` (WSL2), Intel Core Ultra 9 285K, Node 24.22.3, Chrome for Testing 159.0.8154.6, Vue 3.5.45 y esbuild 0.28.2. Revisión base `6bd7daa` (1.14.0); «después» son los cambios locales sobre ella, aún sin commit. En Linux, sin el canal `chrome` instalado, el runner usa el Chrome de Playwright:

```bash
MEEKO_CHROME_PATH=~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome pnpm run benchmark:scenarios
MEEKO_CHROME_PATH=… MEEKO_BENCH_ORDER=vue-first pnpm run benchmark:scenarios
```

Los cambios: una señal guarda su estado (valor y lectores) en un objeto bajo una propiedad con símbolo y comparte el getter y el setter (antes cada una creaba dos closures y un objeto con su propio mapa, unos 465 B); un efecto guarda su primera dependencia sin `Set` y sus métodos viven en el prototipo; una raíz enlaza sus observadores y crea sus colecciones de limpiezas y contexto al usarlas; la búsqueda de marcadores no crea closures; la lista halla su cierre tras la última fila en lugar de recorrer todas las filas antes de hidratarlas; y un elemento cuyo único contenido es un texto con una sola expresión (`<li>{item.label}</li>`) se escribe sin los comentarios `<!--mt…-->…<!--/m-->` y se hidrata por su `data-meeko`. Medianas de la primera corrida en cada orden (Meeko primero / Vue primero), en milisegundos; actualización por paso:

| Caso               | Métrica          |         Meeko antes |       Meeko después |         Vue después |
| ------------------ | ---------------- | ------------------: | ------------------: | ------------------: |
| Lista              | Hidratación      |           4,2 / 3,8 |           2,6 / 2,7 |           2,2 / 2,3 |
| Lista              | Heap JS          | 3,18 MiB / 3,18 MiB | 2,37 MiB / 2,37 MiB | 2,16 MiB / 2,16 MiB |
| Lista              | Actualización    |       0,273 / 0,267 |       0,257 / 0,243 |       0,423 / 0,447 |
| Lista              | Carga HTTP local |         13,6 / 13,0 |         11,6 / 12,3 |         11,7 / 11,4 |
| Lista              | SSR              |       0,475 / 0,487 |       0,431 / 0,436 |       0,912 / 0,831 |
| Navegación, montar | Actualización    |       0,252 / 0,240 |       0,167 / 0,262 |       0,080 / 0,083 |
| Árbol              | Heap JS          | 2,13 MiB / 2,13 MiB | 1,90 MiB / 1,90 MiB | 1,90 MiB / 1,90 MiB |
| Árbol              | Hidratación      |           2,0 / 1,9 |           1,6 / 1,7 |           1,5 / 1,5 |

El heap de la lista pasó de 3.330.764 y 3.332.396 B a 2.484.320 y 2.481.464 B; Vue registró 2.263.832 y 2.264.524 B. Bundle conjunto de Meeko: 42.727 B (15.064 B gzip) antes y 44.782 B (15.725 B gzip) después; Vue, 83.851 B (33.233 B gzip).

La máquina compartía CPU con otros procesos (carga media entre 3,6 y 7) y las cifras de Vue también variaron entre corridas: una segunda pareja dio 3,5 y 2,9 ms de hidratación de lista y 0,230 y 0,207 ms de montaje completo en Meeko. Para separar el cambio del ruido se midió además, en una misma página y alternando, el runtime de la revisión base contra el nuevo (con el HTML de cada compilador), nueve rondas: hidratar la lista pasó de 2,29 a 0,97 ms de media (Vue 0,88); analizar su HTML, de 1,32 a 0,92 ms (Vue 0,51); hidratar la navegación, de 0,128 a 0,057 ms (Vue 0,020); el montaje completo sin `history.pushState`, de 0,158 a 0,078 ms por paso (Vue 0,020); la actualización de la lista, de 0,350 a 0,250 ms (Vue 0,432); y el heap que retiene hidratar la lista, de 1.745.036 a 964.212 B (Vue 503.652 B).

Una revisión posterior corrigió dos regresiones de estos cambios sin deshacerlos. La señal guardaba su valor y sus lectores en sí misma y el getter y el setter los escribían a través de su receptor, de modo que un `Proxy` de sólo lectura perdía la reactividad y `Object.freeze` impedía escribirla; ahora el valor y los lectores viven en un objeto de estado aparte (unos 24 B más por señal en Chrome) y la marca de señal es un campo privado que `isSignal` consulta sin disparar trampas de un proxy. Y la actualización de `<li>{item.label}</li>` escribía `textContent` y borraba los hijos que otro código añade al elemento; ahora sólo escribe su propio nodo de texto. En diez corridas alternando la revisión con y sin la corrección (y el orden de los frameworks), la mediana de hidratación de la lista quedó en 2,75 frente a 2,70 ms y la actualización en 0,237 frente a 0,229 ms, dentro del ruido (Vue: 2,20 frente a 2,15 ms); el heap de la lista subió de 2.476.772 a 2.529.586 B de media (2,36 a 2,41 MiB). Crear 1.000 señales con un efecto cada una en Node cuesta lo mismo o algo menos con el objeto de estado.

La hidratación y la memoria de la lista se acercan a Vue sin alcanzarlo. El montaje completo sigue claramente por detrás: Meeko renderiza la vista como HTML, la analiza y la hidrata, mientras Vue crea los nodos directamente; cerrar esa diferencia exige crear el DOM sin pasar por HTML, no sólo abaratar la hidratación.

### Montaje de vistas: registro del 7 de diciembre de 2026

Contenedor Linux en la nube (`linux 6.18.44`, 4 vCPU Intel Xeon a 2,10 GHz), Node 22.23.5, Chrome for Testing 158.0.8127.88, Vue 3.5.45 y esbuild 0.28.2. Revisión base `4a5db39` (1.15.0); «después» son los cambios locales sobre ella, aún sin commit. Se ejecutó con `MEEKO_CHROME_PATH=/opt/pw-browsers/chromium` en ambos órdenes.

Un perfil de CPU del montaje completo (sin `history.pushState`) repartía el tiempo de Meeko así: un 40 % en `createContextualFragment`, un 32 % en hidratar las 40 filas y un 9 % en construir el HTML. Analizar menos no basta: clonar los mismos nodos ya analizados cuesta casi lo mismo que analizarlos, porque el coste está en crear e insertar nodos, y cada fila añadía dos comentarios a su `<p>`. Los cambios:

- El compilador emite el esqueleto estático de cada rama de `if:when` y de cada fila de `each:of` que sólo enlaza textos, atributos, eventos y regiones anidadas: su HTML sin valores, con un espacio por texto dinámico y sin los atributos enlazados. El runtime lo analiza una vez por documento y contexto y lo clona en cada montaje. La copia se hidrata en un fragmento, donde los bindings escriben sus valores en lugar de comprobarlos, y entra en el documento de una vez. Un bloque con un componente, un snippet, `html`, una ref, `model`, `bind="…"`, una etiqueta dinámica, un teleport, `load:lazy` o un elemento como `<pre>` o `<select>` se sigue montando desde su HTML.
- Una fila que es un solo elemento ya no lleva `<!--mr…-->…<!--/m-->`: es el elemento, en el SSR, la hidratación, el montaje y las actualizaciones. Las filas de `<template each:of>` y de componentes conservan sus marcadores.

Medianas de la primera corrida en cada orden (Meeko primero / Vue primero), en milisegundos; actualización por paso, con `history.pushState`:

| Caso               | Métrica       |   Meeko antes | Meeko después |           Vue |
| ------------------ | ------------- | ------------: | ------------: | ------------: |
| Navegación, montar | Actualización | 0,483 / 0,533 | 0,272 / 0,267 | 0,197 / 0,235 |
| Lista              | Hidratación   |     7,3 / 7,0 |     7,0 / 7,1 |     4,5 / 6,5 |
| Lista              | Heap JS       |   2.541.316 B |   2.500.080 B |   2.276.312 B |

La máquina variaba mucho entre corridas: dos corridas más sólo de la lista dieron entre 6,0 y 10,4 ms de hidratación en la base, y Vue entre 6,1 y 7,3 ms. Para separar el cambio del ruido se midieron además los dos runtimes en el mismo navegador, alternando, cada uno con el HTML de su compilador. Sin `history.pushState`, el montaje completo pasó de 0,21–0,27 ms a 0,11–0,15 ms por paso en tres parejas de 21 rondas (Vue: 0,045 ms en la misma máquina), y la hidratación de la lista de 1.000 filas, de 6,9 y 7,0 ms de mediana a 5,2 y 6,2 ms en dos series de 54 cargas. El bundle conjunto de Meeko pasa de 46.595 B (16.450 B gzip) a 49.903 B (17.391 B gzip): el runtime nuevo y los esqueletos de los cuatro casos.

Lo que queda hasta Vue en el montaje es sobre todo el coste por fila del modelo reactivo de Meeko: cada fila crea una raíz, una señal y un efecto, que Vue no necesita para una lista que pinta un componente.

## Consumidor instalado desde npm

El 23 de octubre de 2026 se instaló `@meekojs/meeko@0.0.2` dos veces desde el registro público, cada vez en un directorio temporal y con una caché npm vacía. Se compiló un contador `.meeko` con la CLI instalada y se midieron siete procesos Node separados que importan el componente generado y hacen un render SSR. El ensayo se reproduce con `pwsh -NoProfile -File packages/meeko/benchmarks/measure-published-consumer.ps1 -Version 0.0.2`. Máquina: Windows 11, Intel Core Ultra 9 285K, Node 24.21.0 y npm 11.19.0.

| Métrica                               | Primera corrida | Segunda corrida |
| ------------------------------------- | --------------: | --------------: |
| Instalación con caché vacía           |          7,98 s |          7,87 s |
| Archivos instalados en `node_modules` |               — |    56.675.717 B |
| Archivos de `@meekojs/meeko`          |               — |       131.785 B |
| Compilación del contador              |          745 ms |          721 ms |
| Arranque del proceso SSR, mediana     |        65,42 ms |        65,26 ms |
| Importación del componente, mediana   |        27,24 ms |        27,11 ms |
| Primer render, mediana                |        0,155 ms |        0,156 ms |

La instalación incluye descarga, resolución y extracción de dependencias; la duración depende de la red y del registro. El tiempo de proceso incluye el arranque de Node y el import del módulo. Es un solo contador sin contraparte equivalente de Vue ni despliegue real. El tamaño instalado, muy superior al de los archivos de Meeko, justifica evaluar una separación de runtime y herramientas, pero estos datos no demuestran todavía que esa separación mejore un consumidor de producción.
