import { describe, expect, it, vi } from "vitest";
import {
  cloneFieldValue,
  createEmptyRow,
  nuevoRequisito,
  rowIsEmpty,
  snapshotValue,
} from "./matrizRow";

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
  it.each(["actividad", "tarea", "riesgo", "control"])(
    "una fila con %s no está vacía",
    (campo) => {
      expect(rowIsEmpty({ ...createEmptyRow(), [campo]: "x" })).toBe(false);
    },
  );

  it("solo cuentan los requisitos con texto", () => {
    expect(
      rowIsEmpty({ ...createEmptyRow(), requisitos: [nuevoRequisito("  ")] }),
    ).toBe(true);
    expect(
      rowIsEmpty({ ...createEmptyRow(), requisitos: [nuevoRequisito("DNI")] }),
    ).toBe(false);
  });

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

describe("requisitos como lista", () => {
  it("cada requisito tiene una key local distinta", () => {
    const a = nuevoRequisito("A");
    const b = nuevoRequisito("B", 9);
    expect(a.key).not.toBe(b.key);
    expect(a.id).toBeNull();
    expect(b.id).toBe(9);
  });

  it("el snapshot compara texto y orden, no ids", () => {
    const lista = [nuevoRequisito("A"), nuevoRequisito("B")];
    const antes = snapshotValue("requisitos", lista);
    lista[0].id = 5; // asignar ids al guardar no es un cambio
    expect(snapshotValue("requisitos", lista)).toBe(antes);
    lista[1].descripcion = "B2";
    expect(snapshotValue("requisitos", lista)).not.toBe(antes);
    expect(snapshotValue("requisitos", [lista[1], lista[0]])).not.toBe(
      snapshotValue("requisitos", lista),
    );
    expect(snapshotValue("actividad", "x")).toBe("x");
  });

  it("los documentos de salida se comparan igual que los requisitos", () => {
    const lista = [nuevoRequisito("Acta")];
    expect(snapshotValue("salidas", lista)).toBe(JSON.stringify(["Acta"]));
    expect(cloneFieldValue("salidas", lista)[0]).not.toBe(lista[0]);
    expect(createEmptyRow().salidas).toEqual([]);
  });

  it("una fila solo con salidas sigue vacía (como antes con el texto)", () => {
    expect(
      rowIsEmpty({ ...createEmptyRow(), salidas: [nuevoRequisito("Acta")] }),
    ).toBe(true);
  });

  it("clonar para el historial copia los ítems", () => {
    const lista = [nuevoRequisito("A")];
    const copia = cloneFieldValue("requisitos", lista);
    copia[0].descripcion = "Z";
    expect(lista[0].descripcion).toBe("A");
  });
});
