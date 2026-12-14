import { ref, watch } from "vue";
import { MATRIX_FIELDS_TO_WATCH, snapshotValue } from "@/utils/matrizRow";

export const MSG_FILAS_SIN_GUARDAR =
  "Hay filas que no se pudieron guardar (marcadas en rojo). Si sale ahora, se perderán esos cambios. ¿Salir igualmente?";

/**
 * Autoguardado por fila de la matriz.
 *
 * Cada cambio en un campo vigilado programa el guardado de su fila (`delay`
 * de espera). Por fila hay como mucho un guardado en vuelo; si la fila cambia
 * mientras se guarda queda "sucia" y se vuelve a guardar al terminar, así no
 * se pierde nada. Antes de salir (volver, finalizar, cambiar de ruta) el
 * componente vacía la cola con `flushPendingSaves` / `confirmLeave`.
 *
 * No depende del router ni del ciclo de vida del componente: los listeners
 * (`beforeunload`, `onBeforeRouteLeave`, `onBeforeUnmount`) los registra quien
 * lo usa.
 *
 * @param {{
 *   rows: import('vue').Ref<Array<{ id: string }>>,
 *   procedimientoId: () => number | null | undefined,
 *   saveRow: (row: object, idProcedimiento: number) => Promise<boolean>,
 *   isPaused?: () => boolean,
 *   isReadOnly?: () => boolean,
 *   onFieldChange?: (row: object, campo: string, anterior: unknown, nuevo: unknown) => void,
 *   delay?: number,
 * }} options
 */
export function useRowAutosave({
  rows,
  procedimientoId,
  saveRow,
  isPaused = () => false,
  isReadOnly = () => false,
  onFieldChange = () => {},
  delay = 2500,
}) {
  let saveTimeouts = {};
  /** Filas con cambios aún no enviados. */
  const dirtyRows = new Set();
  /** Guardado en vuelo por fila (row.id → Promise). */
  const savePromises = new Map();
  /** Filas quitadas de la tabla: su guardado pendiente se descarta. */
  const removedRows = new Set();
  const pendingCount = ref(0);
  /** Procedimiento al que pertenecen las filas cargadas. */
  let activeProcedimientoId = procedimientoId();

  const refreshPending = () => {
    pendingCount.value = new Set([...dirtyRows, ...savePromises.keys()]).size;
  };

  const clearSaveTimeouts = () => {
    Object.values(saveTimeouts).forEach(clearTimeout);
    saveTimeouts = {};
  };

  /** Guarda la fila hasta que no queden cambios (o falle). */
  const runSave = (row) => {
    if (savePromises.has(row.id)) return savePromises.get(row.id);
    if (!dirtyRows.has(row.id)) return Promise.resolve();
    const promise = (async () => {
      try {
        while (dirtyRows.has(row.id) && !removedRows.has(row.id)) {
          dirtyRows.delete(row.id);
          const ok = await saveRow(row, activeProcedimientoId);
          if (!ok) {
            dirtyRows.add(row.id); // sigue pendiente: se reintenta al próximo cambio o al salir
            break;
          }
        }
      } finally {
        savePromises.delete(row.id);
        refreshPending();
      }
    })();
    savePromises.set(row.id, promise);
    refreshPending();
    return promise;
  };

  const scheduleSave = (row) => {
    // Una fila que se está quitando no vuelve a la cola: quedaría "pendiente"
    // para siempre (contador y aviso de salida) aunque ya no exista.
    if (isReadOnly() || removedRows.has(row.id)) return;
    dirtyRows.add(row.id);
    refreshPending();
    if (saveTimeouts[row.id]) clearTimeout(saveTimeouts[row.id]);
    saveTimeouts[row.id] = setTimeout(() => {
      delete saveTimeouts[row.id];
      runSave(row);
    }, delay);
  };

  /**
   * Envía ya todos los cambios pendientes y espera a que terminen.
   * Devuelve true si no queda nada sin guardar.
   */
  const flushPendingSaves = async () => {
    clearSaveTimeouts();
    const pendientes = rows.value.filter(
      (r) => dirtyRows.has(r.id) || savePromises.has(r.id),
    );
    await Promise.all(pendientes.map((r) => runSave(r)));
    return !rows.value.some((r) => dirtyRows.has(r.id));
  };

  const hasPendingChanges = () => dirtyRows.size > 0 || savePromises.size > 0;

  /** La fila tiene un guardado en vuelo. */
  const isRowSaving = (row) => savePromises.has(row.id);

  /**
   * Vacía la cola antes de salir; si algo falló, pregunta.
   * @param {{ confirmar?: (mensaje: string) => boolean }} [opciones]
   */
  const confirmLeave = async ({ confirmar = window.confirm } = {}) => {
    if (!hasPendingChanges()) return true;
    const ok = await flushPendingSaves();
    return ok || confirmar(MSG_FILAS_SIN_GUARDAR);
  };

  const handleBeforeUnload = (event) => {
    if (!hasPendingChanges()) return;
    flushPendingSaves();
    event.preventDefault();
    event.returnValue = "";
  };

  /**
   * Descarta el guardado pendiente de una fila que se va a quitar. Si hay uno
   * en vuelo lo espera, para conocer el id de la operación recién creada y
   * poder borrarla.
   */
  const discardRow = async (row) => {
    if (saveTimeouts[row.id]) {
      clearTimeout(saveTimeouts[row.id]);
      delete saveTimeouts[row.id];
    }
    removedRows.add(row.id);
    dirtyRows.delete(row.id);
    if (savePromises.has(row.id)) await savePromises.get(row.id);
    refreshPending();
  };

  /** Deshace `discardRow` (p. ej. si el borrado en el servidor falló). */
  const restoreRow = (row) => {
    removedRows.delete(row.id);
  };

  /** Al (re)montar: sin temporizadores pendientes y con el procedimiento actual. */
  const reset = () => {
    clearSaveTimeouts();
    activeProcedimientoId = procedimientoId();
  };

  // Snapshot de los campos vigilados (sin clonar en profundidad).
  watch(
    () =>
      rows.value.map((row) => ({
        id: row.id,
        ...Object.fromEntries(
          MATRIX_FIELDS_TO_WATCH.map((f) => [f, snapshotValue(f, row[f])]),
        ),
      })),
    (newRows, oldRows) => {
      if (isPaused() || isReadOnly()) return;

      newRows.forEach((row) => {
        const oldRow = oldRows?.find((r) => r.id === row.id);
        const originalRow = rows.value.find((r) => r.id === row.id);
        if (!originalRow) return;

        const changedField = oldRow
          ? MATRIX_FIELDS_TO_WATCH.find((f) => row[f] !== oldRow[f])
          : null;
        // Sin cambios en campos vigilados: nada que guardar (las filas nuevas sí).
        if (oldRow && !changedField) return;

        if (changedField) {
          onFieldChange(originalRow, changedField, oldRow[changedField], row[changedField]);
        }

        scheduleSave(originalRow);
      });
    },
  );

  watch(procedimientoId, async (nuevo) => {
    // Las filas cargadas son del procedimiento anterior: se guardan con su id.
    await flushPendingSaves();
    activeProcedimientoId = nuevo;
  });

  return {
    pendingCount,
    scheduleSave,
    flushPendingSaves,
    hasPendingChanges,
    isRowSaving,
    confirmLeave,
    handleBeforeUnload,
    discardRow,
    restoreRow,
    reset,
    activeProcedimientoId: () => activeProcedimientoId,
  };
}
