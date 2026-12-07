import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  formatDateForDisplay,
  formatDateToString,
  getPesoReal,
  getSafeId,
  highlightText,
  isStaffNode,
  parseDateFromApi,
  safeHref,
} from "./mofHelpers";

describe("fechas", () => {
  it("ida y vuelta entre la API (YYYY-MM-DD) y Date sin desfase de zona horaria", () => {
    const d = parseDateFromApi("2026-03-09T00:00:00.000Z");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 2, 9]);
    expect(formatDateToString(d)).toBe("2026-03-09");
    expect(formatDateToString(parseDateFromApi("2026-12-31"))).toBe("2026-12-31");
  });

  it("valores vacíos o inválidos", () => {
    expect(parseDateFromApi(null)).toBeNull();
    expect(formatDateToString(null)).toBeNull();
    expect(formatDateToString("no-es-fecha")).toBeNull();
    expect(formatDateForDisplay(null)).toBe("Sin fecha");
    expect(formatDateForDisplay("xx")).toBe("xx");
  });

  it("muestra DD/MM/YYYY en UTC", () => {
    expect(formatDateForDisplay("2026-03-09")).toBe("09/03/2026");
  });
});

describe("getSafeId", () => {
  it("acepta ids, cadenas numéricas y objetos { id } / { value }", () => {
    expect(getSafeId(5)).toBe(5);
    expect(getSafeId("7")).toBe(7);
    expect(getSafeId({ id: 3 })).toBe(3);
    expect(getSafeId({ value: "4" })).toBe(4);
    expect(getSafeId(null)).toBeNull();
  });
});

describe("escapeHtml", () => {
  it("escapa los cinco caracteres especiales", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });

  it("null y undefined dan cadena vacía; los números se convierten", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
    expect(escapeHtml(42)).toBe("42");
  });
});

describe("highlightText", () => {
  it("resalta la búsqueda sin distinguir mayúsculas", () => {
    expect(highlightText("Unidad de Planificación", "plan")).toMatch(
      /<mark[^>]*>Plan<\/mark>ificación/,
    );
  });

  it("no permite inyectar HTML desde el texto", () => {
    const out = highlightText('<img src=x onerror="alert(1)">', "img");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;");
  });

  it("no permite inyectar HTML desde la búsqueda", () => {
    const out = highlightText("a <b> c", "<b>");
    expect(out).not.toContain("<b>");
    expect(out).toContain("<mark");
    expect(out).toContain("&lt;b&gt;");
  });

  it("la búsqueda es literal, no una expresión regular", () => {
    expect(highlightText("abc", ".*")).toBe("abc");
    expect(highlightText("a.*b", ".*")).toMatch(/a<mark[^>]*>\.\*<\/mark>b/);
  });

  it("sin búsqueda devuelve el texto escapado", () => {
    expect(highlightText("<x>", "")).toBe("&lt;x&gt;");
  });
});

describe("safeHref", () => {
  it("acepta http y https", () => {
    expect(safeHref("https://umsa.bo/doc.pdf")).toBe("https://umsa.bo/doc.pdf");
    expect(safeHref("  http://example.org  ")).toBe("http://example.org/");
  });

  it.each([
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "ftp://example.org",
    "/ruta/relativa",
    "no es una url",
    "",
    "   ",
    null,
    123,
  ])("rechaza %s", (url) => {
    expect(safeHref(url)).toBeNull();
  });
});

describe("getPesoReal", () => {
  const clases = [
    { id: 1, descripcion: "Rectorado", orden: 1 },
    { id: 2, descripcion: "Facultad", peso: 3 },
    { id: 3, descripcion: "Carrera" },
  ];

  it("prioriza peso, luego orden de la unidad", () => {
    expect(getPesoReal({ peso: 0, orden: 5, clase: 1 }, clases)).toBe(0);
    expect(getPesoReal({ orden: 5, clase: 1 }, clases)).toBe(5);
  });

  it("si no, usa la clase: orden, peso o posición en la lista", () => {
    expect(getPesoReal({ clase: 1 }, clases)).toBe(1);
    expect(getPesoReal({ clase: "2" }, clases)).toBe(3);
    expect(getPesoReal({ clase: 3 }, clases)).toBe(3);
    expect(getPesoReal({ tipo_unidad: { descripcion: "facultad" } }, clases)).toBe(3);
  });

  it("sin datos: 10; sin unidad: 99", () => {
    expect(getPesoReal({ clase: 77 }, clases)).toBe(10);
    expect(getPesoReal({}, [])).toBe(10);
    expect(getPesoReal(null, clases)).toBe(99);
  });
});

describe("isStaffNode", () => {
  const relaciones = [
    { id: 1, descripcion: "Lineal" },
    { id: 2, descripcion: "Staff" },
    { id: 3, descripcion: "Asesoría" },
  ];

  it("por la relación del catálogo", () => {
    expect(isStaffNode({ relacion: 2 }, relaciones)).toBe(true);
    expect(isStaffNode({ relacion: "3" }, relaciones)).toBe(true);
    expect(isStaffNode({ relacion: 1 }, relaciones)).toBe(false);
  });

  it("la relación del catálogo manda sobre str_relacion", () => {
    expect(isStaffNode({ relacion: 1, str_relacion: "STAFF" }, relaciones)).toBe(false);
  });

  it("sin catálogo usa str_relacion", () => {
    expect(isStaffNode({ str_relacion: "staff" })).toBe(true);
    expect(isStaffNode({ str_relacion: "Lineal" })).toBe(false);
    expect(isStaffNode(null)).toBe(false);
  });
});
