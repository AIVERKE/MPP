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
  "salida",
  "plazo",
];

let secuencia = 0;

/**
 * Id local de una fila aún no guardada. La cola de autoguardado va indexada
 * por `row.id`: dos filas creadas en el mismo milisegundo no pueden compartirlo.
 */
const nuevoIdLocal = () => `${Date.now()}-${++secuencia}`;

/** Fila vacía, sin nada guardado en el servidor. */
export const createEmptyRow = (nro = 1) => ({
  id: nuevoIdLocal(),
  nro,
  requisitos: "",
  actividad: "",
  tarea: "",
  texto_figura: "",
  referencia: "",
  riesgo: "",
  control: "",
  salida: "",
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
    requisito: null,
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
  !row.requisitos;
