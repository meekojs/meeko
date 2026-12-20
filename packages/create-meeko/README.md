# create-meeko

Crea una aplicación full-stack de [Meeko](https://meekojs.com): rutas en `app/pages`, SSR, señales y servidor de Node, listos para `dev`, `check`, `build` y `start`.

```sh
pnpm create meeko mi-app
npm create meeko@latest mi-app
bun create meeko mi-app
yarn create meeko mi-app
```

Necesitas Node.js 24 o posterior. Sin directorio, la orden lo pregunta (por defecto `meeko-app`). El directorio puede no existir, estar vacío o tener sólo `package.json`, lockfiles, `node_modules`, `.npmrc` o `.git`; nunca se sobrescribe un archivo tuyo.

Al terminar indica los siguientes pasos con el gestor que la lanzó:

```sh
cd mi-app
pnpm install
pnpm run dev
```

## Opciones

| Opción            | Qué hace                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `--deploy docker` | Añade el `Dockerfile`, `.dockerignore`, el workflow de CI y la ruta `/healthz` para desplegar con Docker. |
| `-h`, `--help`    | Muestra la ayuda.                                                                                         |
| `-v`, `--version` | Muestra la versión.                                                                                       |

Con npm, las opciones van después de `--`: `npm create meeko@latest mi-app -- --deploy docker`.

El proyecto es el mismo que crea `meeko init-framework` y fija `@meekojs/meeko` en la versión de `create-meeko`. El paquete no tiene dependencias: la plantilla va incluida y se descarga en un instante.

## Licencia

MIT
