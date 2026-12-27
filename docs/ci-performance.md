# Tiempos de CI y publicación

La verificación se reparte entre tipos/lint, pruebas de los paquetes (`core-tests`), navegadores y consumidores del núcleo (`core-browser`), cuatro shards del núcleo y tres partes de las webs en el navegador (`site-browser`). El check `test` espera todos esos grupos (`changes`, `core-tests`, `core-browser`, `checks`, `test-support`, `verify`, `site-browser`, `runtimes`, `postgres-integration`, `database-browser`, `web-quality` y `changelog`) y falla si alguno falla o se cancela; un grupo omitido cuenta como éxito. Cada shard tiene un runner propio.

Dentro de cada shard del núcleo, `run-tests.ts` ejecuta en serie los archivos que usan puertos, Chrome o servidores, y el resto en paralelo: con Bun, al menos dos procesos desde 4 núcleos y como máximo cuatro (`MEEKO_TEST_CONCURRENCY` lo fija). Los runners `windows-latest` tienen 4 núcleos y 16 GB, y usaban un solo proceso. Medido en diciembre de 2026 con cuatro muestras por configuración ([1](https://github.com/meekojs/meeko/actions/runs/51541301397), [2](https://github.com/meekojs/meeko/actions/runs/51545448049)), la suma de las medias del grupo paralelo en los cuatro shards fue de 856 s con un proceso, 621 s con dos y 574 s con tres, sin fallos. Se eligieron dos: el tercero mejora poco más que el ruido entre CPU y alarga la prueba más lenta de 39 a 51 s. Con Node no se ha medido y conserva su reparto.

`MEEKO_TEST_SHARD=1/4` selecciona un cuarto de los archivos del núcleo mediante `--test-shard` de Node. Sin esa variable, `bun run test` ejecuta la suite completa. `bun run verify:prepared` (`scripts/verify-prepared.ts`) reparte así el trabajo: cada shard ejecuta su parte de las pruebas del núcleo; sólo el primero (o la orden sin shard) ejecuta además lo que no depende del shard, es decir, `test:scripts`, `design:check`, `skill:check`, los tipos y las comprobaciones finales de ejemplos, Vite, piloto y DevTools. Repetirlo en los tres que había entonces sumaba unos cinco minutos de runner por ejecución; el tiempo del check no cambia, porque el primer shard ya era el límite.

La organización usa el plan Free de GitHub Actions, que ejecuta 20 jobs a la vez. Lo que pase de ahí espera en cola. Por eso la conformidad de Bun, Deno y workerd va en un solo job, `runtimes`, con un paso por runtime. Cada conformidad tarda 40–60 s, casi todo preparación, y en tres jobs ponían 21 en `main` y 22 en una PR. Antes de añadir un job a `ci.yml`, cuenta los que arrancan a la vez después de `changes`: hoy son 20 en `main` y 21 en una PR que lo active todo, así que en esa uno espera en cola a que termine otro (`web-quality` puso el número 21). Los paquetes opcionales gastan de esa misma cuota desde sus repositorios.

`test:scripts` corre además en el job `test-support` de Ubuntu: los scripts se usan sobre todo en Linux y sus fallos propios (detección de herramientas, rutas, permisos) no los veía ningún gate. En Linux tarda unos 10 s (158 pruebas, sin build), frente a los 70–86 s de Windows.

El job `site-browser` («Webs en el navegador») prueba `apps/i18n` y `apps/ui` en Windows, repartido en tres partes (`matrix.shard`). Cada parte construye las dos webs, porque `markdown-editor.e2e.ts` lee la salida de ambas. La suite de UI es casi todo el tiempo y sus archivos se reparten con `--test-shard` de Node, que llega a su `test:e2e` por `MEEKO_E2E_FLAGS`; la de i18n va entera en la primera parte. Sin esa variable, como en `ci:local`, `test:e2e` ejecuta todos sus archivos. Medido en `main` antes del reparto (diciembre de 2026): 105 s de preparación, 105 s de builds, 72 s la suite de i18n y 455 s la de UI, unos 12 minutos en un solo job; con tres partes, la más larga queda en unos 7. Comprueba las propias webs: navegación, tema, idiomas, la guía de colores y lo que llevan sus builds. Los componentes de `@meekojs/ui` se prueban en su repositorio. La comparación de capturas de `/colors` sólo vale en Linux fuera de WSL y ahí se omite (`apps/ui/tests/helpers/visual-environment.ts`).

El job `web-quality` («Lighthouse de i18n») llama a `.github/workflows/web-quality.yml` y mide `/`, `/playground` y `/api` de `apps/i18n` cuando cambia algo de las webs (`sites`). No repite sus E2E, que van en `site-browser`.

## Calidad web en otros proyectos

`web-quality.yml` es reutilizable (`on: workflow_call`): cualquier proyecto Meeko, de cualquier cuenta y con pnpm, npm o Bun, lo llama para sus E2E y su Lighthouse. Sus entradas están descritas en el propio archivo. El proyecto declara `playwright-core` en sus dependencias, versiona su lockfile y añade un `lighthouserc.json` junto a su `package.json`:

```json
{
	"ci": {
		"extends": "node_modules/@meekojs/meeko/lighthouse.json",
		"collect": {
			"startServerCommand": "npm run preview",
			"startServerReadyPattern": "http://",
			"startServerReadyTimeout": 60000,
			"url": ["http://127.0.0.1:4173/"]
		},
		"assert": {},
		"upload": {}
	}
}
```

En local, tras el build: `npx --yes @lhci/cli@0.18.0 autorun`, con `CHROME_PATH` si no hay un Chrome instalado. Dentro de WSL, `chrome-launcher` deja en la carpeta una `C:\Users\…\lighthouse.*` por pasada: se pueden borrar. `extends` es una ruta relativa al archivo, no un nombre de paquete: en un monorepo con `node_modules` en la raíz es `../../node_modules/…`. `assert` y `upload` van aunque estén vacíos, porque `autorun` decide con el archivo del proyecto, sin mirar el extendido: sin ellos usa `lighthouse:recommended` o no guarda los informes. Para cambiar un umbral, el proyecto repite sólo esa aserción dentro de `assert.assertions`.

La base (`packages/meeko/lighthouse.json`) hace 5 pasadas y juzga la mediana. Bloquean el CLS (≤ 0,1, el límite «bueno» de Web Vitals) y las notas de accesibilidad, buenas prácticas y SEO (≥ 0,9, donde empieza el verde de Lighthouse). El LCP (≤ 2500 ms), el TBT (≤ 200 ms) y la nota de rendimiento (≥ 0,9) sólo avisan: dependen de la CPU del runner.

CI se ejecuta en los pull requests y en los pushes a `main`. Un nuevo commit cancela la verificación anterior del mismo PR o rama. Las etiquetas ejecutan sus workflows de publicación; no disparan otra copia de CI, y `publish.yml` tampoco se dispara en los PR (sólo con etiquetas y a mano): `ci.yml` es la única verificación de cada commit. Las publicaciones nunca se cancelan automáticamente y npm sigue esperando sus gates de runtimes, Redis, tarballs y todos los shards de `verify`.

## Qué corre en cada evento

- **`push` a `main`:** todos los jobs, sin filtros. Es la red de seguridad: cualquier hueco de los filtros de los PR (una dependencia entre paquetes que no se previó) se descubre sobre el árbol que se integra.
- **`pull_request`:** el job `changes` obtiene, con la API de GitHub y sin checkout, los archivos de la PR entera (no sólo del último commit) y publica una salida por grupo: `checks`, `core`, `web`, `prose`, `verify`, `sites`, `runtimes`, `performance` y `publish`. Cada job caro corre sólo si su salida es `true`. Un cambio en `.github/**`, `scripts/**`, `package.json`, `bun.lock`, `bunfig.toml`, `turbo.json` o la configuración raíz de lint, formato y TypeScript lo dispara todo. Los filtros de exclusión (`**` menos lo que se sabe que no afecta) pasan a ser de inclusión sólo donde la dependencia es clara; ante la duda, el job corre.
- **Sólo prosa** (`docs/**`, `*.md`, `LICENSE`): `core-tests` ejecuta únicamente las pruebas que leen esos archivos (las de la web pública, los paquetes documentales y el panel de documentación), sin navegadores ni empaquetado.
- **Sólo webs** (`apps/**`, `packages/docs/**`, `packages/docs-content/**`): el núcleo no las lee, así que `verify` y `core-browser` se omiten y `core-tests` ejecuta sólo las pruebas de las webs y de la documentación. `design:check` y `skill:check`, que sí las leen y forman parte de `verify`, corren entonces en `checks`. `site-browser` sigue activo si cambian `apps/ui`, `apps/i18n` o los paquetes documentales. `scripts/ci-workflow.test.ts` comprueba qué activa cada tipo de archivo.
- **`postgres-integration`:** las suites de `meeko-docs-content`, `meeko-dashboard` y `meeko-site` en Ubuntu con un PostgreSQL 17 de servicio. En PR corre con `web` (webs y paquetes documentales) o `runtimes` (el servidor del núcleo, cuyas piezas de PostgreSQL prueban esas suites). Los E2E van en `database-browser`.
- **`database-browser`:** en Ubuntu y con otro PostgreSQL 17, los E2E de la web pública y del dashboard y los dos de `apps/i18n` que usan la base. En PR corre con `web` o `sites` (el núcleo que las construye e hidrata). Va aparte de `postgres-integration` para no duplicar lo que tarda ese job. El dashboard e i18n prueban dos archivos a la vez; la web pública, uno, porque sus pruebas construyen y editan la misma carpeta.
- **`http-performance`** (sólo en PR que activan `performance`): `benchmark:http:base` construye el `main` con el que se integra la PR y mide ambos en rondas alternas en el mismo runner, porque las peticiones por segundo dependen de su CPU y no sirven contra una línea base de otra máquina. `main` se mide dos veces (`base` y `control`): la diferencia entre ambas es el ruido del runner. Informa en el resumen del job y no bloquea; cuando haya ejecuciones suficientes para conocer ese ruido, se hace obligatorio quitando `informational` de `requests/s` en `performance-budgets.json` y `continue-on-error` del paso.
- **`changelog`:** `scripts/changelog-check.ts` falla si un cambio añade líneas nuevas bajo una sección `## x.y.z — fecha` cuya etiqueta `vx.y.z` ya existe (reescribir una línea, por una errata o un enlace, no cuenta, ni copiar las notas que esa etiqueta ya lleva en su sección) o enlaces relativos a archivos que no existen: las páginas de la documentación se enlazan por su URL (`https://meekojs.com/docs/<página>`). Es un job de Ubuntu sin dependencias que forma parte del check `test`; compara con el primer padre del merge de prueba y trae las etiquetas `v*` sin su historia. En local, `node scripts/changelog-check.ts [--base <ref>]`. `--fix-links <archivo…>` sustituye de una vez los enlaces `../../docs/<página>.md` de un CHANGELOG por su URL pública; las páginas de `docs/reference/…` no tienen una URL deducible del archivo y quedan sin tocar.
- **`publish`:** los cambios globales (`.github/**`, `scripts/**`, `package.json`, etc.) activan `package-gates`, el ensayo de publicación: versiones de los dos paquetes, `bun run format:check`, los dos tarballs y `npm publish --dry-run`, sin repetir las pruebas de los demás jobs.

El filtrado vive dentro del workflow, nunca en `on.pull_request.paths`: un check obligatorio de un workflow que no arranca por sus rutas no se informa y deja la PR esperando para siempre. Los checks obligatorios de `main` son `test` y `redis-integration`: se ejecutan siempre e informan verde cuando sus jobs se omiten, y `test` falla si `changes` no termina en `success`, para que un filtro roto nunca deje pasar un PR en silencio. `test` reúne los jobs de pruebas, incluida la conformidad de `runtimes`; un job nuevo que deba bloquear la fusión se añade a sus `needs` y a su comprobación. En local, `bun run ci:local` ejecuta esos jobs y `bun run test:changed` sólo las pruebas asociadas a los archivos editados (`--list` muestra el plan, `--base <ref>` compara con una rama y `--no-build` omite el build); nunca lanza la suite completa ni los E2E.

## Cachés

- **Dependencias:** no se guardan entre ejecuciones. Bun las descarga antes de lo que tarda en restaurarse su caché. Su carpeta (`BUN_INSTALL_CACHE_DIR`) va en la unidad del repositorio, porque en los runners de Windows `C:` es mucho más lenta que `D:`. `setup-workspace` la pone en `RUNNER_TEMP`, y la instalación siempre usa `--frozen-lockfile`. Mediana de 4 a 10 jobs por opción (2026-12-25, #944):

  | Restaurar e instalar                | Windows | Linux |
  | ----------------------------------- | ------- | ----- |
  | Caché guardada, carpeta por defecto | 54 s    | 6,5 s |
  | Caché guardada, en `RUNNER_TEMP`    | 20 s    | —     |
  | Sin caché, carpeta por defecto      | 34 s    | 3,1 s |
  | Sin caché, en `RUNNER_TEMP`         | 10 s    | —     |

- **Build del workspace:** `.github/actions/build-workspace` utiliza `actions/cache/restore` y `save`. La clave incluye el árbol Git completo, la versión exacta de Bun, sistema y arquitectura. No hay coincidencias parciales. Se guardan `dist` y declaraciones generadas inmediatamente después de compilar, antes de que las pruebas puedan modificarlos. Main y una etiqueta con el mismo árbol pueden reutilizar ese build, sujeto al alcance de cachés de GitHub.
- **Turborepo (`.turbo`):** `setup-workspace` la restaura en todos los jobs (`actions/cache/restore`, con la clave del lockfile y los manifiestos y el SHA, y como respaldo la última del mismo lockfile) y `build-workspace` la guarda tras construir (`actions/cache/save`). Antes la guardaba el paso final de cualquier job: la reservaba el primero en terminar, que no construía (3 MB y «0 cached, 9 total» en todos los demás).
- **ESLint:** caché de resultados con comparación por contenido; el cambio de lockfile o configuración invalida su familia de claves.

Los resultados de las pruebas, las comprobaciones de consumidores y los bundles de aplicaciones no se reutilizan desde caché. La caché de compilación prepara los paquetes que consumen las fases `:prepared`; los comandos autónomos y los hooks `prepack` conservan sus builds. Los navegadores se instalan con Playwright, cuya documentación desaconseja su caché por el coste de restaurarla.

### Por qué no hay un job previo que construya y comparta `dist`

La caché exacta del build no acierta dentro de una misma ejecución: todos los jobs arrancan a la vez, ninguno la encuentra y cada uno ejecuta `bun run build:packages` (27–43 s; todos menos uno reciben «Unable to reserve cache» al guardar). Un job previo que construyera y publicara los paquetes ahorraría esos 27–43 s en cada uno de los jobs que construyen (unos 5–6 minutos de runner por ejecución), pero añadiría su propio coste (checkout, instalación y build, unos dos minutos) al camino crítico, que entonces eran los shards de navegador de UI (23–30 minutos en la ejecución medida). Cuesta más tiempo de espera del que ahorra, así que se mantiene la construcción en cada job. Lo que sí acierta es la reutilización entre ejecuciones: el árbol de una PR fusionada y el de `main` son el mismo y comparten la caché exacta, y la caché de Turborepo evita reconstruir los paquetes que no cambiaron.

## Preparación y builds compartidos

Después de `actions/checkout`, los jobs que usan el workspace invocan `.github/actions/setup-workspace`. Esta acción configura Bun y Node, instala con lockfile congelado y activa la caché de dependencias. `build: 'true'` añade el build con caché exacta. La publicación npm con OIDC conserva su preparación mínima, sin ejecutar esta acción.

Los comandos terminados en `:prepared` son fases internas que requieren el build previo. `bun run verify` prepara el workspace y después ejecuta `verify:prepared`; CI utiliza directamente la fase preparada tras `setup-workspace` con `build: 'true'`. Esto evita reconstruir el núcleo cuando la caché ya restauró un build válido. Los comandos autónomos conservan la preparación necesaria para ejecutarlos desde un clon limpio.

Turbo sigue el grafo de dependencias al ejecutar `bun run build`, `bun run build:packages`, `bun run build:apps` o `bun run build --filter=meeko-ui-site`. Los hooks `prepack` construyen cada paquete antes de empaquetarlo.

## Publicación y artefactos

Los humos de paquete (`bun run package:smoke` y `bun run package:workspace-smoke`) son scripts de Node que no necesitan PowerShell, y los `.ps1` homónimos son envoltorios por compatibilidad.

Los paquetes opcionales, las extensiones de VS Code y de Chrome y los plugins de ESLint y Prettier se empaquetan y publican desde sus propios repositorios.

## Webs documentales y soporte de pruebas

UI e i18n usan los defaults de `meeko-docs/site-config` y el middleware de `meeko-docs/health`. Cada aplicación conserva sus módulos, catálogos, navegación y opciones particulares, incluido el laboratorio árabe. Las declaraciones `defineApiRoute` y sus schemas permanecen en los archivos de cada app porque el generador de contratos los analiza directamente; los handlers ya proceden del módulo compartido.

`scripts/test-support/fixture.ts` crea consumidores temporales, escribe archivos dentro de su raíz y elimina enlaces antes de limpiar el directorio, incluso si la inicialización falla. `dev-server.ts` gestiona puertos HTTP/HMR distintos, espera el banner y una respuesta del proceso propio, conserva logs y cierra su árbol de procesos. Las pruebas de navegador de las webs reutilizan estas funciones. El límite de vida predeterminado del servidor es de 360 segundos para cubrir los E2E existentes de hasta 300 segundos; cada wrapper puede fijar el suyo.

Los helpers nuevos y sus tests se ejecutan directamente con Node 24 como TypeScript con sintaxis borrable. El runner del núcleo también es `run-tests.ts`; conserva el loader de los tests legacy que todavía usan imports sin extensión. CI comprueba los contratos de fixtures/procesos en Windows y Linux, y exige ambos resultados en el check agregado `test`.

## Medición

Después de integrar, comparar una ejecución inicial y otra con caché del mismo árbol. Revisar los hits de `Build workspace with exact cache`, los tiempos de cada shard, las colas de runners y la duración total. El paralelismo reduce la espera y puede aumentar los minutos facturados. El reparto de Node es por archivos, por lo que un archivo especialmente lento puede dominar un shard.

Referencia previa: el job `test` del run `41764885365` tardó 80,4 minutos, incluyendo 25,2 de `verify`, 24 de UI E2E y 10 de tipos. Estas cifras describen el flujo anterior; el nuevo tiempo debe medirse en GitHub Actions.

La [primera medición del CI separado y con cachés](https://github.com/meekojs/meeko/actions/runs/41789210691) completó los 17 jobs en 23 min 37 s, incluidos 32 s iniciales en cola, frente a los 80 min 27 s del [run anterior](https://github.com/meekojs/meeko/actions/runs/41764885365): una reducción observada del 70,6 %. Es una ejecución de esa fase; los cambios posteriores de reutilización y sus nuevos checks necesitan su propia validación en CI.

En diciembre de 2026, con tres shards de cada tipo y `core-tests` en un solo job, la CI completa de `main` tardaba entre 18 y 22 minutos: los shards de UI, 16–22; `core-tests`, 19, y `verify`, 8–15. Las pruebas de UI suman unos 47 minutos de runner, así que el reparto manda: con cinco shards son unos 9 minutos de pruebas en cada uno, más uno de preparación. `core-tests` se partió por la mitad, porque pruebas de paquetes y navegadores no comparten nada, y `verify` pasó a cuatro shards. Las pruebas de los componentes salieron después de esta CI con `@meekojs/ui`: quedan las de las propias webs, en un solo job por medir.

Línea base del build de imágenes (`images.yml`): la [primera ejecución](https://github.com/meekojs/meeko/actions/runs/48477565847) construyó los cinco targets de `deploy/Dockerfile` en 166 s (3 min de job) en `ubuntu-24.04`, sin caché previa: `meeko` 65 s, con la etapa `workspace` completa; `ui` 56 s, `i18n` 15 s, `content` 10 s y `dashboard` 20 s, con `workspace` reutilizada. No incluye publicar ni descargar las imágenes, que es lo siguiente por medir antes de mover el despliegue.

Fuentes: [cachés de GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching), [sharding de Node](https://nodejs.org/docs/latest-v24.x/api/cli.html#--test-shard), [Playwright en CI](https://playwright.dev/docs/ci#caching-browsers).
