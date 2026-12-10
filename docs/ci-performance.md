# Tiempos de CI y publicación

La verificación se reparte entre tipos/lint, pruebas y consumidores, tres shards del núcleo y tres shards de navegador de UI. El check `test` espera todos esos grupos (`changes`, `core-tests`, `checks`, `test-support`, `verify` y `ui-browser`) y falla si alguno falla o se cancela; un grupo omitido cuenta como éxito. Cada shard tiene un runner propio; dentro de él los archivos siguen ejecutándose en serie para evitar conflictos entre fixtures.

`MEEKO_TEST_SHARD=1/3` selecciona un tercio de los archivos del núcleo mediante `--test-shard` de Node. Sin esa variable, `pnpm test` ejecuta la suite completa. Todos los grupos de `verify` ejecutan también sus comprobaciones de ejemplos, tipos y DevTools.

Los shards de navegador de UI no usan `--test-shard`, que reparte por posición alfabética: `node scripts/ui-browser-shards.mjs <índice>/3` reparte los `*.e2e.mjs` de `packages/ui/tests` y `packages/icon/tests` por duración, con los segundos por archivo de `scripts/ui-browser-weights.json` (media de dos ejecuciones de CI en Windows). Un archivo sin peso cuenta como la mediana, así que una prueba nueva no exige tocar los pesos; conviene actualizarlos cuando un shard vuelva a destacar. `--list` imprime los archivos de un shard sin ejecutarlos.

CI se ejecuta en los pull requests y en los pushes a `main`. Un nuevo commit cancela la verificación anterior del mismo PR o rama. Las etiquetas ejecutan sus workflows de publicación; no disparan otra copia de CI, y `publish.yml` tampoco se dispara en los PR (sólo con etiquetas y a mano): `ci.yml` es la única verificación de cada commit. Las publicaciones nunca se cancelan automáticamente y npm sigue esperando sus gates de runtimes, Redis, VS Code, tarballs y todos los shards de `verify`.

## Qué corre en cada evento

- **`push` a `main`:** todos los jobs, sin filtros. Es la red de seguridad: cualquier hueco de los filtros de los PR (una dependencia entre paquetes que no se previó) se descubre sobre el árbol que se integra.
- **`pull_request`:** el job `changes` obtiene, con la API de GitHub y sin checkout, los archivos de la PR entera (no sólo del último commit) y publica una salida por grupo: `checks`, `core`, `prose`, `verify`, `ui_browser`, `runtimes`, `vscode`, `performance` y `publish`. Cada job caro corre sólo si su salida es `true`. Un cambio en `.github/**`, `scripts/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json` o la configuración raíz de lint, formato y TypeScript lo dispara todo. Los filtros de exclusión (`**` menos lo que se sabe que no afecta) pasan a ser de inclusión sólo donde la dependencia es clara; ante la duda, el job corre.
- **Sólo prosa** (`docs/**`, `*.md`, `LICENSE`): `core-tests` ejecuta únicamente las pruebas que leen esos archivos (las de la web pública, los paquetes documentales y el panel de documentación), sin navegadores ni empaquetado.
- **`publish`:** los cambios en `packages/devtools/package-zip.ps1` y en `packages/vscode/package-vsix.*` (además de los globales) activan `package-gates`, el ensayo de publicación: versiones de los seis paquetes, `pnpm format:check`, los seis tarballs, `npm publish --dry-run`, los seis VSIX y el ZIP de DevTools, sin repetir las pruebas de los demás jobs.

El filtrado vive dentro del workflow, nunca en `on.pull_request.paths`: un check obligatorio de un workflow que no arranca por sus rutas no se informa y deja la PR esperando para siempre. Los checks obligatorios de `main` son `test` y `redis-integration`: se ejecutan siempre e informan verde cuando sus jobs se omiten, y `test` falla si `changes` no termina en `success`, para que un filtro roto nunca deje pasar un PR en silencio. En local, `pnpm ci:local` ejecuta esos jobs y `pnpm test:changed` sólo las pruebas asociadas a los archivos editados (`--list` muestra el plan, `--base <ref>` compara con una rama y `--no-build` omite el build); nunca lanza la suite completa ni los E2E.

## Cachés

- **Dependencias pnpm:** `actions/setup-node`, con `pnpm-lock.yaml` como clave; la instalación siempre usa `--frozen-lockfile`.
- **Build del workspace:** `.github/actions/build-workspace` utiliza `actions/cache/restore` y `save`. La clave incluye el árbol Git completo, la versión exacta de Node, sistema y arquitectura. No hay coincidencias parciales. Se guardan `dist` y declaraciones generadas inmediatamente después de compilar, antes de que las pruebas puedan modificarlos. Main y una etiqueta con el mismo árbol pueden reutilizar ese build, sujeto al alcance de cachés de GitHub.
- **ESLint:** caché de resultados con comparación por contenido; el cambio de lockfile o configuración invalida su familia de claves.
- **Descargas npm:** `.github/actions/cache-npm` exporta `NPM_CONFIG_CACHE` a un directorio propio de `RUNNER_TEMP` y conserva únicamente su `_cacache`, usado por el empaquetado aislado de VSIX. Así los comandos ejecutados desde carpetas temporales usan la misma ruta que restaura y guarda la acción. No guarda `.npmrc`, tokens ni `node_modules`.

Los resultados de las pruebas, las comprobaciones de consumidores y los bundles de aplicaciones no se reutilizan desde caché. La caché de compilación prepara los paquetes que consumen las fases `:prepared`; los comandos autónomos y los hooks `prepack` conservan sus builds. Los navegadores se instalan con Playwright, cuya documentación desaconseja su caché por el coste de restaurarla.

Los seis VSIX comparten una comprobación de tipos y un build por job. Cada variante conserva su instalación aislada de dependencias, la comprobación del binario nativo y sus permisos. `-SkipBuild` se usa únicamente tras ese build común; la invocación normal del script sigue comprobando y compilando.

## Preparación y builds compartidos

Después de `actions/checkout`, los jobs que usan el workspace invocan `.github/actions/setup-workspace`. Esta acción configura Node y pnpm, instala con lockfile congelado y activa la caché de dependencias. `build: 'true'` añade el build con caché exacta y `npm-cache: 'true'` añade las descargas npm de los VSIX. La publicación npm con OIDC conserva su preparación mínima, sin ejecutar esta acción.

Los comandos terminados en `:prepared` son fases internas que requieren el build previo. `pnpm verify` prepara el workspace y después ejecuta `verify:prepared`; CI utiliza directamente la fase preparada tras `setup-workspace` con `build: 'true'`. Esto evita reconstruir el núcleo cuando la caché ya restauró un build válido. Los comandos autónomos conservan la preparación necesaria para ejecutarlos desde un clon limpio.

Turbo sigue el grafo de dependencias al ejecutar `pnpm build`, `pnpm build:packages`, `pnpm build:apps` o `pnpm build --filter=meeko-ui-site`. Los hooks `prepack` construyen cada paquete antes de empaquetarlo.

## Publicación y artefactos

Los humos de paquete (`pnpm package:smoke` y `pnpm package:workspace-smoke`) y el host aislado de VS Code (`test:host:isolated` y `test:host:untrusted`) son scripts de Node que no necesitan PowerShell, y los `.ps1` homónimos son envoltorios por compatibilidad. En Linux, el host de VS Code necesita `xvfb-run -a`.

`scripts/package-vsix-matrix.ps1` comprueba la versión, valida y compila la extensión una vez y reutiliza `packages/vscode/package-vsix.ps1` para cada destino. Los destinos se declaran en `scripts/vsix-targets.ps1`. Los workflows de npm y de VS Code consumen esta misma preparación.

`scripts/release-assets.ps1` centraliza el inventario de archivos y versiones, rechaza faltantes y extras, y escribe o verifica `SHA256SUMS.txt`. La release de GitHub verifica de nuevo los hashes justo antes de subir los archivos. Las publicaciones en Marketplace y Open VSX validan el inventario de VSIX antes de usar sus herramientas propias.

## Webs documentales y soporte de pruebas

UI e i18n usan los defaults de `meeko-docs/site-config` y el middleware de `meeko-docs/health`. Cada aplicación conserva sus módulos, catálogos, navegación y opciones particulares, incluido el laboratorio árabe. Las declaraciones `defineApiRoute` y sus schemas permanecen en los archivos de cada app porque el generador de contratos los analiza directamente; los handlers ya proceden del módulo compartido.

`scripts/test-support/fixture.ts` crea consumidores temporales, escribe archivos dentro de su raíz y elimina enlaces antes de limpiar el directorio, incluso si la inicialización falla. `dev-server.ts` gestiona puertos HTTP/HMR distintos, espera el banner y una respuesta del proceso propio, conserva logs y cierra su árbol de procesos. Los helpers de UI y las pruebas consumidoras de icon e i18n reutilizan estas funciones. El límite de vida predeterminado del servidor es de 360 segundos para cubrir los E2E existentes de hasta 300 segundos; cada wrapper puede fijar el suyo.

Los helpers nuevos y sus tests se ejecutan directamente con Node 24 como TypeScript con sintaxis borrable. El runner del núcleo también es `run-tests.ts`; conserva el loader de los tests legacy que todavía usan imports sin extensión. CI comprueba los contratos de fixtures/procesos y artefactos en Windows y Linux, y exige ambos resultados en el check agregado `test`.

## Medición

Después de integrar, comparar una ejecución inicial y otra con caché del mismo árbol. Revisar los hits de `Build workspace with exact cache`, los tiempos de cada shard, las colas de runners y la duración total. El paralelismo reduce la espera y puede aumentar los minutos facturados. El reparto de Node es por archivos, por lo que un archivo especialmente lento puede dominar un shard.

Referencia previa: el job `test` del run `41764885365` tardó 80,4 minutos, incluyendo 25,2 de `verify`, 24 de UI E2E y 10 de tipos. Estas cifras describen el flujo anterior; el nuevo tiempo debe medirse en GitHub Actions. El plazo de verificación y visibilidad de Microsoft Marketplace permanece fuera del control de las cachés locales.

La [primera medición del CI separado y con cachés](https://github.com/meekojs/meeko/actions/runs/41789210691) completó los 17 jobs en 23 min 37 s, incluidos 32 s iniciales en cola, frente a los 80 min 27 s del [run anterior](https://github.com/meekojs/meeko/actions/runs/41764885365): una reducción observada del 70,6 %. Es una ejecución de esa fase; los cambios posteriores de reutilización y sus nuevos checks necesitan su propia validación en CI.

Línea base del build de imágenes (`images.yml`): la [primera ejecución](https://github.com/meekojs/meeko/actions/runs/48477565847) construyó los cinco targets de `deploy/Dockerfile` en 166 s (3 min de job) en `ubuntu-24.04`, sin caché previa: `meeko` 65 s, con la etapa `workspace` completa; `ui` 56 s, `i18n` 15 s, `content` 10 s y `dashboard` 20 s, con `workspace` reutilizada. No incluye publicar ni descargar las imágenes, que es lo siguiente por medir antes de mover el despliegue.

Fuentes: [cachés de GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching), [sharding de Node](https://nodejs.org/docs/latest-v24.x/api/cli.html#--test-shard), [Playwright en CI](https://playwright.dev/docs/ci#caching-browsers).
