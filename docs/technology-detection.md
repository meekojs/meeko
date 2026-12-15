# Registro en detectores de tecnología

Qué señales emite una aplicación Meeko, qué pide cada detector y qué falta para registrarse. La opción y su comportamiento están en el JSDoc de `poweredBy` (`packages/meeko/src/modules/define-meeko-config.ts`).

El 2026-12-15 se enviaron BuiltWith (formulario) y WhatWeb ([urbanadventurer/WhatWeb#443](https://github.com/urbanadventurer/WhatWeb/pull/443)); falta su respuesta. Para el resto, abrir una PR en un repositorio ajeno o rellenar un formulario necesita la autorización de Diego. Las reglas de terceros no entran en el código del framework. Requisitos comprobados el 2026-12-14.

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
- **Logo:** `assets/brand/meeko-logo.svg`, cuadrado y legible a 32 px

## Wappalyzer, HTTP Archive y los forks abiertos

El código de Wappalyzer es cerrado. El formato abierto sigue vivo en dos forks, de los que se nutren otros detectores:

- [HTTPArchive/wappalyzer](https://github.com/HTTPArchive/wappalyzer): HTTP Archive y `wappalyzergo`.
- [enthec/webappanalyzer](https://github.com/enthec/webappanalyzer): WebTech y `wappalyzergo`.

La misma entrada sirve para los dos y pasa sus validadores (`npm run lint` y `npm run validate`; `scripts/check.py`, que avisa de que el patrón de `dom` no lleva la marca completa). Va en `src/technologies/m.json`, con `src/images/icons/MeekoJS.svg`:

```json
"MeekoJS": {
  "cats": [12, 18],
  "description": "MeekoJS is an open-source TypeScript web framework with typed single-file components, signals, server-side rendering, hydration and static generation.",
  "dom": ["script#meeko-payload"],
  "headers": { "X-Powered-By": "^MeekoJS$" },
  "icon": "MeekoJS.svg",
  "meta": { "generator": "^MeekoJS$" },
  "oss": true,
  "website": "https://meekojs.com"
}
```

## WhatWeb

Plugin para `plugins/meekojs.rb` de [urbanadventurer/WhatWeb](https://github.com/urbanadventurer/WhatWeb). Probado con WhatWeb el 2026-12-14: reconoce meekojs.com y ui.meekojs.com, y no example.com.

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

| Plataforma            | Cómo se propone                                                                                                                        | Qué pide                                                                                                                                                         | Estado                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| enthec/webappanalyzer | PR                                                                                                                                     | Diez o más webs que lo usen, icono, `scripts/fix_order.py` y `scripts/check.py`. Cierra las PR hechas con IA que no enlazan la fuente de cada patrón             | Faltan las webs          |
| HTTP Archive          | PR ([CONTRIBUTING](https://github.com/HTTPArchive/wappalyzer/blob/main/CONTRIBUTING.md))                                               | «Only widely used technologies»: diez enlaces, o 1.000 estrellas, o prueba equivalente. Hasta cinco webs de prueba en la PR, icono cuadrado y `npm run validate` | Falta adopción           |
| Wappalyzer            | [Formulario](https://www.wappalyzer.com/technologies/suggest)                                                                          | Nombre, categoría, descripción de hasta 250 caracteres, web e icono SVG o PNG. Al menos 1.000 usuarios                                                           | Falta adopción           |
| BuiltWith             | [Formulario](https://builtwith.com/suggest) ([ayuda](https://kb.builtwith.com/general-questions/how-to-add-a-technology-to-builtwith)) | Webs de ejemplo y cómo se detecta. Nombre, web, descripción de hasta 255 caracteres y webs de ejemplo, tras un captcha                                           | Enviada el 2026-12-15    |
| WhatWeb               | PR a `master`                                                                                                                          | Sin requisito de adopción publicado. El último plugin se fusionó en octubre de 2025                                                                              | PR abierta el 2026-12-15 |
| WebTech               | Ninguna: descarga la base de enthec                                                                                                    | Estar en enthec/webappanalyzer                                                                                                                                   | Depende de enthec        |

## Orden recomendado

Las webs de Meeko emiten las señales desde el 2026-12-14.

1. Seguir la PR de WhatWeb y comprobar si BuiltWith reconoce las webs.
2. Con diez webs públicas, la PR a enthec.
3. Con una adopción mayor, HTTP Archive y Wappalyzer.
