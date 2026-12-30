# create-meeko

Crea una aplicación full-stack de [Meeko](https://meekojs.com): rutas en `app/pages`, SSR, señales, una API de ejemplo y su prueba, listas para `dev`, `check`, `test`, `build` y `start`.

```sh
pnpm create meeko mi-app
npm create meeko@latest mi-app
bun create meeko mi-app
yarn create meeko mi-app
```

Necesitas Node.js 24 o posterior. En un terminal interactivo, la orden pregunta lo que no digan las opciones: el directorio (por defecto `meeko-app`) y si añade componentes, idiomas y Docker (por defecto, no). Sin terminal, o sin marcar nada, crea la base. El directorio puede no existir, estar vacío o tener sólo `package.json`, lockfiles, `node_modules`, `.npmrc` o `.git`; nunca se sobrescribe un archivo tuyo.

Al terminar indica los siguientes pasos con el gestor que la lanzó:

```sh
cd mi-app
pnpm install
pnpm run dev
```

## Qué crea

```text
mi-app/
├── app/
│   ├── app.meeko                 título, descripción e icono de todas las páginas
│   ├── error.meeko               página del 404 y de los errores
│   ├── components/Counter.meeko
│   ├── layouts/default.meeko
│   ├── pages/index.meeko
│   └── styles/main.css           estilos globales, claro y oscuro
├── server/
│   ├── api/hello.get.ts          GET /api/hello
│   └── runtime.ts                sin sesiones: arranca en producción sin configurar nada
├── shared/types/hello.ts         el tipo que comparten la API y la página
├── tests/hello.test.ts
├── public/favicon.svg
├── .github/                      Dependabot y auditoría de dependencias
├── AGENTS.md                     guía para agentes de código
├── README.md
├── meeko.config.ts
├── package.json
└── tsconfig.json
```

Con `--ui`, las pantallas usan los componentes de [`@meekojs/ui`](https://ui.meekojs.com), con tema claro y oscuro. Con `--i18n`, la aplicación está en inglés y, bajo `/es`, en español, con sus textos en `app/locales/` y [`@meekojs/i18n`](https://i18n.meekojs.com).

El README, el workflow y `packageManager` salen para el gestor que lanza la orden. Con pnpm y con Bun, `pnpm-workspace.yaml` o `bunfig.toml` hacen que esperen 3 días antes de instalar una versión nueva.

## Opciones

| Opción            | Qué hace                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `--ui`            | Construye las pantallas con `@meekojs/ui`.                                                                |
| `--i18n`          | Sirve la aplicación en inglés y español con `@meekojs/i18n`.                                              |
| `--deploy docker` | Añade el `Dockerfile`, `.dockerignore`, el workflow de CI y la ruta `/healthz` para desplegar con Docker. |
| `-y`, `--yes`     | No pregunta nada: lo que no digan las opciones queda por defecto.                                         |
| `-h`, `--help`    | Muestra la ayuda.                                                                                         |
| `-v`, `--version` | Muestra la versión.                                                                                       |

Con npm, las opciones van después de `--`: `npm create meeko@latest mi-app -- --ui --i18n`.

La base es la misma que crea `meeko init-framework` y fija `@meekojs/meeko` en la versión de `create-meeko`. El paquete no tiene dependencias: la plantilla va incluida y se descarga en un instante.

## Licencia

MIT
