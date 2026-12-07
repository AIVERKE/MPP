import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import { useRowAutosave, MSG_FILAS_SIN_GUARDAR } from "./useRowAutosave";
import { createEmptyRow } from "@/utils/matrizRow";

/** Promesa que el test resuelve a mano (guardado "en vuelo"). */
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

const fila = (datos = {}) => ({ ...createEmptyRow(), ...datos });

let scope;

/** Monta el composable en un effectScope (sin componente). */
const montar = (opciones = {}) => {
  const rows = ref(opciones.rows ?? [fila({ id: "a" }), fila({ id: "b", nro: 2 })]);
  const procedimientoId = ref(opciones.procedimientoId ?? 10);
  const paused = ref(false);
  const readOnly = ref(false);
  const saveRow = opciones.saveRow ?? vi.fn(async () => true);
  const onFieldChange = vi.fn();
  scope = effectScope();
  const api = scope.run(() =>
    useRowAutosave({
      rows,
      procedimientoId: () => procedimientoId.value,
      saveRow,
      isPaused: () => paused.value,
      isReadOnly: () => readOnly.value,
      onFieldChange,
    }),
  );
  return { api, rows, procedimientoId, paused, readOnly, saveRow, onFieldChange };
};

/** Edita un campo y deja que el watcher lo procese. */
const editar = async (rows, i, campo, valor) => {
  rows.value[i][campo] = valor;
  await nextTick();
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  scope?.stop();
  vi.useRealTimers();
});

describe("useRowAutosave", () => {
  it("guarda la fila 2,5 s después del último cambio, una sola vez", async () => {
    const { api, rows, saveRow } = montar();

    await editar(rows, 0, "actividad", "A");
    await vi.advanceTimersByTimeAsync(2000);
    await editar(rows, 0, "actividad", "AB");
    await vi.advanceTimersByTimeAsync(2000);
    expect(saveRow).not.toHaveBeenCalled();
    expect(api.pendingCount.value).toBe(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(saveRow).toHaveBeenCalledTimes(1);
    expect(saveRow).toHaveBeenCalledWith(rows.value[0], 10);
    expect(api.hasPendingChanges()).toBe(false);
    expect(api.pendingCount.value).toBe(0);
  });

  it("no programa nada si está en pausa (hidratación) o en solo lectura", async () => {
    const { api, rows, paused, readOnly, saveRow } = montar();

    paused.value = true;
    await editar(rows, 0, "actividad", "A");
    paused.value = false;
    readOnly.value = true;
    await editar(rows, 0, "tarea", "T");
    api.scheduleSave(rows.value[0]);
    await vi.advanceTimersByTimeAsync(5000);

    expect(saveRow).not.toHaveBeenCalled();
    expect(api.hasPendingChanges()).toBe(false);
  });

  it("ignora los cambios en campos no vigilados", async () => {
    const { api, rows, saveRow } = montar();
    await editar(rows, 0, "status", "saving");
    await vi.advanceTimersByTimeAsync(5000);
    expect(saveRow).not.toHaveBeenCalled();
    expect(api.hasPendingChanges()).toBe(false);
  });

  it("una edición durante un guardado en vuelo vuelve a guardar la fila al terminar", async () => {
    const enVuelo = deferred();
    const vistos = [];
    const saveRow = vi.fn(async (row) => {
      vistos.push(row.actividad);
      if (vistos.length === 1) await enVuelo.promise;
      return true;
    });
    const { api, rows } = montar({ saveRow });

    await editar(rows, 0, "actividad", "v1");
    await vi.advanceTimersByTimeAsync(2500);
    expect(saveRow).toHaveBeenCalledTimes(1);

    await editar(rows, 0, "actividad", "v2");
    const vaciado = api.flushPendingSaves();
    enVuelo.resolve();
    await expect(vaciado).resolves.toBe(true);

    expect(vistos).toEqual(["v1", "v2"]);
    expect(api.hasPendingChanges()).toBe(false);
  });

  it("si el guardado falla la fila sigue pendiente", async () => {
    const saveRow = vi.fn(async () => false);
    const { api, rows } = montar({ saveRow });

    await editar(rows, 0, "actividad", "A");
    await vi.advanceTimersByTimeAsync(2500);

    expect(saveRow).toHaveBeenCalledTimes(1);
    expect(api.hasPendingChanges()).toBe(true);
    expect(api.pendingCount.value).toBe(1);
    await expect(api.flushPendingSaves()).resolves.toBe(false);
  });

  it("flushPendingSaves envía sin esperar al temporizador y espera a todas las filas", async () => {
    const pendientes = [];
    const saveRow = vi.fn(() => {
      const d = deferred();
      pendientes.push(d);
      return d.promise.then(() => true);
    });
    const { api, rows } = montar({ saveRow });

    await editar(rows, 0, "actividad", "A");
    await editar(rows, 1, "actividad", "B");
    let terminado = false;
    const vaciado = api.flushPendingSaves().then((ok) => {
      terminado = true;
      return ok;
    });
    await Promise.resolve();
    expect(saveRow).toHaveBeenCalledTimes(2);

    pendientes[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(terminado).toBe(false);

    pendientes[1].resolve();
    await expect(vaciado).resolves.toBe(true);

    // El temporizador ya no dispara un segundo guardado.
    await vi.advanceTimersByTimeAsync(5000);
    expect(saveRow).toHaveBeenCalledTimes(2);
  });

  it("discardRow espera al guardado en vuelo y no vuelve a guardar la fila", async () => {
    const enVuelo = deferred();
    const saveRow = vi.fn(async (row) => {
      await enVuelo.promise;
      row.savedIds = { ...row.savedIds, operacion: 99 };
      return true;
    });
    const { api, rows } = montar({ saveRow });

    await editar(rows, 0, "actividad", "A");
    await vi.advanceTimersByTimeAsync(2500);
    expect(api.isRowSaving(rows.value[0])).toBe(true);

    await editar(rows, 0, "actividad", "AB"); // queda sucia mientras se guarda
    let descartada = false;
    const descarte = api.discardRow(rows.value[0]).then(() => (descartada = true));
    await Promise.resolve();
    expect(descartada).toBe(false);
    // Una edición que llega mientras se espera el borrado tampoco se guarda.
    await editar(rows, 0, "actividad", "ABC");

    enVuelo.resolve();
    await descarte;
    // Se conoce el id recién creado (para borrarlo) y no hay segundo guardado.
    expect(rows.value[0].savedIds.operacion).toBe(99);
    expect(saveRow).toHaveBeenCalledTimes(1);
    expect(api.hasPendingChanges()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saveRow).toHaveBeenCalledTimes(1);
  });

  it("discardRow cancela el guardado programado; restoreRow permite volver a guardar", async () => {
    const { api, rows, saveRow } = montar();

    await editar(rows, 0, "actividad", "A");
    await api.discardRow(rows.value[0]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saveRow).not.toHaveBeenCalled();

    api.restoreRow(rows.value[0]);
    await editar(rows, 0, "actividad", "AB");
    await vi.advanceTimersByTimeAsync(2500);
    expect(saveRow).toHaveBeenCalledTimes(1);
  });

  it("al cambiar de procedimiento guarda lo pendiente con el id anterior", async () => {
    const { api, rows, procedimientoId, saveRow } = montar({ procedimientoId: 10 });

    await editar(rows, 0, "actividad", "A");
    procedimientoId.value = 20;
    await nextTick();
    await vi.advanceTimersByTimeAsync(0);

    expect(saveRow).toHaveBeenCalledTimes(1);
    expect(saveRow).toHaveBeenLastCalledWith(rows.value[0], 10);
    expect(api.activeProcedimientoId()).toBe(20);

    await editar(rows, 0, "actividad", "B");
    await vi.advanceTimersByTimeAsync(2500);
    expect(saveRow).toHaveBeenLastCalledWith(rows.value[0], 20);
  });

  it("avisa del campo que cambió con su valor anterior y el nuevo", async () => {
    const { rows, onFieldChange } = montar();
    rows.value[0].accionId = 3;
    await nextTick();
    expect(onFieldChange).toHaveBeenLastCalledWith(rows.value[0], "accionId", null, 3);

    await editar(rows, 0, "actividad", "A");
    expect(onFieldChange).toHaveBeenLastCalledWith(rows.value[0], "actividad", "", "A");
  });

  it("una fila añadida se programa para guardar", async () => {
    const { rows, saveRow } = montar();
    rows.value.push(fila({ id: "c", nro: 3, actividad: "nueva" }));
    await nextTick();
    await vi.advanceTimersByTimeAsync(2500);
    expect(saveRow).toHaveBeenCalledWith(rows.value[2], 10);
  });

  describe("confirmLeave", () => {
    it("sin cambios pendientes no pregunta", async () => {
      const { api } = montar();
      const confirmar = vi.fn();
      await expect(api.confirmLeave({ confirmar })).resolves.toBe(true);
      expect(confirmar).not.toHaveBeenCalled();
    });

    it("vacía la cola y no pregunta si todo se guardó", async () => {
      const { api, rows, saveRow } = montar();
      const confirmar = vi.fn();
      await editar(rows, 0, "actividad", "A");
      await expect(api.confirmLeave({ confirmar })).resolves.toBe(true);
      expect(saveRow).toHaveBeenCalledTimes(1);
      expect(confirmar).not.toHaveBeenCalled();
    });

    it("si algo falló pregunta y devuelve la respuesta", async () => {
      const { api, rows } = montar({ saveRow: vi.fn(async () => false) });
      await editar(rows, 0, "actividad", "A");

      const quedarse = vi.fn(() => false);
      await expect(api.confirmLeave({ confirmar: quedarse })).resolves.toBe(false);
      expect(quedarse).toHaveBeenCalledWith(MSG_FILAS_SIN_GUARDAR);

      const salir = vi.fn(() => true);
      await expect(api.confirmLeave({ confirmar: salir })).resolves.toBe(true);
    });
  });

  it("beforeunload solo bloquea si hay cambios pendientes", async () => {
    const { api, rows, saveRow } = montar();
    const evento = () => ({ preventDefault: vi.fn(), returnValue: undefined });

    const limpio = evento();
    api.handleBeforeUnload(limpio);
    expect(limpio.preventDefault).not.toHaveBeenCalled();

    await editar(rows, 0, "actividad", "A");
    const sucio = evento();
    api.handleBeforeUnload(sucio);
    expect(sucio.preventDefault).toHaveBeenCalled();
    expect(sucio.returnValue).toBe("");
    await vi.advanceTimersByTimeAsync(0);
    expect(saveRow).toHaveBeenCalledTimes(1); // y además intenta enviarlos
  });
});
