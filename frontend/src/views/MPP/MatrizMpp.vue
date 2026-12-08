<script setup>
import { ref, onMounted, onUnmounted, onBeforeUnmount, computed, watch, nextTick } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { useDisplay } from "vuetify";
import { useMppCoreStore } from "@/stores/mpp_core";
import { apiErrorMessage } from "@/api/http";
import EstadoVersionSelector from "@/components/mpp/EstadoVersionSelector.vue";
import { resolveActionVisuals } from "@/utils/actionVisuals";
import {
  buildFlowConnections,
  buildRoundedPath,
  resolveDecisionExitSides,
} from "@/utils/flowGeometry";
import FiguraSelect from "@/components/mpp/FiguraSelect.vue";
import FiguraShapePreview from "@/components/mpp/FiguraShapePreview.vue";
import { rules } from "@/utils/rules";
import { toPng } from "html-to-image";
import { jsPDF } from "jspdf";

const props = defineProps({
  procesoId: Number,
  procedimientoId: Number,
  cargoId: Number,
  unidadesIds: Array,
});

const emit = defineEmits(["back", "finalize"]);
const mppStore = useMppCoreStore();
const { xs, smAndDown } = useDisplay();

// --- ESTADOS DE UI ---
const isSaving = ref(false);
const isHydrating = ref(false);
const lastSaved = ref(null);
const snackbar = ref({ show: false, text: "", color: "success" });
const showLaneManager = ref(false);
const showPreview = ref(false);
const unitSearch = ref("");
const selectedUnitId = ref(null);

// Registro rápido de Verbo/Acción
const showCreateAction = ref(false);
const newActionName = ref("");
const newActionFiguraId = ref(null);
const isSavingAction = ref(false);

const selectedFiguraObj = computed(() => {
  if (!newActionFiguraId.value) return null;
  return mppStore.figuras.find((f) => f.id_figura === Number(newActionFiguraId.value)) || null;
});

const selectedFiguraCodigo = computed(() => {
  return selectedFiguraObj.value?.codigo || "rectangulo";
});

const selectedFiguraNombre = computed(() => {
  return selectedFiguraObj.value?.nombre || "Sin figura";
});

const selectedFiguraVisuals = computed(() => {
  return !!selectedFiguraObj.value;
});

// Panel IF/ELSE para tareas con figura Rombo
const showCondicionPanel = ref(false);
const condicionRow = ref(null);
const isSavingCondicion = ref(false);
const isLoadingCondicion = ref(false);
const condicionForm = ref({
  id_condicion: null,
  tipo_condicion: "if",
  expresion_condicion: "",
  id_tarea_siguiente_if: null,
  id_tarea_siguiente_else: null,
  orden: 1,
});
const rutaActiva = ref("if"); // 'if' | 'else' — próximo clic en el mini diagrama
const condicionesPorTarea = ref({}); // { [id_tarea]: condicion }
const condicionDiagramRef = ref(null);
const condicionConnectionPaths = ref([]);

const tipoCondicionOptions = [
  { title: "IF", value: "if" },
  { title: "ELSE", value: "else" },
  { title: "FIN SI", value: "fin_si" },
];

// Ref para exportar diagrama
const diagramContainer = ref(null);
const scrollWrapper = ref(null);

// Obtener nombres dinámicos
const procedimientoNombre = computed(() => {
  const proc = mppStore.procedimientos.find(
    (p) => p.id_procedimiento === props.procedimientoId,
  );
  return proc
    ? proc.nombre || proc.nombre_procedimiento
    : `Procedimiento #${props.procedimientoId}`;
});

const procedimientoVersion = computed(() => {
  const proc = mppStore.procedimientos.find(
    (p) => Number(p.id_procedimiento) === Number(props.procedimientoId),
  );
  return proc?.version || "1.0";
});

const procedimientoEstadoVersion = computed(() => {
  const proc = mppStore.procedimientos.find(
    (p) => Number(p.id_procedimiento) === Number(props.procedimientoId),
  );
  return proc?.estado_version || "Borrador";
});

/**
 * Solo un Borrador admite cambios de contenido (la API responde 409 si no):
 * en otro estado la matriz se muestra pero no se edita ni se guarda.
 */
const soloLectura = computed(() => procedimientoEstadoVersion.value !== "Borrador");

const onEstadoCambiado = async (proc) => {
  // Antes de salir de Borrador ya se guardó todo (ver beforeEstadoChange).
  snackbar.value = {
    show: true,
    text: `Estado de versión actualizado a '${proc?.estado_version}'`,
    color: "success",
  };
};

const onEstadoError = (msg) => {
  snackbar.value = { show: true, text: msg, color: "error" };
};

const procesoNombre = computed(() => {
  const proc = mppStore.procesos.find((p) => p.id_proceso === props.procesoId);
  return proc
    ? proc.nombre || proc.nombre_proceso
    : `Proceso #${props.procesoId}`;
});

// --- ESTADO DE LA MATRIZ ---
const rows = ref([
  {
    id: Date.now().toString(),
    nro: 1,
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
  },
]);

// --- AUTO-GUARDADO POR FILA ---
// Cada cambio programa el guardado de su fila (2,5 s de espera). Por fila
// hay como mucho un guardado en vuelo; si la fila cambia mientras se guarda
// queda "sucia" y se vuelve a guardar al terminar, así no se pierde nada.
// Antes de salir (volver, finalizar, cambiar de ruta) se vacía la cola.
let isUnmounted = false;
let saveTimeouts = {};
/** Filas con cambios aún no enviados. */
const dirtyRows = new Set();
/** Guardado en vuelo por fila (row.id → Promise). */
const savePromises = new Map();
/** Filas quitadas de la tabla: su guardado pendiente se descarta. */
const removedRows = new Set();
const pendingCount = ref(0);
const refreshPending = () => {
  pendingCount.value = new Set([...dirtyRows, ...savePromises.keys()]).size;
};
/** Procedimiento al que pertenecen las filas cargadas. */
let activeProcedimientoId = props.procedimientoId;

const clearSaveTimeouts = () => {
  Object.values(saveTimeouts).forEach(clearTimeout);
  saveTimeouts = {};
};

const MATRIX_FIELDS_TO_WATCH = [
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

const rowIsEmpty = (row) =>
  !row.actividad &&
  !row.tarea &&
  !row.accionId &&
  !row.responsableCargoId &&
  !row.riesgo &&
  !row.control &&
  !row.requisitos;

/** Un intento de guardado de la fila. Devuelve true si quedó guardada. */
const saveMatrixRow = async (row) => {
  // Una fila nueva sin contenido no se crea; una ya guardada sí se envía
  // aunque se haya vaciado (para borrar lo que tenía).
  if (!activeProcedimientoId || (!row.savedIds?.operacion && rowIsEmpty(row))) {
    return true;
  }
  try {
    row.status = "saving";
    row.savedIds = await mppStore.saveMatrixRow(row, activeProcedimientoId);
    row.status = "saved";
    lastSaved.value = new Date().toLocaleTimeString();
    setTimeout(() => {
      if (row.status === "saved") row.status = "idle";
    }, 3000);
    return true;
  } catch (e) {
    console.error(`Error al sincronizar fila ${row.nro}:`, e);
    row.status = "error";
    if (!isUnmounted) {
      snackbar.value = {
        show: true,
        text: `Fila ${row.nro}: ${apiErrorMessage(e, "error al sincronizar")}`,
        color: "error",
      };
    }
    return false;
  }
};

/** Guarda la fila hasta que no queden cambios (o falle). */
const runSave = (row) => {
  if (savePromises.has(row.id)) return savePromises.get(row.id);
  if (!dirtyRows.has(row.id)) return Promise.resolve();
  const promise = (async () => {
    try {
      while (dirtyRows.has(row.id) && !removedRows.has(row.id)) {
        dirtyRows.delete(row.id);
        const ok = await saveMatrixRow(row);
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

const scheduleSave = (row, delay = 2500) => {
  if (soloLectura.value) return;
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

/** Vacía la cola antes de salir; si algo falló, pregunta. */
const confirmLeave = async () => {
  if (!hasPendingChanges()) return true;
  isSaving.value = true;
  try {
    const ok = await flushPendingSaves();
    return (
      ok ||
      confirm(
        "Hay filas que no se pudieron guardar (marcadas en rojo). Si sale ahora, se perderán esos cambios. ¿Salir igualmente?",
      )
    );
  } finally {
    isSaving.value = false;
  }
};

const goBack = async () => {
  if (await confirmLeave()) emit("back");
};

const goFinalize = async () => {
  if (await confirmLeave()) emit("finalize");
};

onBeforeRouteLeave(async () => {
  return await confirmLeave();
});

const handleBeforeUnload = (event) => {
  if (!hasPendingChanges()) return;
  flushPendingSaves();
  event.preventDefault();
  event.returnValue = "";
};

/** Antes de cambiar de estado se guarda todo: tras salir de Borrador la API rechaza cambios. */
const beforeEstadoChange = () => flushPendingSaves();

// --- HISTORIAL DESHACER / REHACER (Ctrl+Z / Ctrl+Y) ---
const MAX_HISTORY_STEPS = 50;
const HISTORY_COALESCE_MS = 600;
const TEXT_HISTORY_FIELDS = new Set([
  "actividad",
  "tarea",
  "texto_figura",
  "riesgo",
  "control",
  "requisitos",
  "referencia",
  "solicitante",
  "salida",
  "plazo",
]);

const undoStack = ref([]);
const redoStack = ref([]);
const canUndo = computed(() => undoStack.value.length > 0);
const canRedo = computed(() => redoStack.value.length > 0);
let isApplyingHistory = false;
let lastHistoryEditKey = null;
let lastHistoryEditAt = 0;

const cloneMatrixSnapshot = (list) =>
  list.map((row) => ({
    id: row.id,
    ...Object.fromEntries(MATRIX_FIELDS_TO_WATCH.map((f) => [f, row[f]])),
  }));

const captureCurrentSnapshot = () => cloneMatrixSnapshot(rows.value);

const clearMatrixHistory = () => {
  undoStack.value = [];
  redoStack.value = [];
  lastHistoryEditKey = null;
  lastHistoryEditAt = 0;
};

const recordHistoryChange = (oldRows, newRows) => {
  if (isApplyingHistory || !oldRows) return;

  let structuralChange = oldRows.length !== newRows.length;
  const changedKeys = [];

  if (!structuralChange) {
    for (let i = 0; i < newRows.length; i++) {
      const nr = newRows[i];
      const or = oldRows[i];
      if (!or || nr.id !== or.id) {
        structuralChange = true;
        break;
      }
      for (const f of MATRIX_FIELDS_TO_WATCH) {
        if (nr[f] !== or[f]) {
          changedKeys.push(`${nr.id}:${f}`);
        }
      }
    }
  }

  if (!structuralChange && changedKeys.length === 0) return;

  const now = Date.now();
  const singleTextKey =
    !structuralChange &&
    changedKeys.length === 1 &&
    TEXT_HISTORY_FIELDS.has(changedKeys[0].split(":")[1])
      ? changedKeys[0]
      : null;

  const shouldCoalesce =
    singleTextKey &&
    singleTextKey === lastHistoryEditKey &&
    now - lastHistoryEditAt < HISTORY_COALESCE_MS &&
    undoStack.value.length > 0;

  if (!shouldCoalesce) {
    undoStack.value = [
      ...undoStack.value.slice(-(MAX_HISTORY_STEPS - 1)),
      cloneMatrixSnapshot(oldRows),
    ];
  }

  redoStack.value = [];
  lastHistoryEditKey = singleTextKey;
  lastHistoryEditAt = now;
};

const deleteRemovedRowSilently = async (row) => {
  if (saveTimeouts[row.id]) {
    clearTimeout(saveTimeouts[row.id]);
    delete saveTimeouts[row.id];
  }
  removedRows.add(row.id);
  dirtyRows.delete(row.id);
  if (savePromises.has(row.id)) {
    await savePromises.get(row.id);
  }
  refreshPending();
  if (row.savedIds?.operacion && activeProcedimientoId) {
    try {
      await mppStore.deleteMatrixRow(row.savedIds, activeProcedimientoId);
    } catch (e) {
      console.error(`[MatrixUI] Error al revertir fila ${row.nro}:`, e);
    }
  }
};

const applyHistorySnapshot = (targetSnapshot) => {
  if (!Array.isArray(targetSnapshot) || targetSnapshot.length === 0) return;

  isApplyingHistory = true;
  lastHistoryEditKey = null;
  lastHistoryEditAt = 0;

  const currentById = new Map(rows.value.map((r) => [r.id, r]));
  const targetIds = new Set(targetSnapshot.map((r) => r.id));

  rows.value
    .filter((r) => !targetIds.has(r.id))
    .forEach((r) => {
      deleteRemovedRowSilently(r);
    });

  rows.value = targetSnapshot.map((snap) => {
    const existing = currentById.get(snap.id);
    if (existing) {
      MATRIX_FIELDS_TO_WATCH.forEach((f) => {
        existing[f] = snap[f];
      });
      return existing;
    }
    removedRows.delete(snap.id);
    return {
      id: snap.id,
      ...Object.fromEntries(MATRIX_FIELDS_TO_WATCH.map((f) => [f, snap[f]])),
      status: "idle",
      savedIds: {
        operacion: null,
        actividad: null,
        tarea: null,
        responsable: null,
        riesgo: null,
        control: null,
        requisito: null,
      },
    };
  });

  nextTick(() => {
    isApplyingHistory = false;
    autoResizeAllTextareas();
    calculateEditorConnections();
  });
};

const undoMatrix = () => {
  if (soloLectura.value || !undoStack.value.length) return;
  const currentSnap = captureCurrentSnapshot();
  const previousSnap = undoStack.value[undoStack.value.length - 1];
  undoStack.value = undoStack.value.slice(0, -1);
  redoStack.value = [
    ...redoStack.value.slice(-(MAX_HISTORY_STEPS - 1)),
    currentSnap,
  ];
  applyHistorySnapshot(previousSnap);
};

const redoMatrix = () => {
  if (soloLectura.value || !redoStack.value.length) return;
  const currentSnap = captureCurrentSnapshot();
  const nextSnap = redoStack.value[redoStack.value.length - 1];
  redoStack.value = redoStack.value.slice(0, -1);
  undoStack.value = [
    ...undoStack.value.slice(-(MAX_HISTORY_STEPS - 1)),
    currentSnap,
  ];
  applyHistorySnapshot(nextSnap);
};

const handleMatrixKeydown = (event) => {
  if (soloLectura.value || isHydrating.value) return;
  if (
    showLaneManager.value ||
    showCreateAction.value ||
    showCondicionPanel.value ||
    showPreview.value
  ) {
    return;
  }
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;

  const key = event.key.toLowerCase();
  const isUndo = key === "z" && !event.shiftKey;
  const isRedo =
    (key === "z" && event.shiftKey) || (key === "y" && !event.shiftKey);
  if (!isUndo && !isRedo) return;

  const activeEl = document.activeElement;
  const isEditable =
    activeEl &&
    (activeEl.tagName === "INPUT" ||
      activeEl.tagName === "TEXTAREA" ||
      activeEl.isContentEditable);
  if (
    isEditable &&
    matrixEditorContainer.value &&
    !matrixEditorContainer.value.contains(activeEl)
  ) {
    return;
  }

  event.preventDefault();
  if (isUndo) {
    undoMatrix();
  } else {
    redoMatrix();
  }
};

// Auto-guardado: snapshot de campos concretos (sin JSON clone profundo)
watch(
  () =>
    rows.value.map((row) => ({
      id: row.id,
      ...Object.fromEntries(MATRIX_FIELDS_TO_WATCH.map((f) => [f, row[f]])),
    })),
  (newRows, oldRows) => {
    if (isHydrating.value || isUnmounted || soloLectura.value) return;

    recordHistoryChange(oldRows, newRows);

    newRows.forEach((row) => {
      const oldRow = oldRows?.find((r) => r.id === row.id);
      const originalRow = rows.value.find((r) => r.id === row.id);
      if (!originalRow) return;

      const changedField = oldRow
        ? MATRIX_FIELDS_TO_WATCH.find((f) => row[f] !== oldRow[f])
        : null;
      // Fila nueva o sin cambios en campos vigilados: solo nuevas programan save
      if (oldRow && !changedField) return;

      if (changedField === "accionId") {
        clearCondicionAlSalirDeRombo(
          originalRow,
          oldRow.accionId,
          row.accionId,
        );
      }

      scheduleSave(originalRow);
    });
  },
);

watch(
  () => props.procedimientoId,
  async (nuevo) => {
    // Las filas cargadas son del procedimiento anterior: se guardan con su id.
    await flushPendingSaves();
    clearMatrixHistory();
    activeProcedimientoId = nuevo;
  },
);

// Función para manejar el clic en la celda del carril (Asignar Responsable y Guardar)
// Se guarda cargo + unidad: un mismo cargo puede existir en varias unidades.
const handleCellClick = (row, cargo) => {
  if (soloLectura.value) return;
  if (rowLaneKey(row) === cargo.laneKey) {
    // Ya es el responsable en este carril: quitar (toggle)
    row.responsableCargoId = null;
    row.responsableUnidadId = null;
  } else {
    row.responsableCargoId = Number(cargo.id_cargo);
    row.responsableUnidadId = Number(cargo.unitId);
  }
  // El watch de rows detectará el cambio y disparará el auto-guardado
};

// Función para que el textarea nativo crezca solo
const adjustHeight = (e) => {
  const el = e.target;
  el.style.height = "auto";
  el.style.height = Math.max(el.scrollHeight, 36) + "px";
};

const autoResizeAllTextareas = () => {
  nextTick(() => {
    const textareas = document.querySelectorAll(".cell-textarea");
    textareas.forEach((el) => {
      el.style.height = "auto";
      el.style.height = Math.max(el.scrollHeight, 36) + "px";
    });
  });
};

// --- CÁLCULO DE COLUMNAS DINÁMICAS (Swimlanes Agrupados por Unidad + Cargo) ---
const selectedCargoKeys = ref([]); // Formato: "id_unidad:id_cargo"

const swimlaneGroups = computed(() => {
  const cargosData = mppStore.unidades.flatMap((u) => {
    const uId = u.id_unidad || u.id;
    const uName = u.nombre || u.nombre_unidad;
    return (u.cargos || []).map((c) => ({
      ...c,
      unitId: Number(uId),
      unitName: uName,
      laneKey: `${Number(uId)}:${Number(c.id_cargo)}`,
    }));
  });

  const selectedCargos = cargosData.filter((c) =>
    selectedCargoKeys.value.includes(c.laneKey),
  );

  const map = new Map();
  selectedCargos.forEach((c) => {
    if (!map.has(c.unitId))
      map.set(c.unitId, { id: c.unitId, name: c.unitName, cargos: [] });
    map.get(c.unitId).cargos.push(c);
  });

  return Array.from(map.values());
});

const allDisplayCargos = computed(() =>
  swimlaneGroups.value.flatMap((g) => g.cargos),
);

/**
 * Carril (laneKey "unidad:cargo") donde se dibuja la figura de una fila.
 * Si la fila no tiene unidad guardada (datos anteriores a id_unidad),
 * se usa el primer carril visible con ese cargo.
 */
const rowLaneKey = (row) => {
  const cId = Number(row.responsableCargoId);
  if (!cId) return null;
  if (row.responsableUnidadId) return `${Number(row.responsableUnidadId)}:${cId}`;
  const first = allDisplayCargos.value.find((c) => Number(c.id_cargo) === cId);
  return first ? first.laneKey : null;
};

const shouldShowFlowNode = (row, cargo) => rowLaneKey(row) === cargo.laneKey;

const cargoColumnKey = (cargo, index) =>
  `lane-${cargo.unitId}-${cargo.id_cargo}-${index}`;

const getReturnTarget = (text) => {
  if (!text) return null;
  const match = text.match(
    /(?:vuelve\s+a|vuelve\s+al|retorna\s+a|retorna\s+al|regresa\s+a|regresa\s+al|ir\s+a|paso)\s*(?:paso\s+)?(\d+)/i,
  );
  return match ? parseInt(match[1], 10) : null;
};

const getRowCondicion = (row) => {
  const tareaId = row?.savedIds?.tarea ? Number(row.savedIds.tarea) : null;
  if (!tareaId) return null;
  return condicionesPorTarea.value[tareaId] || null;
};

const rowSkipsSequentialOut = (row) => {
  if (!row) return false;
  const visuals = getActionVisuals(row.accionId);
  if (visuals.codigoFigura !== "rombo") return false;
  const cond = getRowCondicion(row);
  if (!cond) return false;
  return !!(cond.id_tarea_siguiente_if || cond.id_tarea_siguiente_else);
};

/** IF/ELSE solo aplica mientras la figura actual sea rombo. */
const rowHasActiveIfElse = (row) => {
  if (!row) return false;
  if (getActionVisuals(row.accionId).codigoFigura !== "rombo") return false;
  return !!getRowCondicion(row);
};

const filteredUnits = computed(() => {
  if (!unitSearch.value) return mppStore.unidades;
  const s = unitSearch.value.toLowerCase();
  return mppStore.unidades.filter((u) =>
    (u.nombre || u.nombre_unidad || "").toLowerCase().includes(s),
  );
});

const activeUnitCargos = computed(() => {
  const unit = mppStore.unidades.find(
    (u) => u.id_unidad === selectedUnitId.value,
  );
  return unit ? unit.cargos || [] : [];
});

// --- ACCIONES DE LA MATRIZ ---
const addRow = () => {
  if (soloLectura.value) return;
  rows.value.push({
    id: Date.now().toString(),
    nro: rows.value.length + 1,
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
    status: "idle",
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
};

const removeRow = async (index) => {
  if (soloLectura.value) return;
  const row = rows.value[index];
  const guardadaOEnCurso = row.savedIds?.operacion || savePromises.has(row.id);
  if (
    guardadaOEnCurso &&
    !confirm(`¿Estás seguro de eliminar la fila ${row.nro} y todos sus datos vinculados?`)
  ) {
    return;
  }

  // Descartar el guardado pendiente; si hay uno en vuelo, esperarlo para
  // conocer el id de la operación recién creada y poder borrarla.
  if (saveTimeouts[row.id]) {
    clearTimeout(saveTimeouts[row.id]);
    delete saveTimeouts[row.id];
  }
  removedRows.add(row.id);
  dirtyRows.delete(row.id);
  if (savePromises.has(row.id)) await savePromises.get(row.id);
  refreshPending();

  if (row.savedIds?.operacion) {
    try {
      row.status = "saving";
      await mppStore.deleteMatrixRow(row.savedIds, activeProcedimientoId);
      snackbar.value = {
        show: true,
        text: `Fila ${row.nro} eliminada`,
        color: "success",
      };
    } catch (e) {
      console.error(`[MatrixUI] Error eliminando fila ${row.nro}:`, e);
      removedRows.delete(row.id);
      snackbar.value = {
        show: true,
        text: `Fila ${row.nro}: ${apiErrorMessage(e, "error al borrar en el servidor")}`,
        color: "error",
      };
      row.status = "error";
      return; // Abortar borrado en el front si falló el back
    }
  }

  // Eliminar del arreglo local
  if (rows.value.length > 1) {
    rows.value.splice(index, 1);
    rows.value.forEach((r, i) => (r.nro = i + 1));
  } else {
    // Si es la última fila, solo limpiarla
    rows.value[0] = {
      id: Date.now().toString(),
      nro: 1,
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
      status: "idle",
      savedIds: {
        operacion: null,
        actividad: null,
        tarea: null,
        responsable: null,
        riesgo: null,
        control: null,
        requisito: null,
      },
    };
  }
};

// --- LÓGICA DE FIGURAS DINÁMICAS ---
const getActionVisuals = (accionId) =>
  resolveActionVisuals(mppStore.acciones, accionId);

const getNodeSizeClass = (text, codigoFigura) => {
  if (!["circulo", "rombo", "triangulo"].includes(codigoFigura)) return "";
  const raw = String(text || "").trim();
  if (!raw) return "";
  const lineBreaks = (raw.match(/\n/g) || []).length;
  const effectiveLen = raw.length + lineBreaks * 12;
  if (codigoFigura === "circulo") {
    if (effectiveLen > 45) return "node-size-lg";
    if (effectiveLen > 16) return "node-size-md";
    return "";
  }
  if (effectiveLen > 55) return "node-size-lg";
  if (effectiveLen > 24) return "node-size-md";
  return "";
};

const tareaOptionsForCondicion = computed(() => {
  return rows.value
    .filter((r) => r.savedIds?.tarea)
    .map((r) => ({
      title: `${r.nro}. ${r.texto_figura || r.tarea || `Tarea #${r.savedIds.tarea}`}`,
      value: Number(r.savedIds.tarea),
      nro: Number(r.nro),
    }));
});

/** Destinos posibles: cualquier figura guardada excepto el rombo origen (anteriores y posteriores). */
const condicionDestinoOptions = computed(() => {
  const originTareaId = condicionRow.value?.savedIds?.tarea
    ? Number(condicionRow.value.savedIds.tarea)
    : null;
  const originNro = Number(condicionRow.value?.nro) || 0;
  return tareaOptionsForCondicion.value
    .filter((o) => Number(o.value) !== originTareaId)
    .map((o) => {
      const delta = Number(o.nro) - originNro;
      const rel =
        delta === 0
          ? ""
          : delta > 0
            ? ` (↓ +${delta})`
            : ` (↑ ${delta})`;
      return {
        ...o,
        title: `${o.title}${rel}`,
      };
    });
});

const condicionDiagramNodes = computed(() => {
  const originTareaId = condicionRow.value?.savedIds?.tarea
    ? Number(condicionRow.value.savedIds.tarea)
    : null;
  const originNro = Number(condicionRow.value?.nro) || 0;

  return rows.value.map((r) => {
    const tareaId = r.savedIds?.tarea ? Number(r.savedIds.tarea) : null;
    const visuals = getActionVisuals(r.accionId);
    const delta = Number(r.nro) - originNro;
    const isOrigin = originTareaId != null && tareaId === originTareaId;
    return {
      nro: r.nro,
      tareaId,
      label: r.texto_figura || r.tarea || (tareaId ? `Tarea #${tareaId}` : "Sin guardar"),
      isOrigin,
      isSelectable: !!tareaId && !isOrigin,
      isUnsaved: !tareaId,
      isIfTarget: tareaId != null && Number(condicionForm.value.id_tarea_siguiente_if) === tareaId,
      isElseTarget: tareaId != null && Number(condicionForm.value.id_tarea_siguiente_else) === tareaId,
      colorHex: visuals.colorHex,
      codigoFigura: visuals.codigoFigura,
      relativeHint:
        delta === 0 ? "Origen" : delta > 0 ? `+${delta}` : `${delta}`,
    };
  });
});

const getTareaLabelById = (tareaId) => {
  if (!tareaId) return null;
  const opt = tareaOptionsForCondicion.value.find(
    (o) => Number(o.value) === Number(tareaId),
  );
  return opt?.title || `Tarea #${tareaId}`;
};

const hasCondicionConfigured = (row) => {
  const tareaId = row?.savedIds?.tarea ? Number(row.savedIds.tarea) : null;
  if (!tareaId) return false;
  return !!condicionesPorTarea.value[tareaId];
};

const recalculateCondicionConnections = () => {
  nextTick(() => {
    setTimeout(() => {
      const container = condicionDiagramRef.value;
      if (!container) {
        condicionConnectionPaths.value = [];
        return;
      }
      const containerRect = container.getBoundingClientRect();
      const originEl = container.querySelector(".condicion-node.is-origin");
      if (!originEl) {
        condicionConnectionPaths.value = [];
        return;
      }

      const svg = container.querySelector(".condicion-diagram-svg");
      if (svg) {
        svg.setAttribute("width", String(container.scrollWidth));
        svg.setAttribute("height", String(container.scrollHeight));
        svg.style.width = `${container.scrollWidth}px`;
        svg.style.height = `${container.scrollHeight}px`;
      }

      const toLocal = (rect) => ({
        x: rect.left - containerRect.left + container.scrollLeft + rect.width / 2,
        y: rect.top - containerRect.top + container.scrollTop + rect.height / 2,
        top: rect.top - containerRect.top + container.scrollTop,
        bottom: rect.bottom - containerRect.top + container.scrollTop,
        left: rect.left - containerRect.left + container.scrollLeft,
        right: rect.right - containerRect.left + container.scrollLeft,
        w: rect.width,
        h: rect.height,
      });

      const origin = toLocal(originEl.getBoundingClientRect());
      const allNodes = Array.from(
        container.querySelectorAll(".condicion-node"),
      ).map((el) => toLocal(el.getBoundingClientRect()));
      const minNodeLeft = allNodes.length
        ? Math.min(...allNodes.map((n) => n.left))
        : origin.left;
      const maxNodeRight = allNodes.length
        ? Math.max(...allNodes.map((n) => n.right))
        : origin.right;

      const gutterPad = 38;
      const gutterRight = maxNodeRight + gutterPad;
      const gutterLeft = Math.max(24, minNodeLeft - gutterPad);

      const buildPath = (targetSelector, color, label, side) => {
        const targetEl = container.querySelector(targetSelector);
        if (!targetEl) return null;
        const target = toLocal(targetEl.getBoundingClientRect());

        if (side === "right") {
          const start = { x: origin.right + 2, y: origin.y };
          const end = { x: target.right + 4, y: target.y };
          const points = [
            start,
            { x: gutterRight, y: start.y },
            { x: gutterRight, y: end.y },
            end,
          ];
          return {
            path: buildRoundedPath(points, 10),
            color,
            label,
            labelX: gutterRight,
            labelY: (start.y + end.y) / 2,
          };
        }

        const start = { x: origin.left - 2, y: origin.y };
        const end = { x: target.left - 4, y: target.y };
        const points = [
          start,
          { x: gutterLeft, y: start.y },
          { x: gutterLeft, y: end.y },
          end,
        ];
        return {
          path: buildRoundedPath(points, 10),
          color,
          label,
          labelX: gutterLeft,
          labelY: (start.y + end.y) / 2,
        };
      };

      const paths = [];
      const ifPath = buildPath(
        ".condicion-node.is-if-target",
        "#16a34a",
        "SÍ",
        "right",
      );
      const elsePath = buildPath(
        ".condicion-node.is-else-target",
        "#dc2626",
        "NO",
        "left",
      );
      if (ifPath) paths.push(ifPath);
      if (elsePath) paths.push(elsePath);
      condicionConnectionPaths.value = paths;
    }, 80);
  });
};

const assignCondicionNode = (tareaId) => {
  const originId = condicionRow.value?.savedIds?.tarea
    ? Number(condicionRow.value.savedIds.tarea)
    : null;
  const id = Number(tareaId);
  if (!id || id === originId) return;

  if (rutaActiva.value === "if") {
    if (Number(condicionForm.value.id_tarea_siguiente_if) === id) {
      condicionForm.value.id_tarea_siguiente_if = null;
    } else {
      condicionForm.value.id_tarea_siguiente_if = id;
      if (Number(condicionForm.value.id_tarea_siguiente_else) === id) {
        condicionForm.value.id_tarea_siguiente_else = null;
      }
    }
  } else {
    if (Number(condicionForm.value.id_tarea_siguiente_else) === id) {
      condicionForm.value.id_tarea_siguiente_else = null;
    } else {
      condicionForm.value.id_tarea_siguiente_else = id;
      if (Number(condicionForm.value.id_tarea_siguiente_if) === id) {
        condicionForm.value.id_tarea_siguiente_if = null;
      }
    }
  }
  recalculateCondicionConnections();
};

const onSelectCondicionDestino = (route, tareaId) => {
  rutaActiva.value = route;
  const id = tareaId ? Number(tareaId) : null;
  if (!id) {
    clearCondicionRoute(route);
    return;
  }
  // Reutilizar la misma lógica de asignación (toggle no aplica desde select)
  if (route === "if") {
    condicionForm.value.id_tarea_siguiente_if = id;
    if (Number(condicionForm.value.id_tarea_siguiente_else) === id) {
      condicionForm.value.id_tarea_siguiente_else = null;
    }
  } else {
    condicionForm.value.id_tarea_siguiente_else = id;
    if (Number(condicionForm.value.id_tarea_siguiente_if) === id) {
      condicionForm.value.id_tarea_siguiente_if = null;
    }
  }
  recalculateCondicionConnections();
};

const clearCondicionRoute = (route) => {
  if (route === "if") condicionForm.value.id_tarea_siguiente_if = null;
  if (route === "else") condicionForm.value.id_tarea_siguiente_else = null;
  recalculateCondicionConnections();
};

const refreshCondicionesBadges = async () => {
  const romboRows = rows.value.filter((r) => {
    if (!r.savedIds?.tarea) return false;
    return getActionVisuals(r.accionId).codigoFigura === "rombo";
  });

  if (!romboRows.length) {
    condicionesPorTarea.value = {};
    return;
  }

  const results = await Promise.all(
    romboRows.map(async (r) => {
      const tareaId = Number(r.savedIds.tarea);
      try {
        const condiciones = await mppStore.fetchCondicionesByTarea(tareaId);
        const list = Array.isArray(condiciones) ? condiciones : [];
        if (!list.length) return [tareaId, null];
        const sorted = [...list].sort(
          (a, b) =>
            (a.orden ?? 0) - (b.orden ?? 0) || a.id_condicion - b.id_condicion,
        );
        return [tareaId, sorted[0]];
      } catch {
        return [tareaId, null];
      }
    }),
  );

  const map = {};
  results.forEach(([tareaId, cond]) => {
    if (cond) map[tareaId] = cond;
  });
  condicionesPorTarea.value = map;
};

const openCondicionPanel = async (row) => {
  const visuals = getActionVisuals(row.accionId);
  if (visuals.codigoFigura !== "rombo") return;

  const tareaId = row.savedIds?.tarea ? Number(row.savedIds.tarea) : null;
  if (!tareaId) {
    snackbar.value = {
      show: true,
      text: "Guarda la fila primero para configurar la condición IF/ELSE",
      color: "warning",
    };
    return;
  }

  condicionRow.value = row;
  rutaActiva.value = "if";
  condicionForm.value = {
    id_condicion: null,
    tipo_condicion: "if",
    expresion_condicion: "",
    id_tarea_siguiente_if: null,
    id_tarea_siguiente_else: null,
    orden: 1,
  };
  condicionConnectionPaths.value = [];
  showCondicionPanel.value = true;
  isLoadingCondicion.value = true;

  try {
    const condiciones = await mppStore.fetchCondicionesByTarea(tareaId);
    const list = Array.isArray(condiciones) ? condiciones : [];
    if (list.length > 0) {
      const sorted = [...list].sort(
        (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.id_condicion - b.id_condicion,
      );
      const first = sorted[0];
      condicionForm.value = {
        id_condicion: first.id_condicion,
        tipo_condicion: first.tipo_condicion || "if",
        expresion_condicion: first.expresion_condicion || "",
        id_tarea_siguiente_if: first.id_tarea_siguiente_if ?? null,
        id_tarea_siguiente_else: first.id_tarea_siguiente_else ?? null,
        orden: first.orden ?? 1,
      };
      condicionesPorTarea.value = {
        ...condicionesPorTarea.value,
        [tareaId]: first,
      };
    }
  } catch (e) {
    console.error("Error al cargar condiciones:", e);
    snackbar.value = {
      show: true,
      text: "Error al cargar las condiciones de la tarea",
      color: "error",
    };
  } finally {
    isLoadingCondicion.value = false;
    recalculateCondicionConnections();
  }
};

const saveCondicionPanel = async () => {
  if (soloLectura.value) return;
  const row = condicionRow.value;
  const tareaId = row?.savedIds?.tarea ? Number(row.savedIds.tarea) : null;
  if (!tareaId) {
    snackbar.value = {
      show: true,
      text: "Guarda la fila primero para configurar la condición IF/ELSE",
      color: "warning",
    };
    return;
  }

  if (!condicionForm.value.expresion_condicion?.trim()) {
    snackbar.value = {
      show: true,
      text: "Ingresa la expresión de la condición",
      color: "warning",
    };
    return;
  }

  isSavingCondicion.value = true;
  try {
    const payload = {
      id_tarea: tareaId,
      tipo_condicion: condicionForm.value.tipo_condicion,
      expresion_condicion: condicionForm.value.expresion_condicion.trim(),
      id_tarea_siguiente_if: condicionForm.value.id_tarea_siguiente_if || null,
      id_tarea_siguiente_else: condicionForm.value.id_tarea_siguiente_else || null,
      orden: Number(condicionForm.value.orden) || 1,
    };

    let savedCond = { ...payload, id_condicion: condicionForm.value.id_condicion };
    if (condicionForm.value.id_condicion) {
      await mppStore.updateCondicion(condicionForm.value.id_condicion, payload);
    } else {
      const res = await mppStore.saveCondicion(payload);
      const saved = res.data?.data || res.data;
      condicionForm.value.id_condicion = saved?.id_condicion ?? null;
      savedCond = { ...savedCond, ...saved, id_condicion: condicionForm.value.id_condicion };
    }

    condicionesPorTarea.value = {
      ...condicionesPorTarea.value,
      [tareaId]: savedCond,
    };

    snackbar.value = {
      show: true,
      text: "Condición IF/ELSE guardada",
      color: "success",
    };
    showCondicionPanel.value = false;
  } catch (e) {
    console.error("Error al guardar condición:", e);
    snackbar.value = {
      show: true,
      text: "Error al guardar la condición",
      color: "error",
    };
  } finally {
    isSavingCondicion.value = false;
  }
};

const deleteCondicionPanel = async () => {
  if (soloLectura.value) return;
  const tareaId = condicionRow.value?.savedIds?.tarea
    ? Number(condicionRow.value.savedIds.tarea)
    : null;

  if (!condicionForm.value.id_condicion) {
    showCondicionPanel.value = false;
    return;
  }

  isSavingCondicion.value = true;
  try {
    await mppStore.deleteCondicion(condicionForm.value.id_condicion);
    if (tareaId) {
      const next = { ...condicionesPorTarea.value };
      delete next[tareaId];
      condicionesPorTarea.value = next;
    }
    snackbar.value = {
      show: true,
      text: "Condición eliminada",
      color: "success",
    };
    showCondicionPanel.value = false;
  } catch (e) {
    console.error("Error al eliminar condición:", e);
    snackbar.value = {
      show: true,
      text: "Error al eliminar la condición",
      color: "error",
    };
  } finally {
    isSavingCondicion.value = false;
  }
};

/**
 * Al salir de figura rombo, elimina condiciones IF/ELSE (API + estado local)
 * para no dejar rutas huérfanas.
 */
const clearCondicionAlSalirDeRombo = async (row, oldAccionId, newAccionId) => {
  const wasRombo =
    getActionVisuals(oldAccionId).codigoFigura === "rombo";
  const isRombo =
    getActionVisuals(newAccionId).codigoFigura === "rombo";
  if (!wasRombo || isRombo) return;

  const tareaId = row?.savedIds?.tarea ? Number(row.savedIds.tarea) : null;

  // Cerrar panel si estaba abierto para esta fila
  if (
    showCondicionPanel.value &&
    condicionRow.value &&
    (condicionRow.value.id === row.id ||
      Number(condicionRow.value.savedIds?.tarea) === tareaId)
  ) {
    showCondicionPanel.value = false;
    condicionRow.value = null;
  }

  // Limpiar estado local de inmediato (las flechas dejan de dibujarse)
  if (tareaId && condicionesPorTarea.value[tareaId]) {
    const next = { ...condicionesPorTarea.value };
    delete next[tareaId];
    condicionesPorTarea.value = next;
  }

  // Persistencia: borrar todas las condiciones de la tarea en backend
  if (tareaId) {
    try {
      const condiciones = await mppStore.fetchCondicionesByTarea(tareaId);
      const list = Array.isArray(condiciones) ? condiciones : [];
      await Promise.all(
        list
          .filter((c) => c?.id_condicion)
          .map((c) => mppStore.deleteCondicion(c.id_condicion)),
      );
    } catch (e) {
      console.error(
        "Error al eliminar condiciones al salir del rombo:",
        e,
      );
      snackbar.value = {
        show: true,
        text: "No se pudo eliminar la condición IF/ELSE al cambiar de figura",
        color: "error",
      };
    }
  }

  nextTick(() => {
    calculateEditorConnections();
    if (showPreview.value) calculateConnections();
  });
};

watch(
  () => [
    condicionForm.value.id_tarea_siguiente_if,
    condicionForm.value.id_tarea_siguiente_else,
    showCondicionPanel.value,
  ],
  () => {
    if (showCondicionPanel.value) recalculateCondicionConnections();
  },
);

// Obtener nombre del cargo
const getCargoName = (cargoId) => {
  if (!cargoId) return "";
  if (mppStore.cargos.length) {
    const c = mppStore.cargos.find((cargo) => cargo.id_cargo === cargoId);
    if (c) return c.nombre;
  }
  for (const u of mppStore.unidades) {
    const c = (u.cargos || []).find((cargo) => cargo.id_cargo === cargoId);
    if (c) return c.nombre;
  }
  return `Cargo #${cargoId}`;
};

// Registro rápido de acción
const createQuickAction = async () => {
  if (!newActionName.value || !newActionFiguraId.value) {
    snackbar.value = {
      show: true,
      text: "Por favor, completa todos los campos",
      color: "error",
    };
    return;
  }
  try {
    isSavingAction.value = true;
    await mppStore.saveAccion({
      nombre_accion: newActionName.value.trim(),
      id_figura: Number(newActionFiguraId.value),
    });
    // Volver a cargar acciones para actualizar los dropdowns
    await mppStore.fetchAcciones();
    snackbar.value = {
      show: true,
      text: `Acción "${newActionName.value}" creada con éxito`,
      color: "success",
    };
    newActionName.value = "";
    newActionFiguraId.value = null;
    showCreateAction.value = false;
  } catch (e) {
    console.error("Error al registrar acción rápida:", e);
    snackbar.value = {
      show: true,
      text: "Error al guardar el nuevo verbo en el servidor",
      color: "error",
    };
  } finally {
    isSavingAction.value = false;
  }
};

// Exportación del diagrama
const exportDiagramPng = async () => {
  if (!diagramContainer.value) return;
  try {
    const dataUrl = await toPng(diagramContainer.value, {
      backgroundColor: "#ffffff",
      quality: 1,
      pixelRatio: 2,
      cacheBust: true,
    });
    const link = document.createElement("a");
    link.download = `Diagrama_${procedimientoNombre.value.replace(/\s+/g, "_")}.png`;
    link.href = dataUrl;
    link.click();
    snackbar.value = {
      show: true,
      text: "Diagrama exportado a PNG con éxito",
      color: "success",
    };
  } catch (e) {
    console.error("Error al exportar a PNG:", e);
    snackbar.value = {
      show: true,
      text: "Fallo al exportar diagrama a PNG",
      color: "error",
    };
  }
};

const exportDiagramPdf = async () => {
  if (!diagramContainer.value) return;
  try {
    const dataUrl = await toPng(diagramContainer.value, {
      backgroundColor: "#ffffff",
      quality: 1,
      pixelRatio: 2,
      cacheBust: true,
    });
    
    const rect = diagramContainer.value.getBoundingClientRect();
    const widthMm = rect.width * 0.264583;
    const heightMm = rect.height * 0.264583;
    
    const pdf = new jsPDF({
      orientation: widthMm > heightMm ? "landscape" : "portrait",
      unit: "mm",
      format: [widthMm + 20, heightMm + 20]
    });
    
    pdf.addImage(dataUrl, "PNG", 10, 10, widthMm, heightMm);
    pdf.save(`Diagrama_${procedimientoNombre.value.replace(/\s+/g, "_")}.pdf`);
    
    snackbar.value = {
      show: true,
      text: "Diagrama exportado a PDF con éxito",
      color: "success",
    };
  } catch (e) {
    console.error("Error al exportar a PDF:", e);
    snackbar.value = {
      show: true,
      text: "Fallo al exportar diagrama a PDF",
      color: "error",
    };
  }
};

const toggleCargo = async (cId, targetUnitId = null) => {
  const numCargoId = Number(cId);
  const numUnitId = targetUnitId
    ? Number(targetUnitId)
    : selectedUnitId.value
    ? Number(selectedUnitId.value)
    : null;

  if (!numUnitId) {
    console.warn("[MatrixUI] No hay unidad seleccionada para el cargo:", cId);
    return;
  }

  const laneKey = `${numUnitId}:${numCargoId}`;
  const index = selectedCargoKeys.value.indexOf(laneKey);
  const wasChecked = index !== -1;

  if (!wasChecked) {
    // Agregar localmente
    selectedCargoKeys.value.push(laneKey);
    if (props.procesoId) {
      try {
        await mppStore.saveCargoProceso({
          id_cargo: numCargoId,
          id_unidad: numUnitId,
          id_proceso: Number(props.procesoId),
          es_responsable_principal: false,
        });
        await mppStore.fetchCargoProcesos(props.procesoId);
      } catch (e) {
        console.error("[MatrixUI] Error al guardar relación cargo-proceso:", e);
        // Revertir
        const revIdx = selectedCargoKeys.value.indexOf(laneKey);
        if (revIdx !== -1) selectedCargoKeys.value.splice(revIdx, 1);
        snackbar.value = {
          show: true,
          text: "Error al guardar la columna de unidad en el servidor",
          color: "error",
        };
      }
    }
  } else {
    // Quitar localmente
    selectedCargoKeys.value.splice(index, 1);
    if (props.procesoId) {
      try {
        const relationship = mppStore.cargoProcesos.find((cp) => {
          const cpCargoId = cp.cargo?.id_cargo || cp.id_cargo;
          const cpUnidadId = cp.unidad?.id_unidad || cp.id_unidad;
          const matchCargo = Number(cpCargoId) === numCargoId;
          const matchUnit = cpUnidadId ? Number(cpUnidadId) === numUnitId : true;
          return matchCargo && matchUnit;
        });
        if (relationship) {
          await mppStore.deleteCargoProceso(relationship.id);
          await mppStore.fetchCargoProcesos(props.procesoId);
        }
      } catch (e) {
        console.error("[MatrixUI] Error al eliminar relación cargo-proceso:", e);
        // Revertir
        if (!selectedCargoKeys.value.includes(laneKey)) {
          selectedCargoKeys.value.push(laneKey);
        }
        snackbar.value = {
          show: true,
          text: "Error al eliminar la columna de unidad en el servidor",
          color: "error",
        };
      }
    }
  }
};

onMounted(async () => {
  clearSaveTimeouts();
  activeProcedimientoId = props.procedimientoId;
  isHydrating.value = true; // ACTIVAR ESCUDO
  try {
    if (!mppStore.unidades.length) await mppStore.fetchUnidades();
    if (!mppStore.cargos.length) await mppStore.fetchCargos();
    if (!mppStore.acciones.length) await mppStore.fetchAcciones();
    if (!mppStore.figuras.length) await mppStore.fetchFiguras();
    if (props.procesoId) {
      await mppStore.fetchProcedimientos(props.procesoId);
    } else if (!mppStore.procedimientos.length) {
      await mppStore.fetchProcedimientos();
    }
    if (!mppStore.procesos.length) await mppStore.fetchProcesos();

    // Cargar cargos ya asociados al proceso (columnas persistidas por unidad)
    if (props.procesoId) {
      await mppStore.fetchCargoProcesos(props.procesoId);
      mppStore.cargoProcesos.forEach((cp) => {
        const cId = cp.cargo?.id_cargo || cp.id_cargo;
        const uId = cp.unidad?.id_unidad || cp.id_unidad;
        if (cId) {
          const numCargoId = Number(cId);
          if (uId) {
            const laneKey = `${Number(uId)}:${numCargoId}`;
            if (!selectedCargoKeys.value.includes(laneKey)) {
              selectedCargoKeys.value.push(laneKey);
            }
          } else {
            // Fallback para registros antiguos sin id_unidad: asociar con las unidades que tengan dicho cargo
            mppStore.unidades.forEach((u) => {
              if ((u.cargos || []).some((c) => Number(c.id_cargo) === numCargoId)) {
                const laneKey = `${Number(u.id_unidad || u.id)}:${numCargoId}`;
                if (!selectedCargoKeys.value.includes(laneKey)) {
                  selectedCargoKeys.value.push(laneKey);
                }
              }
            });
          }
        }
      });
    }

    // Hidratación de la Matriz: Cargar datos existentes si hay procedimientoId
    if (props.procedimientoId) {
      const existingRows = await mppStore.fetchMatrixData(props.procedimientoId);
      if (existingRows && existingRows.length > 0) {
        rows.value = existingRows;

        // Auto-activar solo el carril de cada responsable (unidad + cargo)
        existingRows.forEach((r) => {
          const numCargoId = Number(r.responsableCargoId);
          if (!numCargoId) return;
          if (r.responsableUnidadId) {
            const laneKey = `${Number(r.responsableUnidadId)}:${numCargoId}`;
            if (!selectedCargoKeys.value.includes(laneKey)) {
              selectedCargoKeys.value.push(laneKey);
            }
            return;
          }
          // Datos antiguos sin unidad: si ya hay un carril con ese cargo, se usa ése;
          // si no, se activa solo en la primera unidad que tenga el cargo.
          const yaVisible = selectedCargoKeys.value.some(
            (k) => Number(k.split(":")[1]) === numCargoId,
          );
          if (yaVisible) return;
          const unidad = mppStore.unidades.find((u) =>
            (u.cargos || []).some((c) => Number(c.id_cargo) === numCargoId),
          );
          if (unidad) {
            selectedCargoKeys.value.push(
              `${Number(unidad.id_unidad || unidad.id)}:${numCargoId}`,
            );
          }
        });

        await refreshCondicionesBadges();
      }
    }
  } catch (e) {
    console.error("Error cargando matriz inicial:", e);
    snackbar.value = {
      show: true,
      text: "Error al cargar datos previos de la matriz",
      color: "error",
    };
  } finally {
    // IMPORTANTE: Esperar al siguiente ciclo de renderizado para apagar el escudo
    nextTick(() => {
      clearMatrixHistory();
      isHydrating.value = false; // APAGAR ESCUDO
      calculateEditorConnections();
      autoResizeAllTextareas();
    });
  }
});

// Listener de Resize y ResizeObserver para recálculo dinámico en zoom/redimensionamiento
let editorResizeObserver = null;
let previewResizeObserver = null;

const handleResize = () => {
  calculateEditorConnections();
  if (showPreview.value) {
    calculateConnections();
  }
};

onMounted(() => {
  window.addEventListener("resize", handleResize);
  window.addEventListener("beforeunload", handleBeforeUnload);
  window.addEventListener("keydown", handleMatrixKeydown);

  nextTick(() => {
    if (typeof ResizeObserver !== "undefined") {
      editorResizeObserver = new ResizeObserver(() => {
        calculateEditorConnections();
      });
      if (matrixEditorContainer.value) {
        updateEditorObserver();
      }

      previewResizeObserver = new ResizeObserver(() => {
        if (showPreview.value) {
          calculateConnections();
        }
      });
      if (diagramContainer.value) {
        updatePreviewObserver();
      }
    }
  });
});

const updateEditorObserver = () => {
  if (!editorResizeObserver || !matrixEditorContainer.value) return;
  editorResizeObserver.disconnect();
  editorResizeObserver.observe(matrixEditorContainer.value);
  const wrapper = matrixEditorContainer.value.querySelector(
    ".editor-scroll-wrapper",
  );
  if (wrapper) editorResizeObserver.observe(wrapper);
  const nodes = matrixEditorContainer.value.querySelectorAll(".cell-flow-node");
  nodes.forEach((n) => editorResizeObserver.observe(n));
};

const updatePreviewObserver = () => {
  if (!previewResizeObserver || !diagramContainer.value) return;
  previewResizeObserver.disconnect();
  previewResizeObserver.observe(diagramContainer.value);
  const wrapper = diagramContainer.value.querySelector(
    ".diagram-scroll-wrapper",
  );
  if (wrapper) previewResizeObserver.observe(wrapper);
  const nodes = diagramContainer.value.querySelectorAll(".preview-node");
  nodes.forEach((n) => previewResizeObserver.observe(n));
};

onBeforeUnmount(() => {
  // Si se desmonta sin pasar por goBack/goFinalize (p. ej. el padre cambia
  // de pantalla), los cambios pendientes se envían igualmente.
  if (hasPendingChanges()) flushPendingSaves();
});

onUnmounted(() => {
  isUnmounted = true;
  window.removeEventListener("resize", handleResize);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  window.removeEventListener("keydown", handleMatrixKeydown);
  if (editorResizeObserver) editorResizeObserver.disconnect();
  if (previewResizeObserver) previewResizeObserver.disconnect();
});

// Calcular las conexiones visuales (flechas) del diagrama en la cuadrícula de vista previa
const connectionPaths = ref([]);

const calculateConnections = () => {
  if (!diagramContainer.value) return;
  nextTick(() => {
    requestAnimationFrame(() => {
      const container = diagramContainer.value;
      if (!container) return;
      const wrapper = container.querySelector(".diagram-scroll-wrapper");
      if (!wrapper) return;
      const wrapperRect = wrapper.getBoundingClientRect();
      const nodes = container.querySelectorAll(".preview-node");

      const pts = [];
      nodes.forEach((node, index) => {
        const rect = node.getBoundingClientRect();
        const cx = rect.left - wrapperRect.left + rect.width / 2;
        const cy = rect.top - wrapperRect.top + rect.height / 2;

        const rowNro = Number(node.getAttribute("data-row-nro"));
        const row =
          rows.value.find((r) => Number(r.nro) === rowNro) || rows.value[index];
        const tareaId = row?.savedIds?.tarea ? Number(row.savedIds.tarea) : null;
        pts.push({
          cx,
          cy,
          w: rect.width,
          h: rect.height,
          nro: row ? Number(row.nro) : rowNro || index + 1,
          tareaId,
          row,
          rowText: row ? row.texto_figura || row.tarea || "" : "",
          skipsSequential: rowSkipsSequentialOut(row),
          shape: row
            ? getActionVisuals(row.accionId)?.codigoFigura || "rectangulo"
            : "rectangulo",
        });
      });

      pts.sort((a, b) => a.nro - b.nro);

      const byTareaId = new Map(
        pts.filter((p) => p.tareaId).map((p) => [p.tareaId, p]),
      );
      const rawEdges = [];

      // 1. Secuenciales (omitir rombos con IF/ELSE configurado)
      for (let i = 0; i < pts.length - 1; i++) {
        const start = pts[i];
        if (start.skipsSequential) continue;
        const end = pts[i + 1];
        const returnTarget = getReturnTarget(start.rowText);
        if (!returnTarget || returnTarget === end.nro) {
          rawEdges.push({ start, end, type: "sequential" });
        }
      }

      // 2. IF / ELSE solo desde rombos con condición activa
      pts.forEach((start) => {
        if (!rowHasActiveIfElse(start.row)) return;
        const cond = getRowCondicion(start.row);

        const ifDest = cond.id_tarea_siguiente_if
          ? byTareaId.get(Number(cond.id_tarea_siguiente_if))
          : null;
        const elseDest = cond.id_tarea_siguiente_else
          ? byTareaId.get(Number(cond.id_tarea_siguiente_else))
          : null;

        const { ifSide, elseSide } = resolveDecisionExitSides(
          start,
          ifDest,
          elseDest,
        );

        if (ifDest) {
          rawEdges.push({
            start,
            end: ifDest,
            type: "if",
            exitSide: ifSide,
          });
        }
        if (elseDest) {
          rawEdges.push({
            start,
            end: elseDest,
            type: "else",
            exitSide: elseSide,
          });
        }
      });

      // 3. Retornos / bucles desde texto de la figura
      pts.forEach((start) => {
        if (start.skipsSequential) return;
        const targetNro = getReturnTarget(start.rowText);
        if (targetNro && targetNro !== start.nro) {
          const dest = pts.find((p) => p.nro === targetNro);
          if (dest) {
            rawEdges.push({ start, end: dest, type: "return" });
          }
        }
      });

      connectionPaths.value = buildFlowConnections(rawEdges, {
        isEditor: false,
      });
    });
  });
};

watch(
  [showPreview, scrollWrapper, diagramContainer, () => condicionesPorTarea.value],
  () => {
    if (showPreview.value) {
      nextTick(() => {
        updatePreviewObserver();
        calculateConnections();
        setTimeout(calculateConnections, 50);
        setTimeout(calculateConnections, 150);
        setTimeout(calculateConnections, 300);
        setTimeout(calculateConnections, 500);
      });
    }
  },
  { immediate: true, deep: true },
);

const editorConnectionPaths = ref([]);
const matrixEditorContainer = ref(null);

const calculateEditorConnections = () => {
  if (!matrixEditorContainer.value) return;
  nextTick(() => {
    requestAnimationFrame(() => {
      const container = matrixEditorContainer.value;
      if (!container) return;
      const wrapper = container.querySelector(".editor-scroll-wrapper");
      if (!wrapper) return;
      const wrapperRect = wrapper.getBoundingClientRect();
      const nodes = container.querySelectorAll(".cell-flow-node");

      const pts = [];
      nodes.forEach((node, index) => {
        const rect = node.getBoundingClientRect();
        const cx = rect.left - wrapperRect.left + rect.width / 2;
        const cy = rect.top - wrapperRect.top + rect.height / 2;

        let rowNro = Number(node.getAttribute("data-row-nro"));
        if (!rowNro) {
          const parentTr = node.closest("tr");
          if (parentTr && parentTr.parentNode) {
            const cells = Array.from(parentTr.parentNode.children);
            const trIndex = cells.indexOf(parentTr);
            if (trIndex !== -1 && rows.value[trIndex]) {
              rowNro = rows.value[trIndex].nro;
            }
          }
        }
        if (!rowNro) rowNro = index + 1;

        const row =
          rows.value.find((r) => Number(r.nro) === Number(rowNro)) ||
          rows.value[index];
        const tareaId = row?.savedIds?.tarea ? Number(row.savedIds.tarea) : null;

        pts.push({
          cx,
          cy,
          w: rect.width,
          h: rect.height,
          nro: Number(rowNro),
          tareaId,
          row,
          rowText: row ? row.texto_figura || row.tarea || "" : "",
          skipsSequential: rowSkipsSequentialOut(row),
          shape: row
            ? getActionVisuals(row.accionId)?.codigoFigura || "rectangulo"
            : "rectangulo",
        });
      });

      pts.sort((a, b) => a.nro - b.nro);

      const byTareaId = new Map(
        pts.filter((p) => p.tareaId).map((p) => [p.tareaId, p]),
      );
      const rawEdges = [];

      // Secuenciales — omitir rombos con IF/ELSE configurado
      for (let i = 0; i < pts.length - 1; i++) {
        const start = pts[i];
        if (start.skipsSequential) continue;
        const end = pts[i + 1];
        const returnTarget = getReturnTarget(start.rowText);
        if (!returnTarget || returnTarget === end.nro) {
          rawEdges.push({ start, end, type: "sequential" });
        }
      }

      // IF / ELSE solo desde rombos con condición activa
      pts.forEach((start) => {
        if (!rowHasActiveIfElse(start.row)) return;
        const cond = getRowCondicion(start.row);

        const ifDest = cond.id_tarea_siguiente_if
          ? byTareaId.get(Number(cond.id_tarea_siguiente_if))
          : null;
        const elseDest = cond.id_tarea_siguiente_else
          ? byTareaId.get(Number(cond.id_tarea_siguiente_else))
          : null;

        const { ifSide, elseSide } = resolveDecisionExitSides(
          start,
          ifDest,
          elseDest,
        );

        if (ifDest) {
          rawEdges.push({
            start,
            end: ifDest,
            type: "if",
            exitSide: ifSide,
          });
        }
        if (elseDest) {
          rawEdges.push({
            start,
            end: elseDest,
            type: "else",
            exitSide: elseSide,
          });
        }
      });

      // Retornos desde texto
      pts.forEach((start) => {
        if (start.skipsSequential) return;
        const targetNro = getReturnTarget(start.rowText);
        if (targetNro && targetNro !== start.nro) {
          const dest = pts.find((p) => p.nro === targetNro);
          if (dest) {
            rawEdges.push({ start, end: dest, type: "return" });
          }
        }
      });

      editorConnectionPaths.value = buildFlowConnections(rawEdges, {
        isEditor: true,
      });
    });
  });
};

watch(
  [
    matrixEditorContainer,
    selectedCargoKeys,
    () => rows.value,
    () => condicionesPorTarea.value,
  ],
  () => {
    if (matrixEditorContainer.value && rows.value.length > 0) {
      nextTick(() => {
        updateEditorObserver();
        calculateEditorConnections();
        setTimeout(calculateEditorConnections, 50);
        setTimeout(calculateEditorConnections, 150);
        setTimeout(calculateEditorConnections, 300);
      });
    }
  },
  { deep: true, immediate: true },
);
</script>

<template>
  <!-- VISTA DE BLOQUEO EN DISPOSITIVOS MÓVILES PEQUEÑOS (<600px) -->
  <div v-if="xs" class="fill-height d-flex align-center justify-center pa-4 bg-slate-50">
    <v-card class="rounded-xl pa-6 text-center border-0 shadow-lg" elevation="4" max-width="420">
      <v-avatar color="warning" variant="tonal" size="80" class="mb-4">
        <v-icon color="warning" size="48">mdi-cellphone-remove</v-icon>
      </v-avatar>
      <h2 class="text-h5 font-weight-black mb-2 text-slate-800">Vista no disponible</h2>
      <p class="text-body-2 text-slate-600 mb-6" style="line-height: 1.5;">
        La matriz de gestión MPP no está disponible en dispositivos móviles pequeños.
        Utiliza una tablet o computadora para editar el diagrama de flujo.
      </p>
      <v-btn
        color="primary"
        variant="tonal"
        block
        class="rounded-lg font-weight-bold"
        prepend-icon="mdi-arrow-left"
        @click="goBack"
      >
        Volver
      </v-btn>
    </v-card>
  </div>

  <div v-else class="matrix-designer fill-height d-flex flex-column bg-transparent" style="width: 100%; max-width: 100%; overflow: hidden;">
    <!-- TOOLBAR SUPERIOR CORPORATIVO (ESTÁNDAR MOF - AMPLIO, HOMOLOGADO Y SIEMPRE VISIBLE) -->
    <v-card elevation="2" class="ma-3 mb-2 rounded-xl border pa-4 bg-white flex-shrink-0 overflow-hidden">
      <!-- Fila 1: Identificación y Estado -->
      <div class="d-flex align-center justify-space-between flex-wrap ga-3">
        <div class="d-flex align-center ga-3">
          <v-btn
            icon="mdi-arrow-left"
            variant="tonal"
            color="primary"
            size="small"
            class="rounded-lg"
            :loading="isSaving"
            @click="goBack"
            title="Volver a Configuración"
          ></v-btn>
          <v-divider vertical class="my-1"></v-divider>
          <v-avatar color="primary-lighten-5" class="rounded-lg" size="40">
            <v-icon color="primary" size="22">mdi-matrix</v-icon>
          </v-avatar>
          <div>
            <div class="text-subtitle-1 font-weight-bold text-slate-800 leading-tight uppercase">
              {{ procesoNombre }}
            </div>
            <div class="d-flex align-center ga-2 mt-0.5">
              <span class="text-caption text-grey-darken-1">{{ procedimientoNombre }}</span>
              <v-chip size="x-small" color="primary" variant="tonal" class="font-weight-bold">v{{ procedimientoVersion }}</v-chip>
            </div>
          </div>
        </div>

        <div class="d-flex align-center ga-3">
          <v-chip v-if="pendingCount" size="small" color="warning" variant="tonal" class="font-weight-bold text-uppercase">
            <v-icon start size="14">mdi-progress-upload</v-icon>
            Cambios sin guardar: {{ pendingCount }}
          </v-chip>
          <v-chip v-else-if="lastSaved" size="small" color="success" variant="tonal" class="font-weight-bold text-uppercase">
            <v-icon start size="14">mdi-check-circle</v-icon>
            Sincronizado: {{ lastSaved }}
          </v-chip>

          <div class="d-flex align-center ga-2">
            <span class="text-caption font-weight-bold text-uppercase text-grey-darken-1">Estado:</span>
            <EstadoVersionSelector
              :procedimiento-id="Number(procedimientoId)"
              :estado="procedimientoEstadoVersion"
              :before-change="beforeEstadoChange"
              @changed="onEstadoCambiado"
              @error="onEstadoError"
            />
          </div>
        </div>
      </div>

      <!-- Separador homogéneo -->
      <v-divider class="my-3"></v-divider>

      <!-- Fila 2: Acciones Operativas y Botones de la Matriz -->
      <div class="d-flex align-center justify-space-between flex-wrap ga-2">
        <div class="d-flex align-center ga-2 flex-wrap">
          <v-btn
            color="primary"
            variant="flat"
            size="small"
            prepend-icon="mdi-plus"
            class="rounded-lg font-weight-bold text-none shadow-sm"
            :disabled="soloLectura"
            @click="addRow"
          >
            Agregar Operación
          </v-btn>

          <v-tooltip text="Deshacer (Ctrl+Z)" location="bottom">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-bind="tipProps"
                icon="mdi-undo"
                variant="tonal"
                color="secondary"
                size="small"
                class="rounded-lg"
                aria-label="Deshacer"
                :disabled="soloLectura || !canUndo"
                @click="undoMatrix"
              ></v-btn>
            </template>
          </v-tooltip>

          <v-tooltip text="Rehacer (Ctrl+Y)" location="bottom">
            <template #activator="{ props: tipProps }">
              <v-btn
                v-bind="tipProps"
                icon="mdi-redo"
                variant="tonal"
                color="secondary"
                size="small"
                class="rounded-lg"
                aria-label="Rehacer"
                :disabled="soloLectura || !canRedo"
                @click="redoMatrix"
              ></v-btn>
            </template>
          </v-tooltip>

          <v-btn
            color="primary"
            variant="tonal"
            size="small"
            prepend-icon="mdi-plus-box-multiple"
            class="rounded-lg font-weight-bold text-none"
            @click="showCreateAction = true"
          >
            Nuevo Verbo / Acción
          </v-btn>

          <v-btn
            color="info"
            variant="tonal"
            size="small"
            prepend-icon="mdi-account-multiple-plus"
            class="rounded-lg font-weight-bold text-none"
            @click="showLaneManager = true"
          >
            Gestionar Unidades
          </v-btn>
        </div>

        <div class="d-flex align-center ga-2 flex-wrap">
          <v-btn
            color="secondary"
            variant="tonal"
            size="small"
            prepend-icon="mdi-eye-outline"
            class="rounded-lg font-weight-bold text-none"
            @click="showPreview = true"
          >
            Vista Previa
          </v-btn>

          <v-btn
            color="success"
            variant="flat"
            size="small"
            prepend-icon="mdi-check-decagram"
            class="rounded-lg font-weight-bold text-none"
            :loading="isSaving"
            @click="goFinalize"
          >
            Finalizar Flujo
          </v-btn>

          <v-chip
            v-if="!soloLectura"
            size="small"
            color="primary"
            variant="flat"
            class="text-uppercase px-3 font-weight-bold text-caption ml-1"
          >
            Auto-Fila Activo
          </v-chip>
        </div>
      </div>

      <v-alert
        v-if="soloLectura"
        type="info"
        variant="tonal"
        density="compact"
        class="mt-3"
        icon="mdi-lock-outline"
      >
        El procedimiento está en estado <strong>{{ procedimientoEstadoVersion }}</strong>: la matriz es de solo lectura.
        <template v-if="procedimientoEstadoVersion === 'Aprobado' || procedimientoEstadoVersion === 'Renovado'">
          Para cambiarla, cree una nueva versión desde el historial.
        </template>
      </v-alert>
    </v-card>

    <!-- ÁREA DE LA MATRIZ CON SCROLL UNIFICADO -->
    <div class="flex-grow-1 pa-2 bg-slate-50 overflow-auto" ref="matrixEditorContainer" style="width: 100%; box-sizing: border-box;">
      <div class="editor-scroll-wrapper" style="position: relative; display: inline-block; min-width: 1200px; width: max-content;">

        <table class="mpp-matrix-table" style="position: relative; z-index: 2; width: 100%; min-width: 1200px;">
        <thead>
          <tr>
            <th rowspan="2" class="sticky-col nro-col">Nro</th>
            <th rowspan="2" class="data-col">Requisitos (Entrada)</th>
            <th colspan="2" class="text-center group-header">Operaciones</th>
            <th rowspan="2" class="data-col">
              Documento o Material de Referencia
            </th>
            <th rowspan="2" class="data-col">Riesgos</th>
            <th rowspan="2" class="data-col">Controles</th>
            <th rowspan="2" class="data-col">
              Documento, Registro o Disposición Resultante (Salida)
            </th>
            <th rowspan="2" class="plazo-col">Plazo [días]</th>
            <th class="solicitante-header text-center">Solicitante</th>

            <th
              v-for="group in swimlaneGroups"
              :key="group.id"
              :colspan="group.cargos.length"
              class="text-center swimlane-header"
            >
              {{ group.name }}
            </th>

            <th class="accion-header text-center border-left-bold">Acción</th>
            <th rowspan="2" width="40"></th>
          </tr>
          <tr>
            <th class="sub-header text-center">Actividades</th>
            <th class="sub-header text-center">Tareas</th>
            <th class="sub-header solicitante-sub text-center">
              Persona / Unidad Solicitante
            </th>

            <th
              v-for="(cargo, cargoIdx) in allDisplayCargos"
              :key="cargoColumnKey(cargo, cargoIdx)"
              class="cargo-header text-center"
            >
              {{ cargo.nombre }}
            </th>

            <th class="sub-header accion-sub text-center border-left-bold">
              Verbo
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in rows" :key="row.id">
            <td
              class="text-center font-weight-bold sticky-col nro-col"
              style="vertical-align: middle"
            >
              <div class="d-flex flex-column align-center">
                <span>{{ row.nro }}</span>
                <v-progress-circular
                  v-if="row.status === 'saving'"
                  indeterminate
                  size="12"
                  width="2"
                  color="primary"
                  class="mt-1"
                ></v-progress-circular>
                <v-icon
                  v-if="row.status === 'saved'"
                  color="success"
                  size="14"
                  class="mt-1"
                  >mdi-check-circle</v-icon
                >
                <v-icon
                  v-if="row.status === 'error'"
                  color="error"
                  size="14"
                  class="mt-1"
                  >mdi-alert-circle</v-icon
                >
              </div>
            </td>
            <td>
              <textarea
                :readonly="soloLectura"
                v-model="row.requisitos"
                class="cell-textarea"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td class="bg-grey-lighten-4">
              <textarea
                :readonly="soloLectura"
                v-model="row.actividad"
                class="cell-textarea font-weight-bold"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td>
              <textarea
                :readonly="soloLectura"
                v-model="row.tarea"
                class="cell-textarea font-weight-medium"
                placeholder="Descripción de la tarea..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td>
              <textarea
                :readonly="soloLectura"
                v-model="row.referencia"
                class="cell-textarea"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td>
              <textarea
                :readonly="soloLectura"
                v-model="row.riesgo"
                class="cell-textarea"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td>
              <textarea
                :readonly="soloLectura"
                v-model="row.control"
                class="cell-textarea"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td>
              <textarea
                :readonly="soloLectura"
                v-model="row.salida"
                class="cell-textarea"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>
            <td>
              <input
                :readonly="soloLectura"
                type="number"
                v-model.number="row.plazo"
                class="cell-input-number text-center"
              />
            </td>
            <td class="bg-blue-lighten-5">
              <textarea
                :readonly="soloLectura"
                v-model="row.solicitante"
                class="cell-textarea"
                placeholder="..."
                @input="adjustHeight"
              ></textarea>
            </td>

            <td
              v-for="(cargo, cargoIdx) in allDisplayCargos"
              :key="cargoColumnKey(cargo, cargoIdx)"
              class="text-center diagram-cell"
              @click="handleCellClick(row, cargo)"
            >
              <div
                v-if="shouldShowFlowNode(row, cargo)"
                class="cell-flow-node-wrap"
              >
                <div
                  class="cell-flow-node"
                  :data-row-nro="row.nro"
                  :class="[
                    getActionVisuals(row.accionId).codigoFigura,
                    getNodeSizeClass(
                      row.texto_figura,
                      getActionVisuals(row.accionId).codigoFigura,
                    ),
                  ]"
                  :style="{ backgroundColor: getActionVisuals(row.accionId).colorHex }"
                >
                  <div class="cell-flow-text-wrapper">
                    <div class="cell-flow-text-grid">
                      <span class="cell-flow-text-mirror" aria-hidden="true">{{ (row.texto_figura || 'Escribir...') + ' ' }}</span>
                      <textarea
                        :readonly="soloLectura"
                        v-model="row.texto_figura"
                        class="cell-flow-textarea"
                        placeholder="Escribir..."
                        rows="1"
                        @click.stop
                      ></textarea>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Botón compacto en esquina libre de la celda solo para rombos -->
              <v-tooltip
                v-if="
                  shouldShowFlowNode(row, cargo) &&
                  getActionVisuals(row.accionId).codigoFigura === 'rombo'
                "
                text="Configurar rutas IF / ELSE"
                location="top"
              >
                <template #activator="{ props: tipProps }">
                  <button
                    type="button"
                    v-bind="tipProps"
                    class="condicion-open-btn"
                    :class="hasCondicionConfigured(row) ? 'is-configured' : 'is-pending'"
                    @click.stop="openCondicionPanel(row)"
                  >
                    <v-icon size="12">mdi-source-branch</v-icon>
                    <span>{{ hasCondicionConfigured(row) ? 'IF' : 'IF/ELSE' }}</span>
                  </button>
                </template>
              </v-tooltip>

              <div
                v-if="!shouldShowFlowNode(row, cargo)"
                class="empty-lane-placeholder"
              >
                <v-icon size="16" class="empty-lane-icon">mdi-plus-circle-outline</v-icon>
                <span class="empty-lane-text">Asignar figura</span>
              </div>
            </td>
            <td
              class="bg-indigo-lighten-5 border-left-bold"
              style="vertical-align: middle"
            >
              <v-select
                v-model="row.accionId"
                :readonly="soloLectura"
                :items="mppStore.acciones"
                item-title="nombre_accion"
                item-value="id_accion"
                density="compact"
                variant="plain"
                hide-details
                placeholder="Verbo"
                class="px-2"
              >
                <template v-slot:item="{ props, item }">
                  <v-list-item v-bind="props">
                    <template v-slot:prepend>
                      <v-icon :color="getActionVisuals(item.raw.id_accion).color" size="18" class="mr-2">
                        {{ getActionVisuals(item.raw.id_accion).icon }}
                      </v-icon>
                    </template>
                  </v-list-item>
                </template>
                <template v-slot:selection="{ item }">
                  <div class="d-flex align-center">
                    <v-icon :color="getActionVisuals(item.raw.id_accion).color" size="14" class="mr-1">
                      {{ getActionVisuals(item.raw.id_accion).icon }}
                    </v-icon>
                    <span class="text-caption font-weight-bold">{{ item.raw.nombre_accion }}</span>
                  </div>
                </template>
              </v-select>
            </td>

            <td class="text-center" style="vertical-align: middle">
              <v-btn
                icon="mdi-delete-outline"
                variant="text"
                color="error"
                size="x-small"
                @click="removeRow(index)"
                :disabled="rows.length === 1 || soloLectura"
              ></v-btn>
            </td>
          </tr>
        </tbody>
      </table>

      <!-- SVG para conectar nodos en el editor directo (Sólido y Elegante) -->
      <svg
        v-if="allDisplayCargos.length > 0"
        style="
          position: absolute;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          z-index: 5;
        "
      >
        <defs>
          <marker
            id="editor-arrow"
            viewBox="0 0 12 12"
            refX="11"
            refY="6"
            markerWidth="9"
            markerHeight="9"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M2 2 L11 6 L2 10 Z" fill="#028191" />
          </marker>
          <marker
            id="editor-arrow-return"
            viewBox="0 0 12 12"
            refX="11"
            refY="6"
            markerWidth="9"
            markerHeight="9"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M2 2 L11 6 L2 10 Z" fill="#d97706" />
          </marker>
          <marker
            id="editor-arrow-if"
            viewBox="0 0 12 12"
            refX="11"
            refY="6"
            markerWidth="9"
            markerHeight="9"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M2 2 L11 6 L2 10 Z" fill="#16a34a" />
          </marker>
          <marker
            id="editor-arrow-else"
            viewBox="0 0 12 12"
            refX="11"
            refY="6"
            markerWidth="9"
            markerHeight="9"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M2 2 L11 6 L2 10 Z" fill="#dc2626" />
          </marker>
        </defs>
        <path
          v-for="(path, i) in editorConnectionPaths"
          :key="'ep-' + i"
          :d="path.path"
          :stroke="path.color"
          :stroke-dasharray="path.dashed ? '6 4' : undefined"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          fill="none"
          :marker-end="
            path.markerEnd ||
            (path.isReturn
              ? 'url(#editor-arrow-return)'
              : 'url(#editor-arrow)')
          "
        />
        <g
          v-for="(path, i) in editorConnectionPaths"
          :key="'el-' + i"
        >
          <template v-if="path.label && path.labelX != null && path.labelY != null">
            <rect
              :x="path.labelX - (path.label.length > 3 ? 22 : 13)"
              :y="path.labelY - 9"
              :width="path.label.length > 3 ? 44 : 26"
              height="16"
              rx="8"
              :fill="path.color"
              stroke="#ffffff"
              stroke-width="1.5"
            />
            <text
              :x="path.labelX"
              :y="path.labelY + 2.5"
              fill="#ffffff"
              font-size="9"
              font-weight="800"
              text-anchor="middle"
              font-family="system-ui, -apple-system, sans-serif"
            >
              {{ path.label }}
            </text>
          </template>
        </g>
      </svg>
      </div>
    </div>

    <!-- MODAL GESTOR DE CARRILES (HOMOLOGADO MOF) -->
    <v-dialog v-model="showLaneManager" max-width="900">
      <v-card class="rounded-xl overflow-hidden">
        <!-- ENCABEZADO DEL MODAL (ESTÁNDAR MOF HOMOLOGADO) -->
        <v-card-title class="text-h6 font-weight-bold d-flex align-center justify-space-between">
          <div class="d-flex align-center">
            <v-icon color="primary" class="mr-2">mdi-account-multiple-plus-outline</v-icon>
            <span>GESTIÓN DE CARRILES INSTITUCIONALES</span>
          </div>
          <v-btn icon="mdi-close" variant="text" size="small" density="comfortable" @click="showLaneManager = false"></v-btn>
        </v-card-title>

        <div class="lane-manager-container">
          <div class="lane-manager-units">
            <div class="pa-4 bg-slate-50">
              <v-text-field
                v-model="unitSearch"
                placeholder="Buscar unidad..."
                density="compact"
                variant="outlined"
                hide-details
                prepend-inner-icon="mdi-magnify"
                bg-color="surface"
              ></v-text-field>
            </div>
            <v-list density="compact" class="flex-grow-1 overflow-y-auto">
              <v-list-item
                v-for="u in filteredUnits"
                :key="u.id_unidad"
                :active="selectedUnitId === u.id_unidad"
                @click="selectedUnitId = u.id_unidad"
                color="primary"
              >
                <v-list-item-title class="text-caption font-weight-bold">{{
                  u.nombre || u.nombre_unidad
                }}</v-list-item-title>
                <template v-slot:append>
                  <v-badge
                    v-if="
                      u.cargos?.some((c) =>
                        selectedCargoKeys.includes(`${u.id_unidad || u.id}:${c.id_cargo}`),
                      )
                    "
                    color="info"
                    dot
                    inline
                  ></v-badge>
                </template>
              </v-list-item>
            </v-list>
          </div>

          <div class="lane-manager-cargos bg-slate-50">
            <div v-if="selectedUnitId" class="pa-4">
              <div class="text-overline font-weight-black mb-2 text-primary">
                Seleccionar Cargos
              </div>
              <v-list density="compact" class="rounded-lg border bg-surface">
                <v-list-item
                  v-for="c in activeUnitCargos"
                  :key="c.id_cargo"
                  @click="toggleCargo(c.id_cargo, selectedUnitId)"
                >
                  <template v-slot:prepend>
                    <v-checkbox-btn
                      :model-value="selectedCargoKeys.includes(`${selectedUnitId}:${c.id_cargo}`)"
                      color="primary"
                    ></v-checkbox-btn>
                  </template>
                  <v-list-item-title class="text-body-2">{{
                    c.nombre
                  }}</v-list-item-title>
                </v-list-item>
              </v-list>
            </div>
            <div
              v-else
              class="fill-height d-flex align-center justify-center text-grey-darken-1 text-center pa-10"
            >
              <div>
                <v-icon size="64" color="grey-lighten-2"
                  >mdi-office-building-outline</v-icon
                >
                <p class="mt-4 text-body-2">
                  Haz clic en una unidad para ver sus cargos disponibles
                </p>
              </div>
            </div>
          </div>

          <div class="lane-manager-active-cols bg-surface">
            <div
              class="pa-4 text-overline font-weight-black border-bottom bg-slate-50"
            >
              Columnas Activas
            </div>
            <v-list density="compact" class="flex-grow-1 overflow-y-auto">
              <v-list-item
                v-for="(cargo, cargoIdx) in allDisplayCargos"
                :key="cargoColumnKey(cargo, cargoIdx)"
                class="px-2 border-bottom"
              >
                <v-list-item-title
                  style="font-size: 0.65rem"
                  class="font-weight-bold text-truncate"
                  >{{ cargo.nombre }}</v-list-item-title
                >
                <v-list-item-subtitle
                  style="font-size: 0.6rem"
                  class="text-truncate"
                  >{{ cargo.unitName }}</v-list-item-subtitle
                >
                <template v-slot:append>
                  <v-btn
                    icon="mdi-close-circle-outline"
                    variant="text"
                    size="x-small"
                    color="error"
                    @click="toggleCargo(cargo.id_cargo, cargo.unitId)"
                  ></v-btn>
                </template>
              </v-list-item>
            </v-list>
          </div>
        </div>
        <v-divider></v-divider>
        <v-card-actions class="pa-4">
          <v-spacer></v-spacer>
          <v-btn
            color="primary"
            variant="flat"
            class="rounded-lg font-weight-bold text-uppercase text-caption px-6"
            @click="showLaneManager = false"
            >Cerrar y Actualizar Matriz</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- MODAL REGISTRO RÁPIDO DE ACCIÓN / VERBO (HOMOLOGADO MOF) -->
    <v-dialog v-model="showCreateAction" max-width="580" transition="dialog-bottom-transition">
      <v-card class="rounded-xl overflow-hidden">
        <!-- ENCABEZADO DEL MODAL (ESTÁNDAR MOF HOMOLOGADO) -->
        <v-card-title class="text-h6 font-weight-bold d-flex align-center justify-space-between">
          <div class="d-flex align-center">
            <v-icon color="primary" class="mr-2">mdi-play-network-outline</v-icon>
            <span>NUEVO VERBO / ACCIÓN</span>
          </div>
          <v-btn icon="mdi-close" variant="text" size="small" density="comfortable" @click="showCreateAction = false"></v-btn>
        </v-card-title>

        <v-card-text class="px-6 py-4">
          <v-row dense class="ga-y-3">
            <v-col cols="12">
              <v-text-field
                v-model="newActionName"
                label="Nombre de la Acción (Verbo)"
                placeholder="Ej: Autorizar, Revisar, Registrar, Aprobar"
                variant="outlined"
                density="compact"
                prepend-inner-icon="mdi-format-title"
                :rules="[rules.required]"
                hide-details="auto"
              ></v-text-field>
            </v-col>

            <v-col cols="12" class="mt-1">
              <FiguraSelect
                v-model="newActionFiguraId"
                :items="mppStore.figuras"
                label="Figura Geométrica en Diagrama"
                density="compact"
                hide-details="auto"
              />
            </v-col>

            <!-- VISTA PREVIA INTERACTIVA DE LA FIGURA -->
            <v-col cols="12" class="mt-2">
              <div class="pa-4 rounded-xl border d-flex flex-column align-center justify-center bg-slate-50">
                <div class="text-caption font-weight-bold text-grey-darken-1 text-uppercase mb-2 align-self-start">
                  Vista Previa en el Flujograma
                </div>
                
                <div v-if="selectedFiguraVisuals" class="d-flex align-center ga-4 py-2">
                  <div class="preview-slot">
                    <FiguraShapePreview :codigo="selectedFiguraCodigo" size="md" />
                  </div>
                  <div>
                    <div class="text-subtitle-2 font-weight-bold text-slate-800">
                      {{ newActionName || "Nombre de la Acción" }}
                    </div>
                    <div class="text-caption text-grey-darken-1">
                      Forma: <strong class="text-primary">{{ selectedFiguraNombre }}</strong>
                    </div>
                  </div>
                </div>

                <div v-else class="d-flex align-center ga-2 py-3 text-grey">
                  <v-icon size="20" color="grey-lighten-1">mdi-shape-outline</v-icon>
                  <span class="text-caption font-italic">Seleccione una figura para previsualizar el nodo del diagrama</span>
                </div>
              </div>
            </v-col>
          </v-row>
        </v-card-text>

        <!-- BOTONES DE ACCIÓN HOMOLOGADOS -->
        <v-card-actions class="px-6 pb-4 pt-1">
          <v-spacer></v-spacer>

          <v-btn
            color="primary"
            variant="outlined"
            class="rounded-lg font-weight-bold text-uppercase text-caption mr-2"
            @click="showCreateAction = false"
          >
            Cancelar
          </v-btn>

          <v-btn
            color="primary"
            variant="flat"
            class="rounded-lg font-weight-bold text-uppercase text-caption px-6"
            @click="createQuickAction"
            :loading="isSavingAction"
            :disabled="!newActionName || !newActionFiguraId"
          >
            Guardar Acción
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- MODAL CONDICIÓN IF/ELSE (Rombo) — popup visual (HOMOLOGADO MOF) -->
    <v-dialog v-model="showCondicionPanel" max-width="1020" scrollable>
      <v-card class="rounded-xl overflow-hidden">
        <v-card-title class="text-h6 font-weight-bold d-flex align-center justify-space-between">
          <div class="d-flex align-center">
            <v-icon color="warning" class="mr-2">mdi-rhombus-split</v-icon>
            <span>CONDICIÓN IF/ELSE</span>
            <v-chip v-if="condicionRow" size="small" color="warning" variant="tonal" class="ml-2 font-weight-bold">
              Paso {{ condicionRow.nro }}
            </v-chip>
          </div>
          <v-btn icon="mdi-close" variant="text" size="small" density="comfortable" @click="showCondicionPanel = false"></v-btn>
        </v-card-title>

        <v-card-text class="pa-0" :class="{ 'opacity-50': isLoadingCondicion }">
          <div class="condicion-dialog-grid">
            <!-- Panel izquierdo: expresión / tipo -->
            <div class="condicion-panel-left pa-6">
              <v-select
                v-model="condicionForm.tipo_condicion"
                :items="tipoCondicionOptions"
                item-title="title"
                item-value="value"
                label="Tipo de condición"
                variant="outlined"
                density="compact"
                class="mb-5"
                hide-details
              ></v-select>
              <v-textarea
                v-model="condicionForm.expresion_condicion"
                label="Expresión de la condición"
                placeholder="Ej: ¿Documento aprobado?"
                variant="outlined"
                density="compact"
                rows="3"
                class="mb-5"
                hide-details
              ></v-textarea>
              <v-text-field
                v-model.number="condicionForm.orden"
                label="Orden"
                type="number"
                variant="outlined"
                density="compact"
                class="mb-6"
                hide-details
              ></v-text-field>

              <div class="text-caption font-weight-bold text-medium-emphasis mb-4">
                Destinos (cualquier paso)
              </div>
              <v-select
                :model-value="condicionForm.id_tarea_siguiente_if"
                :items="condicionDestinoOptions"
                item-title="title"
                item-value="value"
                label="IF (SÍ) → figura destino"
                variant="outlined"
                density="compact"
                class="mb-4"
                clearable
                hide-details
                prepend-inner-icon="mdi-check-circle"
                @update:model-value="(v) => onSelectCondicionDestino('if', v)"
              ></v-select>
              <v-select
                :model-value="condicionForm.id_tarea_siguiente_else"
                :items="condicionDestinoOptions"
                item-title="title"
                item-value="value"
                label="ELSE (NO) → figura destino"
                variant="outlined"
                density="compact"
                class="mb-4"
                clearable
                hide-details
                prepend-inner-icon="mdi-close-circle"
                @update:model-value="(v) => onSelectCondicionDestino('else', v)"
              ></v-select>

              <div class="d-flex flex-column ga-3 mb-4">
                <v-chip
                  v-if="condicionForm.id_tarea_siguiente_if"
                  color="success"
                  variant="tonal"
                  prepend-icon="mdi-check-circle"
                  closable
                  class="align-self-start condicion-summary-chip"
                  @click:close="clearCondicionRoute('if')"
                >
                  <span class="condicion-summary-text">
                    IF: {{ getTareaLabelById(condicionForm.id_tarea_siguiente_if) }}
                  </span>
                </v-chip>
                <v-chip
                  v-if="condicionForm.id_tarea_siguiente_else"
                  color="error"
                  variant="tonal"
                  prepend-icon="mdi-close-circle"
                  closable
                  class="align-self-start condicion-summary-chip"
                  @click:close="clearCondicionRoute('else')"
                >
                  <span class="condicion-summary-text">
                    ELSE: {{ getTareaLabelById(condicionForm.id_tarea_siguiente_else) }}
                  </span>
                </v-chip>
              </div>

              <v-alert
                type="info"
                variant="tonal"
                density="compact"
                class="mt-3 text-caption"
              >
                Puedes apuntar IF/ELSE a <strong>cualquier</strong> figura del flujo:
                anteriores (↑ −1, −2…), siguientes (+1, +2…) o saltos. Usa el select
                o haz clic en el nodo del diagrama.
              </v-alert>
            </div>

            <!-- Panel derecho: mini diagrama -->
            <div class="condicion-panel-right pa-4">
              <div class="d-flex align-center flex-wrap ga-2 mb-3">
                <span class="text-caption font-weight-bold text-medium-emphasis mr-1">
                  Ruta activa:
                </span>
                <v-btn-toggle
                  v-model="rutaActiva"
                  mandatory
                  density="compact"
                  color="primary"
                  divided
                  class="condicion-ruta-toggle"
                >
                  <v-btn value="if" color="success" variant="flat" size="small">
                    <v-icon start size="16">mdi-arrow-right-bold</v-icon>
                    IF (verde)
                  </v-btn>
                  <v-btn value="else" color="error" variant="flat" size="small">
                    <v-icon start size="16">mdi-arrow-right-bold</v-icon>
                    ELSE (rojo)
                  </v-btn>
                </v-btn-toggle>
              </div>

              <div
                ref="condicionDiagramRef"
                class="condicion-diagram"
                @scroll="recalculateCondicionConnections"
              >
                <svg class="condicion-diagram-svg" aria-hidden="true">
                  <defs>
                    <marker
                      id="cond-arrow-if"
                      viewBox="0 0 12 12"
                      markerWidth="9"
                      markerHeight="9"
                      markerUnits="userSpaceOnUse"
                      refX="11"
                      refY="6"
                      orient="auto"
                    >
                      <path d="M2 2 L11 6 L2 10 Z" fill="#16a34a" />
                    </marker>
                    <marker
                      id="cond-arrow-else"
                      viewBox="0 0 12 12"
                      markerWidth="9"
                      markerHeight="9"
                      markerUnits="userSpaceOnUse"
                      refX="11"
                      refY="6"
                      orient="auto"
                    >
                      <path d="M2 2 L11 6 L2 10 Z" fill="#dc2626" />
                    </marker>
                  </defs>
                  <path
                    v-for="(p, i) in condicionConnectionPaths"
                    :key="'cpath-' + i"
                    :d="p.path"
                    fill="none"
                    :stroke="p.color"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    :marker-end="p.color === '#16a34a' ? 'url(#cond-arrow-if)' : 'url(#cond-arrow-else)'"
                  />
                  <g
                    v-for="(p, i) in condicionConnectionPaths"
                    :key="'clabel-' + i"
                  >
                    <rect
                      :x="p.labelX - 14"
                      :y="p.labelY - 9"
                      width="28"
                      height="18"
                      rx="9"
                      :fill="p.color"
                      stroke="#ffffff"
                      stroke-width="1.5"
                    />
                    <text
                      :x="p.labelX"
                      :y="p.labelY + 3.5"
                      fill="#ffffff"
                      font-size="10"
                      font-weight="800"
                      text-anchor="middle"
                      font-family="system-ui, -apple-system, sans-serif"
                    >
                      {{ p.label }}
                    </text>
                  </g>
                </svg>

                <div
                  v-for="node in condicionDiagramNodes"
                  :key="node.tareaId || `row-${node.nro}`"
                  class="condicion-node-row"
                >
                  <div
                    class="cell-flow-node-wrap condicion-node"
                    :class="{
                      'is-origin': node.isOrigin,
                      'is-if-target': node.isIfTarget,
                      'is-else-target': node.isElseTarget,
                      'is-selectable': node.isSelectable,
                      'is-unsaved': node.isUnsaved,
                    }"
                    :data-tarea-id="node.tareaId"
                    @click="node.isSelectable && assignCondicionNode(node.tareaId)"
                  >
                    <div class="condicion-node-nro text-caption font-weight-bold">
                      {{ node.nro }}
                    </div>

                    <div
                      class="cell-flow-node"
                      :class="node.codigoFigura"
                      :title="node.label"
                      :style="{
                        backgroundColor: node.isUnsaved ? '#94a3b8' : node.colorHex,
                      }"
                    >
                      <div class="cell-flow-text-wrapper">
                        <span class="condicion-node-label font-weight-bold">
                          {{ node.label }}
                        </span>
                      </div>
                    </div>

                    <v-chip
                      v-if="node.isOrigin"
                      class="condicion-node-badge"
                      size="x-small"
                      color="orange-darken-2"
                      variant="flat"
                    >
                      Origen
                    </v-chip>
                    <v-chip
                      v-else-if="node.isIfTarget"
                      class="condicion-node-badge"
                      size="x-small"
                      color="success"
                      variant="flat"
                    >
                      IF
                    </v-chip>
                    <v-chip
                      v-else-if="node.isElseTarget"
                      class="condicion-node-badge"
                      size="x-small"
                      color="error"
                      variant="flat"
                    >
                      ELSE
                    </v-chip>
                    <v-chip
                      v-else-if="node.isUnsaved"
                      class="condicion-node-badge"
                      size="x-small"
                      color="grey"
                      variant="flat"
                    >
                      Sin guardar
                    </v-chip>
                    <v-chip
                      v-else
                      class="condicion-node-rel"
                      size="x-small"
                      variant="tonal"
                      color="primary"
                    >
                      {{ node.relativeHint }}
                    </v-chip>
                  </div>
                </div>

                <div
                  v-if="!condicionDiagramNodes.length"
                  class="text-center text-grey pa-8 text-caption"
                >
                  No hay figuras en la matriz para conectar.
                </div>
              </div>
            </div>
          </div>
        </v-card-text>

        <v-divider></v-divider>
        <v-card-actions class="pa-3">
          <v-btn
            v-if="condicionForm.id_condicion"
            color="error"
            variant="text"
            class="rounded-lg font-weight-bold text-uppercase text-caption"
            @click="deleteCondicionPanel"
            :loading="isSavingCondicion"
          >
            Eliminar
          </v-btn>
          <v-spacer></v-spacer>
          <v-btn
            color="primary"
            variant="outlined"
            class="rounded-lg font-weight-bold text-uppercase text-caption mr-2"
            @click="showCondicionPanel = false"
          >
            Cerrar
          </v-btn>
          <v-btn
            color="orange-darken-2"
            variant="flat"
            class="rounded-lg font-weight-bold text-uppercase text-caption px-4"
            @click="saveCondicionPanel"
            :loading="isSavingCondicion || isLoadingCondicion"
          >
            Guardar
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- DIÁLOGO DE PREVISUALIZACIÓN (HOMOLOGADO MOF) -->
    <v-dialog v-model="showPreview" max-width="950">
      <v-card class="rounded-xl overflow-hidden">
        <v-card-title class="text-h6 font-weight-bold d-flex align-center justify-space-between flex-wrap ga-2">
          <div class="d-flex align-center">
            <v-icon color="primary" class="mr-2">mdi-chart-timeline-variant-shimmer</v-icon>
            <span>VISTA PREVIA DEL FLUJOGRAMA (SWIMLANES)</span>
          </div>
          <div class="d-flex align-center ga-2">
            <v-btn
              variant="tonal"
              color="primary"
              size="small"
              class="font-weight-bold rounded-lg text-uppercase text-caption"
              prepend-icon="mdi-image-outline"
              @click="exportDiagramPng"
              :disabled="allDisplayCargos.length === 0"
            >
              PNG
            </v-btn>
            <v-btn
              variant="tonal"
              color="primary"
              size="small"
              class="font-weight-bold rounded-lg text-uppercase text-caption"
              prepend-icon="mdi-file-pdf-box"
              @click="exportDiagramPdf"
              :disabled="allDisplayCargos.length === 0"
            >
              PDF
            </v-btn>
            <v-btn icon="mdi-close" variant="text" size="small" density="comfortable" @click="showPreview = false"></v-btn>
          </div>
        </v-card-title>

        <div class="pa-8 bg-slate-50 overflow-y-auto" style="max-height: 75vh">
          <div 
            ref="diagramContainer"
            class="pa-8 bg-surface rounded-lg border overflow-x-auto"
            style="min-height: 400px; min-width: 100%;"
          >
            <!-- TÍTULO DEL DIAGRAMA -->
            <div class="text-center mb-6">
              <h2 class="text-h6 font-weight-black uppercase text-primary-darken-3 mb-1">{{ procedimientoNombre }}</h2>
              <div class="d-flex justify-center align-center">
                <v-chip size="x-small" color="primary" variant="tonal" class="font-weight-bold uppercase">{{ procesoNombre }}</v-chip>
              </div>
            </div>

            <!-- ADVERTENCIA DE CARRIL VACÍO -->
            <div v-if="allDisplayCargos.length === 0" class="text-center pa-10 text-grey-darken-1">
              <v-icon size="48" color="warning" class="mb-2">mdi-alert-circle-outline</v-icon>
              <p class="font-weight-bold">No has asignado ningún carril (Cargo) en la matriz todavía.</p>
              <p class="text-caption">Cierra esta ventana, gestiona las unidades y selecciona cargos para poder generar el diagrama.</p>
            </div>

            <!-- Contenedor alineable para SVG y Tabla -->
            <div v-else ref="scrollWrapper" class="diagram-scroll-wrapper" style="position: relative; display: inline-block; min-width: 100%;">
              <!-- TABLA DE SWIMLANES -->
              <table class="preview-swimlane-table" style="position: relative; z-index: 2;">
                <thead>
                  <!-- Fila de Unidades -->
                  <tr>
                    <th class="preview-step-header text-center">Paso</th>
                    <th
                      v-for="group in swimlaneGroups"
                      :key="group.id"
                      :colspan="group.cargos.length"
                      class="preview-unit-header text-center"
                    >
                      {{ group.name }}
                    </th>
                  </tr>
                  <!-- Fila de Cargos -->
                  <tr>
                    <th class="preview-step-subheader"></th>
                    <th
                      v-for="(cargo, cargoIdx) in allDisplayCargos"
                      :key="cargoColumnKey(cargo, cargoIdx)"
                      class="preview-cargo-header text-center"
                    >
                      {{ cargo.nombre }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in rows" :key="row.id">
                    <!-- Número de Paso -->
                    <td class="text-center font-weight-bold preview-step-cell">
                      <span class="step-badge">{{ row.nro }}</span>
                    </td>
                    
                    <!-- Celdas de los carriles -->
                    <td
                      v-for="(cargo, cargoIdx) in allDisplayCargos"
                      :key="cargoColumnKey(cargo, cargoIdx)"
                      class="preview-lane-cell text-center"
                    >
                      <!-- Si este cargo es responsable, renderizar la figura (solo 1ª columna si el cargo se repite) -->
                      <div 
                        v-if="shouldShowFlowNode(row, cargo)"
                        class="preview-node d-flex align-center justify-center text-center pa-4 mx-auto"
                        :data-row-nro="row.nro"
                        :title="row.texto_figura || row.tarea || 'Sin texto'"
                        :class="[
                          getActionVisuals(row.accionId).codigoFigura,
                          getNodeSizeClass(
                            row.texto_figura || row.tarea,
                            getActionVisuals(row.accionId).codigoFigura,
                          ),
                        ]"
                        :style="{ backgroundColor: getActionVisuals(row.accionId).colorHex }"
                      >
                        <span class="preview-text font-weight-bold">
                          {{ row.texto_figura || row.tarea || 'Sin texto' }}
                        </span>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              <!-- SVG para conectar nodos (Sólido y Elegante) -->
              <svg
                style="
                  position: absolute;
                  top: 0;
                  left: 0;
                  width: 100%;
                  height: 100%;
                  pointer-events: none;
                  z-index: 5;
                "
              >
                <defs>
                  <marker
                    id="arrow"
                    viewBox="0 0 12 12"
                    refX="11"
                    refY="6"
                    markerWidth="9"
                    markerHeight="9"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M2 2 L11 6 L2 10 Z" fill="#028191" />
                  </marker>
                  <marker
                    id="arrow-return"
                    viewBox="0 0 12 12"
                    refX="11"
                    refY="6"
                    markerWidth="9"
                    markerHeight="9"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M2 2 L11 6 L2 10 Z" fill="#d97706" />
                  </marker>
                  <marker
                    id="arrow-if"
                    viewBox="0 0 12 12"
                    refX="11"
                    refY="6"
                    markerWidth="9"
                    markerHeight="9"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M2 2 L11 6 L2 10 Z" fill="#16a34a" />
                  </marker>
                  <marker
                    id="arrow-else"
                    viewBox="0 0 12 12"
                    refX="11"
                    refY="6"
                    markerWidth="9"
                    markerHeight="9"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M2 2 L11 6 L2 10 Z" fill="#dc2626" />
                  </marker>
                </defs>
                <path
                  v-for="(path, i) in connectionPaths"
                  :key="'pp-' + i"
                  :d="path.path"
                  :stroke="path.color"
                  :stroke-dasharray="path.dashed ? '6 4' : undefined"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  fill="none"
                  :marker-end="
                    path.markerEnd ||
                    (path.isReturn ? 'url(#arrow-return)' : 'url(#arrow)')
                  "
                />
                <g
                  v-for="(path, i) in connectionPaths"
                  :key="'pl-' + i"
                >
                  <template v-if="path.label && path.labelX != null && path.labelY != null">
                    <rect
                      :x="path.labelX - (path.label.length > 3 ? 22 : 13)"
                      :y="path.labelY - 9"
                      :width="path.label.length > 3 ? 44 : 26"
                      height="16"
                      rx="8"
                      :fill="path.color"
                      stroke="#ffffff"
                      stroke-width="1.5"
                    />
                    <text
                      :x="path.labelX"
                      :y="path.labelY + 2.5"
                      fill="#ffffff"
                      font-size="9"
                      font-weight="800"
                      text-anchor="middle"
                      font-family="system-ui, -apple-system, sans-serif"
                    >
                      {{ path.label }}
                    </text>
                  </template>
                </g>
              </svg>
            </div>
          </div>
        </div>
        
        <v-divider></v-divider>
        <v-card-actions class="pa-4 bg-grey-lighten-4">
          <v-spacer></v-spacer>
          <v-btn color="primary" variant="outlined" class="rounded-lg font-weight-bold text-uppercase text-caption px-6" @click="showPreview = false">Cerrar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snackbar.show" :color="snackbar.color">{{
      snackbar.text
    }}</v-snackbar>
  </div>
</template>

<style scoped>
.mpp-matrix-table {
  border-collapse: collapse;
  font-size: 0.75rem;
  background: white;
  min-width: 100%;
}
.mpp-matrix-table th,
.mpp-matrix-table td {
  border: 1px solid #cfd8dc;
  padding: 0;
}

.mpp-matrix-table th {
  background: #f8fafc;
  font-weight: 800;
  text-transform: uppercase;
  color: #1e293b;
  padding: 6px 6px;
  resize: none;
  font-size: 0.72rem;
  line-height: 1.25;
}

.cell-textarea {
  min-width: 80px;
  width: 100%;
  min-height: 36px;
  padding: 6px 8px;
  border: none;
  outline: none;
  resize: none;
  font-family: inherit;
  font-size: 0.75rem;
  line-height: 1.35;
  display: block;
  background: transparent;
  overflow: hidden;
  box-sizing: border-box;
  margin: 0;
  color: var(--mof-text-main);
}
.cell-textarea:focus {
  background: #fff;
  box-shadow: inset 0 0 0 1.5px var(--mof-turquesa);
}

.cell-input-number {
  width: 100%;
  height: 36px;
  border: none;
  outline: none;
  font-size: 0.75rem;
  color: var(--mof-text-main);
}

.group-header {
  background: #e2e8f0 !important;
  font-size: 0.7rem !important;
  font-weight: 700 !important;
}
.sub-header {
  background: #f1f5f9 !important;
  font-size: 0.65rem !important;
  font-weight: 600 !important;
  color: #475569 !important;
}

.solicitante-header {
  background: #e3f2fd !important;
  border-bottom: none !important;
  font-size: 0.7rem !important;
}
.solicitante-sub {
  background: #e3f2fd !important;
  border-top: none !important;
  font-size: 0.65rem !important;
}
.accion-header {
  background: #e8eaf6 !important;
  border-bottom: none !important;
  font-size: 0.7rem !important;
}
.accion-sub {
  background: #e8eaf6 !important;
  border-top: none !important;
  font-size: 0.65rem !important;
}

.border-left-bold {
  border-left: 2px solid var(--mof-petroleo) !important;
}

.swimlane-header {
  background: #fdfdfd !important;
  border-bottom: 2px solid var(--mof-turquesa) !important;
  color: var(--mof-turquesa) !important;
  font-size: 0.72rem !important;
  font-weight: 800 !important;
}
.cargo-header {
  background: #ffffff !important;
  font-size: 0.68rem !important;
  font-weight: 700;
  color: #334155;
  padding: 4px 6px !important;
}

.diagram-cell {
  cursor: pointer;
  background: #fcfcfc;
  transition: background 0.2s;
  border-left: 1px dashed #cbd5e1 !important;
  border-right: 1px dashed #cbd5e1 !important;
  min-width: 175px;
  padding: 20px 14px !important;
  position: relative;
  vertical-align: middle;
}
.diagram-cell:hover {
  background: #f5f3ff;
}

.empty-lane-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 64px;
  opacity: 0;
  transition: opacity 0.18s ease-in-out, background 0.18s ease-in-out;
  padding: 4px;
  border-radius: 6px;
}
.diagram-cell:hover .empty-lane-placeholder {
  opacity: 0.9;
  background: rgba(var(--v-theme-primary), 0.06);
}
.empty-lane-icon {
  color: var(--mof-turquesa);
}
.empty-lane-text {
  font-size: 0.62rem;
  font-weight: 600;
  color: var(--mof-turquesa);
}

.flow-node {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  animation: pop-in 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
}

@keyframes pop-in {
  from {
    transform: scale(0);
    opacity: 0;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}

.nro-col {
  width: 40px;
  min-width: 40px;
}
.data-col {
  width: 130px;
  min-width: 120px;
}
.plazo-col {
  width: 50px;
  min-width: 50px;
}
.uppercase {
  text-transform: uppercase;
}

.texto-figura-input :deep(.v-field__input) {
  font-size: 0.55rem !important;
  min-height: 20px !important;
  padding-top: 0 !important;
  padding-bottom: 0 !important;
  color: #64748b !important;
}
.texto-figura-input :deep(.v-label) {
  font-size: 0.5rem !important;
}

.texto-figura-input-native {
  width: 100%;
  border: none;
  outline: none;
  font-size: 0.58rem;
  color: #028191;
  background: transparent;
  font-family: inherit;
  padding: 1px 0;
  font-weight: bold;
}
.texto-figura-input-native::placeholder {
  color: #94a3b8;
  font-weight: normal;
}
.texto-figura-input-native:focus {
  color: #028191;
  background: #f8fafc;
}

/* ESTILOS DE PREVISUALIZACIÓN */
.preview-node {
  min-width: 148px;
  min-height: 56px;
  color: white;
  transition: all 0.3s ease;
  filter: drop-shadow(0 3px 6px rgba(15, 23, 42, 0.18));
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  border-radius: 8px;
  padding: 8px 12px !important;
  box-sizing: border-box;
  overflow: hidden;
}

.preview-text {
  display: block;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  max-height: 100%;
  overflow: hidden;
  font-size: 0.7rem;
  line-height: 1.2;
  overflow-wrap: break-word;
  overflow-wrap: anywhere;
  word-break: normal;
  color: white;
  text-align: center;
}

/* Formas Geométricas (Previsualización) */
.preview-node.rectangulo {
  border-radius: 8px;
  width: 148px !important;
  min-height: 58px !important;
  height: auto !important;
  max-height: 190px !important;
}

.preview-node.circulo {
  border-radius: 50% !important;
  width: 88px !important;
  height: 88px !important;
  min-width: 88px !important;
  min-height: 88px !important;
  padding: 10px !important;
}
.preview-node.circulo.node-size-md {
  width: 118px !important;
  height: 118px !important;
  min-width: 118px !important;
  min-height: 118px !important;
  padding: 14px !important;
}
.preview-node.circulo.node-size-lg {
  width: 148px !important;
  height: 148px !important;
  min-width: 148px !important;
  min-height: 148px !important;
  padding: 18px !important;
}

.preview-node.rombo {
  clip-path: polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%);
  width: 164px !important;
  height: 104px !important;
  min-width: 164px !important;
  min-height: 104px !important;
  border-radius: 0 !important;
  padding: 18px 28px !important;
}
.preview-node.rombo.node-size-md {
  width: 192px !important;
  height: 126px !important;
  min-width: 192px !important;
  min-height: 126px !important;
  padding: 24px 36px !important;
}
.preview-node.rombo.node-size-lg {
  width: 218px !important;
  height: 146px !important;
  min-width: 218px !important;
  min-height: 146px !important;
  padding: 28px 42px !important;
}

.preview-node.elipse {
  border-radius: 9999px !important;
  width: 148px !important;
  min-height: 56px !important;
  height: auto !important;
  max-height: 136px !important;
  padding: 10px 18px !important;
}

.preview-node.paralelogramo {
  clip-path: polygon(12% 0%, 100% 0%, 88% 100%, 0% 100%);
  width: 162px !important;
  min-height: 64px !important;
  height: auto !important;
  max-height: 190px !important;
  border-radius: 0 !important;
  padding: 10px 24px !important;
}

.preview-node.triangulo {
  clip-path: polygon(50% 0%, 0% 100%, 100% 100%);
  width: 138px !important;
  height: 98px !important;
  min-width: 138px !important;
  min-height: 98px !important;
  border-radius: 0 !important;
  padding: 36px 20px 8px !important;
}
.preview-node.triangulo.node-size-md {
  width: 168px !important;
  height: 120px !important;
  min-width: 168px !important;
  min-height: 120px !important;
  padding: 44px 24px 10px !important;
}
.preview-node.triangulo.node-size-lg {
  width: 196px !important;
  height: 140px !important;
  min-width: 196px !important;
  min-height: 140px !important;
  padding: 52px 28px 12px !important;
}

.preview-node.hexagono {
  clip-path: polygon(16% 0%, 84% 0%, 100% 50%, 84% 100%, 16% 100%, 0% 50%);
  width: 152px !important;
  min-height: 76px !important;
  height: auto !important;
  max-height: 180px !important;
  min-width: 152px !important;
  border-radius: 0 !important;
  padding: 12px 26px !important;
}

/* Conectores de flujo */
.flow-connector {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 25px;
  position: relative;
  justify-content: center;
  width: 100%;
}
.flow-connector .line {
  width: 2px;
  height: 100%;
  background: #cbd5e1;
}
.flow-connector .arrow {
  position: absolute;
  bottom: -4px;
  background: white;
  border-radius: 50%;
}

/* Estilos de figuras en la celda de la matriz */
.cell-flow-node {
  margin: 0 auto;
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  transition: transform 0.2s ease;
  box-sizing: border-box;
  overflow: hidden;
}

.cell-flow-text-wrapper {
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  overflow: hidden;
  box-sizing: border-box;
}

.cell-flow-node.rectangulo {
  border-radius: 6px !important;
  width: 118px !important;
  min-width: 118px !important;
  min-height: 56px !important;
  height: auto !important;
  max-height: 168px !important;
  padding: 6px 8px;
}

.cell-flow-node.rectangulo .cell-flow-text-wrapper {
  width: 100%;
  min-height: 44px;
  height: auto;
  max-height: 156px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cell-flow-node.circulo {
  border-radius: 50% !important;
  width: 78px !important;
  height: 78px !important;
  min-width: 78px !important;
  min-height: 78px !important;
}

.cell-flow-node.circulo .cell-flow-text-wrapper {
  width: 60px;
  height: 56px;
  max-height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cell-flow-node.circulo.node-size-md {
  width: 104px !important;
  height: 104px !important;
  min-width: 104px !important;
  min-height: 104px !important;
}
.cell-flow-node.circulo.node-size-md .cell-flow-text-wrapper {
  width: 76px;
  height: 74px;
  max-height: 74px;
}

.cell-flow-node.circulo.node-size-lg {
  width: 134px !important;
  height: 134px !important;
  min-width: 134px !important;
  min-height: 134px !important;
}
.cell-flow-node.circulo.node-size-lg .cell-flow-text-wrapper {
  width: 96px;
  height: 94px;
  max-height: 94px;
}

.cell-flow-node.rombo {
  clip-path: polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%);
  width: 134px !important;
  height: 88px !important;
  min-width: 134px !important;
  min-height: 88px !important;
  border-radius: 0 !important;
}

.cell-flow-node.rombo .cell-flow-text-wrapper {
  width: 82px;
  height: 50px;
  max-height: 50px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cell-flow-node.rombo.node-size-md {
  width: 152px !important;
  height: 104px !important;
  min-width: 152px !important;
  min-height: 104px !important;
}
.cell-flow-node.rombo.node-size-md .cell-flow-text-wrapper {
  width: 94px;
  height: 62px;
  max-height: 62px;
}

.cell-flow-node.rombo.node-size-lg {
  width: 168px !important;
  height: 118px !important;
  min-width: 168px !important;
  min-height: 118px !important;
}
.cell-flow-node.rombo.node-size-lg .cell-flow-text-wrapper {
  width: 106px;
  height: 74px;
  max-height: 74px;
}

.cell-flow-node.elipse {
  border-radius: 9999px !important;
  width: 126px !important;
  min-width: 126px !important;
  min-height: 56px !important;
  height: auto !important;
  max-height: 120px !important;
  padding: 8px 16px;
}
.cell-flow-node.elipse .cell-flow-text-wrapper {
  width: 100%;
  min-height: 40px;
  height: auto;
  max-height: 104px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cell-flow-node.paralelogramo {
  clip-path: polygon(12% 0%, 100% 0%, 88% 100%, 0% 100%);
  width: 134px !important;
  min-width: 134px !important;
  min-height: 60px !important;
  height: auto !important;
  max-height: 160px !important;
  border-radius: 0 !important;
  padding: 8px 20px;
}
.cell-flow-node.paralelogramo .cell-flow-text-wrapper {
  width: 100%;
  min-height: 44px;
  height: auto;
  max-height: 144px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cell-flow-node.triangulo {
  clip-path: polygon(50% 0%, 0% 100%, 100% 100%);
  width: 124px !important;
  height: 88px !important;
  min-width: 124px !important;
  min-height: 88px !important;
  border-radius: 0 !important;
  padding: 30px 0 6px;
}
.cell-flow-node.triangulo .cell-flow-text-wrapper {
  width: 82px;
  height: 52px;
  max-height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.cell-flow-node.triangulo.node-size-md {
  width: 146px !important;
  height: 106px !important;
  min-width: 146px !important;
  min-height: 106px !important;
  padding: 36px 0 6px;
}
.cell-flow-node.triangulo.node-size-md .cell-flow-text-wrapper {
  width: 96px;
  height: 64px;
  max-height: 64px;
}

.cell-flow-node.triangulo.node-size-lg {
  width: 162px !important;
  height: 120px !important;
  min-width: 162px !important;
  min-height: 120px !important;
  padding: 42px 0 8px;
}
.cell-flow-node.triangulo.node-size-lg .cell-flow-text-wrapper {
  width: 108px;
  height: 70px;
  max-height: 70px;
}

.cell-flow-node.hexagono {
  clip-path: polygon(16% 0%, 84% 0%, 100% 50%, 84% 100%, 16% 100%, 0% 50%);
  width: 130px !important;
  min-width: 130px !important;
  min-height: 64px !important;
  height: auto !important;
  max-height: 160px !important;
  border-radius: 0 !important;
  padding: 8px 22px;
}
.cell-flow-node.hexagono .cell-flow-text-wrapper {
  width: 100%;
  min-height: 48px;
  height: auto;
  max-height: 144px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cell-flow-text-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  max-height: inherit;
  align-items: center;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: none;
}

.cell-flow-text-grid::-webkit-scrollbar {
  display: none;
}

.cell-flow-text-mirror,
.cell-flow-textarea {
  grid-area: 1 / 1;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  font-size: 0.6rem;
  line-height: 1.15;
  font-weight: 700;
  text-align: center;
  padding: 2px;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  overflow-wrap: anywhere;
  word-break: normal;
  font-family: inherit;
  box-sizing: border-box;
}

.cell-flow-text-mirror {
  visibility: hidden;
  pointer-events: none;
}

.cell-flow-textarea {
  width: 100%;
  height: 100%;
  border: none;
  outline: none;
  color: #ffffff;
  background: transparent;
  resize: none;
  overflow: hidden;
}

.cell-flow-textarea::placeholder {
  color: rgba(255, 255, 255, 0.72);
  font-weight: normal;
}

/* Estilos para el diagrama de swimlanes de vista previa */
.preview-swimlane-table {
  width: 100%;
  border-collapse: collapse;
  background: #ffffff;
  margin-top: 10px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  border-radius: 8px;
  overflow: hidden;
}

.preview-swimlane-table th,
.preview-swimlane-table td {
  border: 1px solid #e2e8f0;
  padding: 16px 8px;
  position: relative;
}

.preview-step-header {
  width: 65px;
  background: #f1f5f9 !important;
  color: #334155 !important;
  font-size: 0.7rem !important;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-bottom: 2px solid #cbd5e1 !important;
}

.preview-step-subheader {
  background: #f8fafc !important;
  border-bottom: 1px solid #e2e8f0 !important;
  width: 65px;
}

.preview-unit-header {
  background: #f1f5f9 !important;
  color: #1e293b !important;
  font-size: 0.75rem !important;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-bottom: 2px solid #94a3b8 !important;
}

.preview-cargo-header {
  background: #f8fafc !important;
  color: #475569 !important;
  font-size: 0.7rem !important;
  font-weight: 700;
  text-transform: uppercase;
  border-bottom: 1px solid #e2e8f0 !important;
}

.preview-step-cell {
  background: #f8fafc;
  vertical-align: middle;
}

.step-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #64748b;
  color: white;
  font-size: 0.7rem;
  font-weight: 800;
}

.preview-lane-cell {
  background: #ffffff;
  vertical-align: middle;
  min-width: 185px;
  height: 124px;
  padding: 24px 16px !important;
}

.preview-lane-cell:empty {
  background: #fafafa;
}

.border-dashed {
  border: 2px dashed #94a3b8 !important;
}

/* --- Popup visual condición IF/ELSE --- */
.condicion-dialog-grid {
  display: grid;
  grid-template-columns: minmax(320px, 41%) 1fr;
  min-height: 460px;
  max-height: 74vh;
}

.condicion-panel-left {
  border-right: 1px solid #e2e8f0;
  overflow-y: auto;
}

.condicion-panel-right {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: #f8fafc;
}

.condicion-summary-chip {
  max-width: 100%;
}

.condicion-summary-chip :deep(.v-chip__content) {
  min-width: 0;
  overflow: hidden;
}

.condicion-summary-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.condicion-diagram {
  position: relative;
  flex: 1;
  overflow: auto;
  min-height: 320px;
  padding: 24px 80px 32px;
  background: #fff;
  border: 1px dashed #cbd5e1;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.condicion-diagram-svg {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  z-index: 4;
  overflow: visible;
}

.condicion-node-row {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 6px 0;
  margin-bottom: 14px;
}

.condicion-node-nro {
  position: absolute;
  top: -10px;
  left: -10px;
  z-index: 3;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #475569;
  color: #fff;
  border: 2px solid #ffffff;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 0.7rem !important;
}

/* Wrap centrado con ancho uniforme para mantener carriles laterales simétricos y libres */
.condicion-node.cell-flow-node-wrap {
  cursor: default;
  width: 162px;
  min-width: 162px;
  min-height: 104px;
  padding: 10px 12px;
  margin: 0;
  border-radius: 12px;
  border: 1.5px solid #e2e8f0;
  background: #ffffff;
  filter: none;
  box-sizing: border-box;
  transition: box-shadow 0.15s ease, background-color 0.15s ease, border-color 0.15s ease;
}

.condicion-node .cell-flow-node {
  margin: 0;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.16));
}

.condicion-node-label {
  width: 100%;
  min-width: 0;
  font-size: 0.6rem;
  line-height: 1.15;
  color: #fff;
  text-align: center;
  overflow-wrap: break-word;
  overflow-wrap: anywhere;
  word-break: normal;
  max-width: 100%;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}

.condicion-node.is-selectable {
  cursor: pointer;
}

.condicion-node.is-selectable:hover {
  background: rgba(99, 102, 241, 0.06);
  border-color: rgba(99, 102, 241, 0.5);
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.25);
}

.condicion-node.is-unsaved {
  cursor: not-allowed;
  opacity: 0.55;
}

.condicion-node.is-origin {
  border-color: #ea580c;
  box-shadow: 0 0 0 2.5px rgba(234, 88, 12, 0.35), 0 4px 12px rgba(234, 88, 12, 0.18);
  background: rgba(234, 88, 12, 0.05);
}

.condicion-node.is-if-target {
  border-color: #16a34a;
  box-shadow: 0 0 0 2.5px rgba(22, 163, 74, 0.35), 0 4px 12px rgba(22, 163, 74, 0.18);
  background: rgba(22, 163, 74, 0.05);
}

.condicion-node.is-else-target {
  border-color: #dc2626;
  box-shadow: 0 0 0 2.5px rgba(220, 38, 38, 0.35), 0 4px 12px rgba(220, 38, 38, 0.18);
  background: rgba(220, 38, 38, 0.05);
}

.condicion-node-badge {
  position: absolute;
  top: -10px;
  right: -8px;
  z-index: 3;
  font-weight: 800 !important;
}

.condicion-node-rel {
  position: absolute;
  bottom: -10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  font-weight: 800 !important;
}

.cell-flow-node-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 68px;
  min-width: 84px;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.16));
}

.condicion-open-btn {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 7;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1.5px solid #ffffff;
  color: #ffffff;
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  cursor: pointer;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.22);
  transition: transform 0.15s ease, filter 0.15s ease;
}

.condicion-open-btn:hover {
  transform: scale(1.06);
  filter: brightness(1.05);
}

.condicion-open-btn.is-configured {
  background: #16a34a;
}

.condicion-open-btn.is-pending {
  background: #ea580c;
}

/* GESTOR DE CARRILES INSTITUCIONALES */
.lane-manager-container {
  display: flex;
  height: 500px;
  width: 100%;
}

.lane-manager-units {
  flex: 0 0 320px;
  border-right: 1px solid #e0e0e0;
  display: flex;
  flex-direction: column;
}

.lane-manager-cargos {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.lane-manager-active-cols {
  flex: 0 0 250px;
  border-left: 1px solid #e0e0e0;
  display: flex;
  flex-direction: column;
}

@media (max-width: 850px) {
  .lane-manager-container {
    flex-direction: column;
    height: auto;
    max-height: 75vh;
    overflow-y: auto;
  }
  .lane-manager-units {
    flex: 0 0 auto !important;
    max-height: 180px;
    border-right: none !important;
    border-bottom: 1px solid #e0e0e0;
  }
  .lane-manager-cargos {
    flex: 1 1 auto !important;
    min-height: 200px;
  }
  .lane-manager-active-cols {
    flex: 0 0 auto !important;
    max-height: 180px;
    border-left: none !important;
    border-top: 1px solid #e0e0e0;
  }
}

@media (max-width: 800px) {
  .condicion-dialog-grid {
    grid-template-columns: 1fr;
    max-height: none;
  }
  .condicion-panel-left {
    border-right: none;
    border-bottom: 1px solid #e2e8f0;
  }
}
</style>
