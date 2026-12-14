// Cableado de useRowAutosave en MatrizMpp.vue (componente real, store simulado):
// la lógica de la cola se prueba en composables/useRowAutosave.spec.js.
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createVuetify } from "vuetify";
import { nextTick } from "vue";
import MatrizMpp from "./MatrizMpp.vue";
import { useMppCoreStore } from "@/stores/mpp_core";

const ids = (op) => ({ operacion: op, actividad: op, tarea: op, responsable: null, riesgo: null, control: null });

describe("MatrizMpp + useRowAutosave (cableado)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("guarda al finalizar, limpia condición al salir de rombo y borra filas", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const pinia = createPinia();
    setActivePinia(pinia);
    const store = useMppCoreStore();
    const noop = vi.fn(async () => []);
    Object.assign(store, {
      fetchUnidades: noop, fetchCargos: noop, fetchFiguras: noop, fetchProcesos: noop,
      fetchProcedimientos: noop, fetchCargoProcesos: noop,
      fetchAcciones: noop,
    });
    store.acciones = [
      { id_accion: 1, nombre_accion: "Decidir", figura: { codigo: "rombo" } },
      { id_accion: 2, nombre_accion: "Registrar", figura: { codigo: "rectangulo" } },
    ];
    store.figuras = [{ id: 1 }];
    store.procedimientos = [{ id_procedimiento: 5, estado_version: "Borrador", nombre: "P" }];
    store.procesos = [{ id_proceso: 1, nombre: "Proc" }];
    store.unidades = [{ id_unidad: 1, nombre: "U", cargos: [] }];
    store.cargos = [{ id_cargo: 1 }];
    store.fetchMatrixData = vi.fn(async () => [
      { id: "db-10", nro: 1, actividad: "A", tarea: "T", texto_figura: "", requisitos: [], referencia: "", riesgo: "", control: "", salida: "", solicitante: "", plazo: 1, accionId: 1, responsableCargoId: null, responsableUnidadId: null, status: "idle", savedIds: ids(10) },
    ]);
    store.fetchCondicionesByTarea = vi.fn(async () => [{ id_condicion: 77 }]);
    store.deleteCondicion = vi.fn(async () => ({}));
    store.saveMatrixRow = vi.fn(async (row) => ({ ...row.savedIds, operacion: row.savedIds.operacion ?? 11 }));
    store.deleteMatrixRow = vi.fn(async () => ({}));

    const w = shallowMount(MatrizMpp, {
      props: { procesoId: 1, procedimientoId: 5 },
      global: { plugins: [pinia, createVuetify()] },
    });
    await flushPromises();
    await nextTick();
    const vm = w.vm;
    expect(vm.rows).toHaveLength(1);
    expect(vm.pendingCount).toBe(0); // la hidratación no programa guardados

    // Editar y finalizar antes de 2,5 s: se guarda con el id del procedimiento y emite finalize
    vm.rows[0].actividad = "A2";
    await nextTick();
    expect(vm.pendingCount).toBe(1);
    await vm.goFinalize();
    expect(store.saveMatrixRow).toHaveBeenCalledTimes(1);
    expect(store.saveMatrixRow.mock.calls[0][0].actividad).toBe("A2");
    expect(store.saveMatrixRow.mock.calls[0][1]).toBe(5);
    expect(w.emitted("finalize")).toHaveLength(1);
    expect(vm.pendingCount).toBe(0);

    // Requisitos: agregar un ítem y escribir programa un guardado con la lista
    vm.agregarRequisito(vm.rows[0]);
    await nextTick();
    vm.rows[0].requisitos[0].descripcion = "DNI";
    vm.agregarRequisito(vm.rows[0]);
    await nextTick();
    vm.rows[0].requisitos[1].descripcion = "Solicitud";
    await nextTick();
    expect(vm.pendingCount).toBe(1);
    store.saveMatrixRow.mockClear();
    await vm.flushPendingSaves();
    expect(store.saveMatrixRow).toHaveBeenCalledTimes(1);
    expect(
      store.saveMatrixRow.mock.calls[0][0].requisitos.map((r) => r.descripcion),
    ).toEqual(["DNI", "Solicitud"]);
    // Asignar el id devuelto por el servidor no programa otro guardado
    vm.rows[0].requisitos[0].id = 300;
    await nextTick();
    expect(vm.pendingCount).toBe(0);
    // Reordenar y quitar sí
    vm.moverRequisito(vm.rows[0], 1, -1);
    await nextTick();
    expect(vm.rows[0].requisitos.map((r) => r.descripcion)).toEqual(["Solicitud", "DNI"]);
    expect(vm.pendingCount).toBe(1);
    vm.quitarRequisito(vm.rows[0], 0);
    await nextTick();
    expect(vm.rows[0].requisitos.map((r) => r.descripcion)).toEqual(["DNI"]);
    await vm.flushPendingSaves();

    // Rombo → rectángulo: se borran las condiciones de la tarea
    vm.rows[0].accionId = 2;
    await nextTick();
    await flushPromises();
    expect(store.fetchCondicionesByTarea).toHaveBeenCalledWith(10);
    expect(store.deleteCondicion).toHaveBeenCalledWith(77);

    // Fila nueva escrita y quitada antes de guardarse: no se guarda ni se borra en el servidor
    store.saveMatrixRow.mockClear();
    vm.addRow();
    await nextTick();
    expect(vm.rows).toHaveLength(2);
    expect(vm.rows[1].id).not.toBe(vm.rows[0].id);
    vm.rows[1].actividad = "nueva";
    await nextTick();
    await vm.removeRow(1);
    expect(vm.rows).toHaveLength(1);
    expect(store.deleteMatrixRow).not.toHaveBeenCalled();

    // Fila guardada: se confirma y se borra con el id del procedimiento; la última se reinicia vacía
    vi.stubGlobal("confirm", vi.fn(() => true));
    await vm.removeRow(0);
    expect(store.deleteMatrixRow).toHaveBeenCalledWith(expect.objectContaining({ operacion: 10 }), 5);
    expect(vm.rows).toHaveLength(1);
    expect(vm.rows[0].savedIds.operacion).toBeNull();

    // No queda nada colgado en la cola.
    await vm.flushPendingSaves();
    expect(vm.hasPendingChanges()).toBe(false);
    w.unmount();
  });
});
