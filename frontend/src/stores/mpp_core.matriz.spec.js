// Matriz en el store: requisitos de cada fila como lista ordenada.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/http", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  apiErrorMessage: (_e, fallback) => fallback,
}));

import http from "@/api/http";
import { useMppCoreStore } from "./mpp_core";
import { createEmptyRow, nuevoRequisito } from "@/utils/matrizRow";

describe("mpp_core · requisitos de la matriz", () => {
  let store;
  beforeEach(() => {
    setActivePinia(createPinia());
    store = useMppCoreStore();
    vi.clearAllMocks();
  });

  it("fetchMatrixData convierte los requisitos de la fila en ítems con id", async () => {
    http.get.mockResolvedValue({
      data: [
        {
          id_operaciones: 10,
          orden: 1,
          requisitos: [
            { id_requisitos: 1, descripcion: "DNI" },
            { id_requisitos: 2, descripcion: "Solicitud" },
          ],
          salidas: [{ id_documento_salida: 7, descripcion: "Acta" }],
          ids: { operacion: 10, requisitos: [1, 2], salidas: [7] },
        },
      ],
    });
    const [fila] = await store.fetchMatrixData(5);
    expect(fila.requisitos.map(({ id, descripcion }) => ({ id, descripcion }))).toEqual([
      { id: 1, descripcion: "DNI" },
      { id: 2, descripcion: "Solicitud" },
    ]);
    expect(fila.salidas.map(({ id, descripcion }) => ({ id, descripcion }))).toEqual([
      { id: 7, descripcion: "Acta" },
    ]);
    expect(fila.savedIds).toEqual({ operacion: 10 });
  });

  it("saveMatrixRow envía la lista sin vacíos y asigna los ids devueltos", async () => {
    const row = createEmptyRow(1);
    row.savedIds.operacion = 10;
    const existente = nuevoRequisito("DNI", 1);
    const nuevo = nuevoRequisito("Solicitud");
    row.requisitos = [existente, nuevoRequisito("  "), nuevo];
    http.put.mockResolvedValue({ data: { operacion: 10, requisitos: [1, 42] } });

    const savedIds = await store.saveMatrixRow(row, 5);

    const [url, payload] = http.put.mock.calls[0];
    expect(url).toMatch(/procedimientos\/5\/filas$/);
    expect(payload.requisitos).toEqual([
      { id: 1, descripcion: "DNI" },
      { descripcion: "Solicitud" },
    ]);
    expect(payload.ids).toEqual({ operacion: 10 });
    expect(nuevo.id).toBe(42);
    expect(savedIds).toEqual({ operacion: 10 });
  });

  it("saveMatrixRow envía las salidas y asigna ids por clave aunque los ítems se reemplacen", async () => {
    const row = createEmptyRow(1);
    const acta = nuevoRequisito("Acta");
    row.salidas = [acta];
    let resolver;
    http.put.mockReturnValue(new Promise((r) => { resolver = r; }));

    const guardado = store.saveMatrixRow(row, 5);
    expect(http.put.mock.calls[0][1].salidas).toEqual([{ descripcion: "Acta" }]);
    // Mientras se guarda, ListaCelda reemplaza el ítem al editarlo
    row.salidas = [{ ...acta, descripcion: "Acta firmada" }];
    resolver({ data: { operacion: 11, requisitos: [], salidas: [70] } });
    const savedIds = await guardado;

    expect(row.salidas[0].id).toBe(70);
    expect(savedIds).toEqual({ operacion: 11 });
  });
});
