import { screenMatcher } from 'meeko-docs/screens'

/**
 * Si una ruta es de una de las pantallas enteras de `app/pages/demo`, en cualquier idioma. Se muestran solas: sin el
 * Shell de la documentación, fuera de los buscadores y de las métricas. La carpeta es la de `docs.screens` en
 * `meeko.config.ts`.
 */
export const isScreenPath = screenMatcher('demo')
