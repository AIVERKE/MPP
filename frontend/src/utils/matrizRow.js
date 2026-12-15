/**
 * Filas de la matriz del procedimiento (editor de MatrizMpp).
 */

/** Campos cuyo cambio programa el autoguardado de la fila. */
export const MATRIX_FIELDS_TO_WATCH = [
  "nro",
  "actividad",
  "tarea",
  "texto_figura",
  "accionId",
  "responsableCargoId",
  "responsableUnidadId",
  "riesgo",
  "control",
  "requisitos",
  "referencia",
  "solicitante",
  "salidas",
  "plazo",
];

/** Campos que son listas ordenadas de ítems ({ key, id, descripcion }). */
export const LIST_FIELDS = new Set(["requisitos", "salidas"]);

let secuencia = 0;
let secuenciaItem = 0;

/**
 * Un ítem de una lista de la celda (requisito, documento de salida). `key` es
 * local (para v-for); `id` es el del servidor, null hasta que se guarda.
 */
export const nuevoItemLista = (descripcion = "", id = null) => ({
  key: `item-${++secuenciaItem}`,
  id,
  descripcion,
});

/** @deprecated Usar nuevoItemLista. */
export const nuevoRequisito = nuevoItemLista;

/**
 * Valor comparable de un campo vigilado. En las listas se compara su texto en
 * orden (no los ids, que se asignan al guardar y no deben disparar otro
 * guardado).
 */
export const snapshotValue = (field, value) =>
  LIST_FIELDS.has(field)
    ? JSON.stringify((value || []).map((r) => r.descripcion ?? ""))
    : value;

/** Copia de un campo vigilado para el historial deshacer/rehacer. */
export const cloneFieldValue = (field, value) =>
  LIST_FIELDS.has(field) ? (value || []).map((r) => ({ ...r })) : value;

/**
 * Id local de una fila aún no guardada. La cola de autoguardado va indexada
 * por `row.id`: dos filas creadas en el mismo milisegundo no pueden compartirlo.
 */
const nuevoIdLocal = () => `${Date.now()}-${++secuencia}`;

/** Fila vacía, sin nada guardado en el servidor. */
export const createEmptyRow = (nro = 1) => ({
  id: nuevoIdLocal(),
  nro,
  requisitos: [],
  actividad: "",
  tarea: "",
  texto_figura: "",
  referencia: "",
  riesgo: "",
  control: "",
  salidas: [],
  plazo: 1,
  solicitante: "",
  accionId: null,
  responsableCargoId: null,
  responsableUnidadId: null,
  status: "idle", // 'idle', 'saving', 'saved', 'error'
  savedIds: {
    operacion: null,
    actividad: null,
    tarea: null,
    responsable: null,
    riesgo: null,
    control: null,
  },
});

/** La fila no tiene ningún dato que merezca crearla en el servidor. */
export const rowIsEmpty = (row) =>
  !row.actividad &&
  !row.tarea &&
  !row.accionId &&
  !row.responsableCargoId &&
  !row.riesgo &&
  !row.control &&
  !(row.requisitos || []).some((r) => r.descripcion?.trim());
