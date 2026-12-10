import { describe, expect, it, vi } from "vitest";
import { createEmptyRow, rowIsEmpty } from "./matrizRow";

describe("createEmptyRow", () => {
  it("genera ids distintos aunque se creen en el mismo milisegundo", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    const ids = new Set(Array.from({ length: 5 }, () => createEmptyRow().id));
    vi.restoreAllMocks();
    expect(ids.size).toBe(5);
  });

  it("crea una fila sin nada guardado y con el número indicado", () => {
    const row = createEmptyRow(4);
    expect(row.nro).toBe(4);
    expect(row.status).toBe("idle");
    expect(Object.values(row.savedIds).every((v) => v === null)).toBe(true);
    expect(rowIsEmpty(row)).toBe(true);
  });

  it("cada fila tiene su propio objeto savedIds", () => {
    const a = createEmptyRow();
    const b = createEmptyRow();
    a.savedIds.operacion = 1;
    expect(b.savedIds.operacion).toBeNull();
  });
});

describe("rowIsEmpty", () => {
  it.each(["actividad", "tarea", "riesgo", "control", "requisitos"])(
    "una fila con %s no está vacía",
    (campo) => {
      expect(rowIsEmpty({ ...createEmptyRow(), [campo]: "x" })).toBe(false);
    },
  );

  it("una fila con figura o responsable no está vacía", () => {
    expect(rowIsEmpty({ ...createEmptyRow(), accionId: 2 })).toBe(false);
    expect(rowIsEmpty({ ...createEmptyRow(), responsableCargoId: 7 })).toBe(false);
  });

  it("referencia, salida o plazo solos no bastan para crear la fila", () => {
    expect(
      rowIsEmpty({ ...createEmptyRow(), referencia: "x", salida: "y", plazo: 3 }),
    ).toBe(true);
  });
});
