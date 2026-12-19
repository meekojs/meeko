# Tiempos de CI y publicación

La verificación se reparte entre tipos/lint, pruebas de los paquetes (`core-tests`), navegadores y consumidores del núcleo (`core-browser`), cuatro shards del núcleo y cinco shards de navegador de UI. El check `test` espera todos esos grupos (`changes`, `core-tests`, `core-browser`, `checks`, `test-support`, `verify` y `ui-browser`) y falla si alguno falla o se cancela; un grupo omitido cuenta como éxito. Cada shard tiene un runner propio; dentro de él los archivos siguen ejecutándose en serie para evitar conflictos entre fixtures.

`MEEKO_TEST_SHARD=1/4` selecciona un cuarto de los archivos del núcleo mediante `--test-shard` de Node. Sin esa variable, `pnpm test` ejecuta la suite completa. `pnpm run verify:prepared` (`scripts/verify-prepared.mjs`) reparte así el trabajo: cada shard ejecuta su parte de las pruebas del núcleo; sólo el primero (o la orden sin shard) ejecuta además lo que no depende del shard, es decir, `test:scripts`, `design:check`, `skill:check`, los tipos y las comprobaciones finales de ejemplos, Vite, piloto y DevTools. Repetirlo en los tres que había entonces sumaba unos cinco minutos de runner por ejecución; el tiempo del check no cambia, porque el primer shard ya era el límite.

La organización usa el plan Free de GitHub Actions, que ejecuta 20 jobs a la vez. Lo que pase de ahí espera en cola, y si espera un shard de UI, se alarga toda la ejecución. Por eso la conformidad de Bun, Deno y workerd va en un solo job, `runtimes`, con un paso por runtime. Cada conformidad tarda 40–60 s, casi todo preparación, y en tres jobs ponían 21 en `main` y 22 en una PR. Antes de añadir un job a `ci.yml`, cuenta los que arrancan a la vez después de `changes`: hoy son 19 en `main` y 20 en una PR que lo active todo.

`test:scripts` corre además en el job `test-support` de Ubuntu: los scripts se usan sobre todo en Linux y sus fallos propios (detección de herramientas, rutas, permisos) no los veía ningún gate. En Linux tarda unos 10 s (158 pruebas, sin build), frente a los 70–86 s de Windows.

Los shards de navegador de UI no usan `--test-shard`, que reparte por posición alfabética: `node scripts/ui-browser-shards.mjs <índice>/5` reparte los `*.e2e.mjs` de `apps/ui/tests`, `packages/ui/tests` y `packages/icon/tests` por duración, con los segundos por archivo de `scripts/ui-browser-weights.json`. Un archivo sin peso cuenta como la mediana, así que una prueba nueva no exige tocar los pesos. `--list` imprime los archivos de un shard sin ejecutarlos y `--list --sites`, los sitios que construiría.

Sólo `markdown-editor.e2e.mjs` y las pruebas de `apps/ui/tests`, que la sirven con `meeko start`, usan la salida compilada de los sitios (`apps/ui` y `apps/i18n`); el resto arranca `meeko dev` o monta su propia app. El script detecta ese uso (`apps/<app>/.meeko/output` en el archivo, o un archivo de `apps/<app>/tests`), suma el coste de construir el sitio (`siteBuildSeconds`) al peso de ese archivo y construye únicamente los sitios del shard que lo ejecuta, en vez de que todos construyan ambos (de 3:40 a 4:40 de runner por ejecución).

### Refrescar los pesos

Cada shard sube el artifact `meeko-ui-browser-durations-<n>` (30 días) con los segundos que tardó cada archivo, medidos por `scripts/ui-browser-durations-reporter.mjs`. Un mismo archivo puede tardar 206 s en un runner y 321 s en otro, así que conviene promediar varias ejecuciones en verde:

```bash
gh run download <id> -p 'meeko-ui-browser-durations-*' -D /tmp/durations   # repite con otros ids y otros directorios
node scripts/ui-browser-shards.mjs --update-weights /tmp/durations/*/*.json /tmp/durations2/*/*.json
```

`--update-weights` reescribe `ui-browser-weights.json` con la media de lo observado por archivo (enteros, mínimo 1), conserva el peso de lo que no apareció y retira los archivos que ya no existen; imprime cada peso que cambia. Es una orden manual: ningún workflow escribe en el repositorio. Hazlo cuando un shard vuelva a destacar de los demás en la duración del job. La última actualización (#651) promedió seis ejecuciones de `main`: el shard más lento bajó unos 60 s de media, porque `toast`, `modal` y `scrollbar-gutter` habían crecido desde la anterior.

CI se ejecuta en los pull requests y en los pushes a `main`. Un nuevo commit cancela la verificación anterior del mismo PR o rama. Las etiquetas ejecutan sus workflows de publicación; no disparan otra copia de CI, y `publish.yml` tampoco se dispara en los PR (sólo con etiquetas y a mano): `ci.yml` es la única verificación de cada commit. Las publicaciones nunca se cancelan automáticamente y npm sigue esperando sus gates de runtimes, Redis, tarballs y todos los shards de `verify`.

## Qué corre en cada evento

- **`push` a `main`:** todos los jobs, sin filtros. Es la red de seguridad: cualquier hueco de los filtros de los PR (una dependencia entre paquetes que no se previó) se descubre sobre el árbol que se integra.
- **`pull_request`:** el job `changes` obtiene, con la API de GitHub y sin checkout, los archivos de la PR entera (no sólo del último commit) y publica una salida por grupo: `checks`, `core`, `prose`, `verify`, `ui_browser`, `runtimes`, `performance` y `publish`. Cada job caro corre sólo si su salida es `true`. Un cambio en `.github/**`, `scripts/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json` o la configuración raíz de lint, formato y TypeScript lo dispara todo. Los filtros de exclusión (`**` menos lo que se sabe que no afecta) pasan a ser de inclusión sólo donde la dependencia es clara; ante la duda, el job corre.
- **Sólo prosa** (`docs/**`, `*.md`, `LICENSE`): `core-tests` ejecuta únicamente las pruebas que leen esos archivos (las de la web pública, los paquetes documentales y el panel de documentación), sin navegadores ni empaquetado.
- **`http-performance`** (sólo en PR que activan `performance`): `benchmark:http:base` construye el `main` con el que se integra la PR y mide ambos en rondas alternas en el mismo runner, porque las peticiones por segundo dependen de su CPU y no sirven contra una línea base de otra máquina. `main` se mide dos veces (`base` y `control`): la diferencia entre ambas es el ruido del runner. Informa en el resumen del job y no bloquea; cuando haya ejecuciones suficientes para conocer ese ruido, se hace obligatorio quitando `informational` de `requests/s` en `performance-budgets.json` y `continue-on-error` del paso.
- **`changelog`:** `scripts/changelog-check.mjs` falla si un cambio añade líneas nuevas bajo una sección `## x.y.z — fecha` cuya etiqueta `vx.y.z` ya existe (reescribir una línea, por una errata o un enlace, no cuenta) o enlaces relativos a archivos que no existen: las páginas de la documentación se enlazan por su URL (`https://meekojs.com/docs/<página>`). Es un job de Ubuntu sin dependencias que forma parte del check `test`; compara con el primer padre del merge de prueba y trae las etiquetas `v*` sin su historia. En local, `node scripts/changelog-check.mjs [--base <ref>]`. `--fix-links <archivo…>` sustituye de una vez los enlaces `../../docs/<página>.md` de un CHANGELOG por su URL pública; las páginas de `docs/reference/…` no tienen una URL deducible del archivo y quedan sin tocar.
- **`publish`:** los cambios globales (`.github/**`, `scripts/**`, `package.json`, etc.) activan `package-gates`, el ensayo de publicación: versiones de los cuatro paquetes, `pnpm format:check`, los cuatro tarballs y `npm publish --dry-run`, sin repetir las pruebas de los demás jobs.

El filtrado vive dentro del workflow, nunca en `on.pull_request.paths`: un check obligatorio de un workflow que no arranca por sus rutas no se informa y deja la PR esperando para siempre. Los checks obligatorios de `main` son `test` y `redis-integration`: se ejecutan siempre e informan verde cuando sus jobs se omiten, y `test` falla si `changes` no termina en `success`, para que un filtro roto nunca deje pasar un PR en silencio. En local, `pnpm ci:local` ejecuta esos jobs y `pnpm test:changed` sólo las pruebas asociadas a los archivos editados (`--list` muestra el plan, `--base <ref>` compara con una rama y `--no-build` omite el build); nunca lanza la suite completa ni los E2E.

## Cachés

- **Dependencias pnpm:** `actions/setup-node`, con `pnpm-lock.yaml` como clave; la instalación siempre usa `--frozen-lockfile`.
- **Build del workspace:** `.github/actions/build-workspace` utiliza `actions/cache/restore` y `save`. La clave incluye el árbol Git completo, la versión exacta de Node, sistema y arquitectura. No hay coincidencias parciales. Se guardan `dist` y declaraciones generadas inmediatamente después de compilar, antes de que las pruebas puedan modificarlos. Main y una etiqueta con el mismo árbol pueden reutilizar ese build, sujeto al alcance de cachés de GitHub.
- **Turborepo (`.turbo`):** `setup-workspace` la restaura en todos los jobs (`actions/cache/restore`, con la clave del lockfile y los manifiestos y el SHA, y como respaldo la última del mismo lockfile) y `build-workspace` la guarda tras construir (`actions/cache/save`). Antes la guardaba el paso final de cualquier job: la reservaba el primero en terminar, que no construía (3 MB y «0 cached, 9 total» en todos los demás).
- **ESLint:** caché de resultados con comparación por contenido; el cambio de lockfile o configuración invalida su familia de claves.

Los resultados de las pruebas, las comprobaciones de consumidores y los bundles de aplicaciones no se reutilizan desde caché. La caché de compilación prepara los paquetes que consumen las fases `:prepared`; los comandos autónomos y los hooks `prepack` conservan sus builds. Los navegadores se instalan con Playwright, cuya documentación desaconseja su caché por el coste de restaurarla.

### Por qué no hay un job previo que construya y comparta `dist`

La caché exacta del build no acierta dentro de una misma ejecución: todos los jobs arrancan a la vez, ninguno la encuentra y cada uno ejecuta `pnpm build:packages` (27–43 s; todos menos uno reciben «Unable to reserve cache» al guardar). Un job previo que construyera y publicara los paquetes ahorraría esos 27–43 s en cada uno de los jobs que construyen (unos 5–6 minutos de runner por ejecución), pero añadiría su propio coste (checkout, instalación y build, unos dos minutos) al camino crítico, que son los shards de `ui-browser` (23–30 minutos en la ejecución medida). Cuesta más tiempo de espera del que ahorra, así que se mantiene la construcción en cada job. Lo que sí acierta es la reutilización entre ejecuciones: el árbol de una PR fusionada y el de `main` son el mismo y comparten la caché exacta, y la caché de Turborepo evita reconstruir los paquetes que no cambiaron.

## Preparación y builds compartidos

Después de `actions/checkout`, los jobs que usan el workspace invocan `.github/actions/setup-workspace`. Esta acción configura Node y pnpm, instala con lockfile congelado y activa la caché de dependencias. `build: 'true'` añade el build con caché exacta. La publicación npm con OIDC conserva su preparación mínima, sin ejecutar esta acción.

Los comandos terminados en `:prepared` son fases internas que requieren el build previo. `pnpm verify` prepara el workspace y después ejecuta `verify:prepared`; CI utiliza directamente la fase preparada tras `setup-workspace` con `build: 'true'`. Esto evita reconstruir el núcleo cuando la caché ya restauró un build válido. Los comandos autónomos conservan la preparación necesaria para ejecutarlos desde un clon limpio.

Turbo sigue el grafo de dependencias al ejecutar `pnpm build`, `pnpm build:packages`, `pnpm build:apps` o `pnpm build --filter=meeko-ui-site`. Los hooks `prepack` construyen cada paquete antes de empaquetarlo.

## Publicación y artefactos

Los humos de paquete (`pnpm package:smoke` y `pnpm package:workspace-smoke`) son scripts de Node que no necesitan PowerShell, y los `.ps1` homónimos son envoltorios por compatibilidad.

Las extensiones de VS Code y de Chrome y los plugins de ESLint y Prettier se empaquetan y publican desde sus propios repositorios.

## Webs documentales y soporte de pruebas

UI e i18n usan los defaults de `meeko-docs/site-config` y el middleware de `meeko-docs/health`. Cada aplicación conserva sus módulos, catálogos, navegación y opciones particulares, incluido el laboratorio árabe. Las declaraciones `defineApiRoute` y sus schemas permanecen en los archivos de cada app porque el generador de contratos los analiza directamente; los handlers ya proceden del módulo compartido.

`scripts/test-support/fixture.ts` crea consumidores temporales, escribe archivos dentro de su raíz y elimina enlaces antes de limpiar el directorio, incluso si la inicialización falla. `dev-server.ts` gestiona puertos HTTP/HMR distintos, espera el banner y una respuesta del proceso propio, conserva logs y cierra su árbol de procesos. Los helpers de UI y las pruebas consumidoras de icon e i18n reutilizan estas funciones. El límite de vida predeterminado del servidor es de 360 segundos para cubrir los E2E existentes de hasta 300 segundos; cada wrapper puede fijar el suyo.

Los helpers nuevos y sus tests se ejecutan directamente con Node 24 como TypeScript con sintaxis borrable. El runner del núcleo también es `run-tests.ts`; conserva el loader de los tests legacy que todavía usan imports sin extensión. CI comprueba los contratos de fixtures/procesos en Windows y Linux, y exige ambos resultados en el check agregado `test`.

## Medición

Después de integrar, comparar una ejecución inicial y otra con caché del mismo árbol. Revisar los hits de `Build workspace with exact cache`, los tiempos de cada shard, las colas de runners y la duración total. El paralelismo reduce la espera y puede aumentar los minutos facturados. El reparto de Node es por archivos, por lo que un archivo especialmente lento puede dominar un shard.

Referencia previa: el job `test` del run `41764885365` tardó 80,4 minutos, incluyendo 25,2 de `verify`, 24 de UI E2E y 10 de tipos. Estas cifras describen el flujo anterior; el nuevo tiempo debe medirse en GitHub Actions.

La [primera medición del CI separado y con cachés](https://github.com/meekojs/meeko/actions/runs/41789210691) completó los 17 jobs en 23 min 37 s, incluidos 32 s iniciales en cola, frente a los 80 min 27 s del [run anterior](https://github.com/meekojs/meeko/actions/runs/41764885365): una reducción observada del 70,6 %. Es una ejecución de esa fase; los cambios posteriores de reutilización y sus nuevos checks necesitan su propia validación en CI.

En diciembre de 2026, con tres shards de cada tipo y `core-tests` en un solo job, la CI completa de `main` tardaba entre 18 y 22 minutos: los shards de UI, 16–22; `core-tests`, 19, y `verify`, 8–15. Las pruebas de UI suman unos 47 minutos de runner, así que el reparto manda: con cinco shards son unos 9 minutos de pruebas en cada uno, más uno de preparación. `core-tests` se partió por la mitad, porque pruebas de paquetes y navegadores no comparten nada, y `verify` pasó a cuatro shards.

Línea base del build de imágenes (`images.yml`): la [primera ejecución](https://github.com/meekojs/meeko/actions/runs/48477565847) construyó los cinco targets de `deploy/Dockerfile` en 166 s (3 min de job) en `ubuntu-24.04`, sin caché previa: `meeko` 65 s, con la etapa `workspace` completa; `ui` 56 s, `i18n` 15 s, `content` 10 s y `dashboard` 20 s, con `workspace` reutilizada. No incluye publicar ni descargar las imágenes, que es lo siguiente por medir antes de mover el despliegue.

Fuentes: [cachés de GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching), [sharding de Node](https://nodejs.org/docs/latest-v24.x/api/cli.html#--test-shard), [Playwright en CI](https://playwright.dev/docs/ci#caching-browsers).
