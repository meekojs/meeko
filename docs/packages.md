# Paquetes del workspace

`@meekojs/meeko` conserva compilador, señales, SSR, hidratación, framework, routing y adaptadores. Las funciones opcionales tienen paquetes propios, cada uno en su repositorio, con una dependencia par hacia el núcleo:

- `meekojs/ui`: `@meekojs/ui`, controles visuales y módulo de estilos.
- `meekojs/i18n`: `@meekojs/i18n`, catálogos, runtime y módulo de traducción.
- `meekojs/icon`: `@meekojs/icon`, iconos de Iconify y SVG propios con `<UIIcon>`, resueltos al compilar y tipados. Las colecciones (`@iconify-json/<colección>`) son dependencias del proyecto que lo usa.

Las herramientas viven también en repositorios propios y consumen el núcleo por sus subrutas públicas (`@meekojs/meeko/eslint`, `/prettier`, `/vscode` y `/devtools`, más `/grammar` y `/package.json` para la extensión): `meekojs/eslint-plugin` (`@meekojs/eslint-plugin`), `meekojs/prettier-plugin` (`@meekojs/prettier-plugin`), `meekojs/vscode` (la extensión de VS Code) y `meekojs/devtools` (la extensión de Chrome). Este workspace usa las versiones publicadas de los plugins para su lint y su formato.

Desde la raíz, `bun run build` construye los paquetes en orden de dependencias y `bun run check` comprueba sus tipos. Los tres paquetes compartieron el número de versión del núcleo de `1.8.0`, la primera publicada, a `2.7.0`; desde entonces cada uno se publica desde su repositorio con su propio ciclo. Todos declaran `@meekojs/meeko` `>=2 <3` en `peerDependencies`.

## Entradas de compatibilidad del núcleo

Las entradas `@meekojs/meeko/i18n`, `/i18n/module` y `/prettier` conservan sus implementaciones anteriores para aplicaciones existentes. Los nuevos paquetes son la ubicación para nuevas funciones. Esta compatibilidad transitoria evita una dependencia de runtime del núcleo hacia los paquetes opcionales; se retirará con una migración explícita en una versión major.

`MeekoSelect`, `MeekoPopover` y `MeekoThemeToggle` se retiraron en 2.0: usarlos es el error `MEEK121`. `@meekojs/ui` tiene `UICombobox`, `UIPopover` y `UIThemeToggle` con el mismo contrato y marcado. `UISelect` es otro componente, para elegir una sola opción sin búsqueda (un `<select>` nativo en UI 1.x; la misma lista propia desde UI 2.0), al que sólo puede pasar un `<MeekoSelect>` sin `multiple`, `searchable`, `filter` ni `max`. Activa el módulo `@meekojs/ui`; el sistema de temas y `useThemeToggle()` permanecen en core. Véase [Migración a 1.8](https://meekojs.com/docs/migration-1.8).

## API de herramientas y tipos de módulos

Las herramientas consumen `@meekojs/meeko/parse` y `/compiler`, sin importar rutas privadas de `dist`. El parser público expone las secciones SFC y la estructura de plantilla que comparten compilador y herramientas.

Un módulo puede llamar `meeko.addTypeTemplate('messages.d.ts', contents)`. Meeko escribe la declaración en un directorio propio bajo `.meeko/types/modules`, la incluye en sus comprobaciones (también en la de `meeko.config.ts`, desde 1.8) y la elimina al desactivar el módulo. No sustituye archivos ajenos ni sigue enlaces fuera del proyecto.

Si el `setup` lee otros archivos para generar esa declaración (los catálogos de `@meekojs/i18n`, por ejemplo), desde 1.15 los declara con `meeko.addWatchFile(file)`: una ruta, una URL `file:` o una lista, relativa a `rootDir`, de archivos o carpetas. Cuando uno cambia, se crea o se borra con `meeko dev` en marcha, dev vuelve a ejecutar los módulos, reescribe `.meeko/types/modules` (el editor ve las claves nuevas sin reiniciar dev) y reconstruye la aplicación antes de recargar la página; los cambios seguidos se agrupan en una sola pasada. Si el `setup` falla, por ejemplo con un JSON a medio escribir, dev informa del error, sigue con la aplicación anterior y lo reintenta en el siguiente guardado. No acepta globs ni una carpeta que contenga el proyecto, para no recorrer `node_modules` ni el disco. Los plugins de Vite del módulo siguen siendo los del arranque, así que deben leer el archivo en `load` y no en `setup`. `meeko check` y `meeko build` ignoran la lista: ya ejecutan los módulos con los archivos del momento.

El servidor de lenguaje es el bin `meeko-language-server` del núcleo; la extensión de VS Code, en su propio repositorio, lo lanza y refleja su comportamiento con la subruta `@meekojs/meeko/vscode`.

## Configuración ESLint del consumidor

El consumidor usa `eslint.config.ts` y el helper tipado del plugin:

```ts
import { defineEslint } from '@meekojs/eslint-plugin'

export default defineEslint({
	unusedImports: true,
	rules: {
		'meeko/button-has-type': 'error',
		'unused-imports/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
	},
})
```

El helper incluye las bases de JavaScript, TypeScript y Meeko. Instala `eslint`, `jiti` y `@meekojs/eslint-plugin` como dependencias de desarrollo; `jiti` permite que ESLint cargue la configuración TypeScript. El plugin incluye `@eslint/js` y la API TypeScript 6 que necesita TypeScript-ESLint. La aplicación puede seguir comprobándose con TypeScript 7.

Sin la opción `perfectionist`, el helper ordena sólo los imports, en orden natural y con avisos; `true` ordena también objetos, tipos y demás, y `false` no ordena nada. `unusedImports` es opcional y está desactivada por defecto; la demo la declara para detectar imports sin usar. Sus dependencias se incluyen en el plugin; el consumidor no necesita importarlas en su configuración. Consulta la [guía de ESLint](https://meekojs.com/docs/eslint).
