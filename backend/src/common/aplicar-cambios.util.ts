/**
 * Copia los campos de un DTO sobre una entidad cargada con sus relaciones.
 *
 * Al guardar, TypeORM toma la FK de la relación cargada (p. ej. `tarea.accion`)
 * y no de la columna (`tarea.id_accion`), así que un
 * `Object.assign(tarea, { id_accion: 2 })` se ignoraba en silencio.
 * Por cada FK que trae el DTO se descarta la relación cargada, de modo que
 * se persiste el valor nuevo de la columna.
 *
 * @param relaciones mapa `columna FK → propiedad de la relación`,
 *   p. ej. `{ id_accion: 'accion', id_actividad: 'actividad' }`.
 */
export function aplicarCambios<T extends object>(
  entidad: T,
  cambios: object,
  relaciones: Partial<Record<keyof T & string, keyof T & string>> = {},
): T {
  const datos = cambios as Record<string, unknown>;
  const destino = entidad as Record<string, unknown>;
  for (const [fk, relacion] of Object.entries(relaciones)) {
    if (datos[fk] !== undefined && typeof relacion === 'string') {
      delete destino[relacion];
    }
  }
  return Object.assign(entidad, cambios);
}
