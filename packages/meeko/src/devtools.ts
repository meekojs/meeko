/**
 * Contrato serializable entre el runtime de Meeko y la extensión de navegador Meeko DevTools: lo que
 * el hook `__MEEKO_DEVTOOLS__` de la página expone y los mensajes que intercambian. Sólo tipos.
 */
export type * from './core/devtools-protocol'
