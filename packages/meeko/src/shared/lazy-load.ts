/**
 * Cuándo monta el navegador un componente con `load:lazy`: `mount` (sin valor) en cuanto se
 * hidrata o se monta su padre, `idle` cuando el navegador queda libre, `visible` cuando el elemento
 * que contiene su hueco entra en la ventana e `interaction` con la primera interacción dentro de
 * ese elemento.
 *
 * @since 1.14.0
 */
export type LazyLoadMode = 'mount' | 'idle' | 'visible' | 'interaction'
