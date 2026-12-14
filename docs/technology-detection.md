# Registro en detectores de tecnología

Qué señales emite una aplicación Meeko, qué pide cada detector y qué falta para registrarse. La opción y su comportamiento están en el JSDoc de `poweredBy` (`packages/meeko/src/modules/define-meeko-config.ts`).

Nada de esto se ha enviado: abrir una PR en un repositorio ajeno o rellenar un formulario necesita la autorización de Diego. Las reglas de terceros no entran en el código del framework. Requisitos comprobados el 2026-12-14.

## Señales

| Señal                                            | Dónde                                                                                           | Con `poweredBy: false` |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------- |
| `X-Powered-By: MeekoJS`                          | Respuestas de la aplicación, no los archivos estáticos; en `static`, según `server.headerFiles` | No                     |
| `<meta name="generator" content="MeekoJS">`      | Todos los documentos                                                                            | No                     |
| `<script id="meeko-payload">`                    | Documentos que hidratan                                                                         | Sí                     |
| Rutas `/_meeko/…` (RPC, sesión, Socket, errores) | Peticiones del navegador, sólo si la aplicación usa esas funciones                              | Sí                     |

Decisiones:

- Los scripts y estilos siguen en `/assets/`. Moverlos a `/_meeko/` sólo serviría para detectarlos y rompería cachés, reglas de CDN y CSP de las aplicaciones existentes.
- No hay variable global: el runtime es ESM sin globales en producción y `#meeko-payload` ya es una huella estable.
- Ninguna señal lleva la versión.

## Ficha

- **Nombre:** MeekoJS
- **Categorías:** JavaScript frameworks (12) y Web frameworks (18)
- **Descripción:** MeekoJS is an open-source TypeScript web framework with typed single-file components, signals, server-side rendering, hydration and static generation.
- **Web:** https://meekojs.com
- **Repositorio:** https://github.com/meekojs/meeko
- **Paquete:** `@meekojs/meeko`
- **Logo:** falta en SVG. `assets/brand/` sólo tiene el PNG.

## Wappalyzer, HTTP Archive y los forks abiertos

El código de Wappalyzer es cerrado. El formato abierto sigue vivo en dos forks, de los que se nutren otros detectores:

- [HTTPArchive/wappalyzer](https://github.com/HTTPArchive/wappalyzer): HTTP Archive y `wappalyzergo`.
- [enthec/webappanalyzer](https://github.com/enthec/webappanalyzer): WebTech y `wappalyzergo`.

La misma entrada sirve para los dos, en `src/technologies/m.json`, con `src/images/icons/MeekoJS.svg`:

```json
"MeekoJS": {
  "cats": [12, 18],
  "description": "MeekoJS is an open-source TypeScript web framework with typed single-file components, signals, server-side rendering, hydration and static generation.",
  "dom": "script#meeko-payload",
  "headers": { "X-Powered-By": "^MeekoJS$" },
  "icon": "MeekoJS.svg",
  "meta": { "generator": "^MeekoJS$" },
  "oss": true,
  "website": "https://meekojs.com"
}
```

## WhatWeb

Plugin para `plugins/meekojs.rb` de [urbanadventurer/WhatWeb](https://github.com/urbanadventurer/WhatWeb). Sin ejecutar todavía contra WhatWeb:

```ruby
Plugin.define do
  name "MeekoJS"
  authors ["Diego Otayza"]
  version "0.1"
  description "MeekoJS is an open-source TypeScript web framework with server-side rendering, hydration and static generation."
  website "https://meekojs.com"

  matches [
    { :name => "X-Powered-By header", :search => "headers[x-powered-by]", :regexp => /^MeekoJS$/ },
    { :name => "Meta generator", :regexp => /<meta name="generator" content="MeekoJS">/i },
    { :name => "Hydration payload", :regexp => /<script[^>]+id="meeko-payload"/ },
  ]
end
```

## Requisitos por plataforma

| Plataforma            | Cómo se propone                                                                                                                        | Qué pide                                                                                                                                                         | Estado                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| enthec/webappanalyzer | PR                                                                                                                                     | Diez o más webs que lo usen, icono, `scripts/fix_order.py` y `scripts/check.py`. Cierra las PR hechas con IA que no enlazan la fuente de cada patrón             | Faltan las webs y el SVG             |
| HTTP Archive          | PR ([CONTRIBUTING](https://github.com/HTTPArchive/wappalyzer/blob/main/CONTRIBUTING.md))                                               | «Only widely used technologies»: diez enlaces, o 1.000 estrellas, o prueba equivalente. Hasta cinco webs de prueba en la PR, icono cuadrado y `npm run validate` | Falta adopción y el SVG              |
| Wappalyzer            | [Formulario](https://www.wappalyzer.com/technologies/suggest)                                                                          | Nombre, categoría, descripción de hasta 250 caracteres, web e icono SVG o PNG. Al menos 1.000 usuarios                                                           | Falta adopción                       |
| BuiltWith             | [Formulario](https://builtwith.com/suggest) ([ayuda](https://kb.builtwith.com/general-questions/how-to-add-a-technology-to-builtwith)) | Webs de ejemplo y cómo se detecta. No se vieron los campos exactos: la página bloquea la lectura automática                                                      | Se puede enviar con las webs propias |
| WhatWeb               | PR a `master`                                                                                                                          | Sin requisito de adopción publicado. El último plugin se fusionó en octubre de 2025                                                                              | Falta probar el plugin               |
| WebTech               | Ninguna: descarga la base de enthec                                                                                                    | Estar en enthec/webappanalyzer                                                                                                                                   | Depende de enthec                    |

## Orden recomendado

1. Publicar la 2.1.0 y desplegar con ella las webs de Meeko: hasta entonces no hay ninguna web pública con las señales.
2. Preparar el logo en SVG.
3. Enviar BuiltWith y WhatWeb, que no piden un mínimo de usuarios.
4. Con diez webs públicas, la PR a enthec. Con una adopción mayor, HTTP Archive y Wappalyzer.
