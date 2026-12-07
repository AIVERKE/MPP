import { describe, expect, it } from "vitest";
import {
  buildFlowConnections,
  buildOrthogonalPath,
  buildRoundedPath,
  getShapeAnchor,
  resolveDecisionExitSides,
} from "./flowGeometry";

/** Nodo de 100×40 centrado en (cx, cy). */
const nodo = (cx, cy, extra = {}) => ({ cx, cy, w: 100, h: 40, ...extra });

/** Puntos (x, y) de un path SVG: M, L y los extremos de las curvas Q. */
const puntos = (d) =>
  [...d.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
  }));

describe("getShapeAnchor", () => {
  const rect = nodo(100, 100);

  it("rectángulo: centro de cada lado (con 1 px de margen)", () => {
    expect(getShapeAnchor(rect, "top")).toEqual({ x: 100, y: 81 });
    expect(getShapeAnchor(rect, "bottom")).toEqual({ x: 100, y: 119 });
    expect(getShapeAnchor(rect, "left")).toEqual({ x: 51, y: 100 });
    expect(getShapeAnchor(rect, "right")).toEqual({ x: 149, y: 100 });
  });

  it("el desplazamiento a lo largo del lado queda acotado", () => {
    expect(getShapeAnchor(rect, "top", 10).x).toBe(110);
    // máx. min(26, rx·0,55) = 26
    expect(getShapeAnchor(rect, "top", 500).x).toBe(126);
    expect(getShapeAnchor(rect, "top", -500).x).toBe(74);
  });

  it("rombo: vértices laterales y el borde inclinado al desplazarse", () => {
    const rombo = nodo(100, 100, { shape: "rombo" });
    expect(getShapeAnchor(rombo, "left")).toEqual({ x: 51, y: 100 });
    expect(getShapeAnchor(rombo, "right")).toEqual({ x: 149, y: 100 });
    expect(getShapeAnchor(rombo, "top")).toEqual({ x: 100, y: 81 });
    const desplazado = getShapeAnchor(rombo, "top", 10);
    expect(desplazado.x).toBe(110);
    expect(desplazado.y).toBeGreaterThan(81); // baja por el borde del rombo
  });

  it("sin forma se trata como rectángulo", () => {
    expect(getShapeAnchor(nodo(0, 0, { shape: undefined }), "bottom")).toEqual(
      getShapeAnchor(nodo(0, 0, { shape: "rectangulo" }), "bottom"),
    );
  });
});

describe("resolveDecisionExitSides", () => {
  const rombo = nodo(200, 100, { shape: "rombo" });
  const abajo = nodo(200, 200);
  const derecha = nodo(400, 200);
  const izquierda = nodo(0, 200);

  it("sin destinos: IF a la izquierda y ELSE a la derecha", () => {
    expect(resolveDecisionExitSides(rombo, null, null)).toEqual({ ifSide: "left", elseSide: "right" });
  });

  it("uno abajo y otro a un lado: el de abajo sale por bottom", () => {
    expect(resolveDecisionExitSides(rombo, abajo, derecha)).toEqual({ ifSide: "bottom", elseSide: "right" });
    expect(resolveDecisionExitSides(rombo, izquierda, abajo)).toEqual({ ifSide: "left", elseSide: "bottom" });
  });

  it("a lados opuestos: cada rama por su lado", () => {
    expect(resolveDecisionExitSides(rombo, derecha, izquierda)).toEqual({ ifSide: "right", elseSide: "left" });
  });

  it("los dos a la derecha: el más lejano por la derecha, el otro por abajo", () => {
    const lejos = nodo(600, 200);
    expect(resolveDecisionExitSides(rombo, lejos, derecha)).toEqual({ ifSide: "right", elseSide: "bottom" });
    expect(resolveDecisionExitSides(rombo, derecha, lejos)).toEqual({ ifSide: "bottom", elseSide: "right" });
  });

  it("solo una rama: la otra conserva su lado por defecto", () => {
    expect(resolveDecisionExitSides(rombo, abajo, null)).toEqual({ ifSide: "bottom", elseSide: "right" });
    expect(resolveDecisionExitSides(rombo, null, izquierda)).toEqual({ ifSide: "left", elseSide: "left" });
  });
});

describe("buildOrthogonalPath", () => {
  const a = nodo(100, 100);
  const b = nodo(100, 200, { nro: 2 });

  it("secuencial en la misma columna: línea recta hacia abajo", () => {
    const c = buildOrthogonalPath(a, b);
    expect(c).toMatchObject({ color: "#028191", markerEnd: "url(#arrow)", isReturn: false, dashed: false, label: null });
    const p = puntos(c.path);
    expect(c.path.startsWith("M")).toBe(true);
    expect(p[0]).toEqual({ x: 100, y: 119 });
    expect(p.at(-1).x).toBe(100);
    expect(p.at(-1).y).toBeLessThan(181); // la punta queda antes del borde superior
  });

  it("en el editor los marcadores llevan el prefijo editor-", () => {
    expect(buildOrthogonalPath(a, b, { isEditor: true }).markerEnd).toBe("url(#editor-arrow)");
    expect(buildOrthogonalPath(a, b, { type: "if", isEditor: true }).markerEnd).toBe("url(#editor-arrow-if)");
  });

  it("retorno: punteado, por la derecha y con etiqueta del paso destino", () => {
    const c = buildOrthogonalPath(b, a, { type: "return" });
    expect(c).toMatchObject({ isReturn: true, dashed: true, markerEnd: "url(#arrow-return)", color: "#d97706" });
    expect(buildOrthogonalPath(b, nodo(100, 100, { nro: 1 }), { type: "return" }).label).toBe("Ir a 1");
    const maxX = Math.max(...puntos(c.path).map((q) => q.x));
    expect(maxX).toBeGreaterThan(149);
  });

  it("los retornos paralelos usan carriles distintos", () => {
    const x = (lane) =>
      Math.max(...puntos(buildOrthogonalPath(b, a, { type: "return", returnLane: lane }).path).map((q) => q.x));
    expect(x(1)).toBeGreaterThan(x(0));
  });

  it("IF y ELSE: etiqueta, color y lado de salida", () => {
    const rombo = nodo(100, 100, { shape: "rombo" });
    const si = buildOrthogonalPath(rombo, nodo(-200, 250), { type: "if" });
    expect(si).toMatchObject({ label: "SÍ", color: "#16a34a", markerEnd: "url(#arrow-if)" });
    expect(puntos(si.path)[0]).toEqual({ x: 51, y: 100 }); // vértice izquierdo

    const no = buildOrthogonalPath(rombo, nodo(400, 250), { type: "else" });
    expect(no).toMatchObject({ label: "NO", color: "#dc2626", markerEnd: "url(#arrow-else)" });
    expect(puntos(no.path)[0]).toEqual({ x: 149, y: 100 }); // vértice derecho
  });
});

describe("buildRoundedPath", () => {
  it("quita puntos duplicados y colineales", () => {
    const d = buildRoundedPath([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 0, y: 20 },
    ]);
    expect(puntos(d)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 20 },
    ]);
  });
});

describe("buildFlowConnections", () => {
  it("devuelve una conexión por arista, en el mismo orden", () => {
    const n1 = nodo(100, 100, { nro: 1 });
    const n2 = nodo(100, 200, { nro: 2 });
    const n3 = nodo(100, 300, { nro: 3 });
    const res = buildFlowConnections([
      { start: n1, end: n2, type: "sequential" },
      { start: n2, end: n3, type: "sequential" },
      { start: n3, end: n1, type: "return" },
    ]);
    expect(res).toHaveLength(3);
    expect(res.map((c) => c.isReturn)).toEqual([false, false, true]);
  });

  it("dos flechas al mismo nodo llegan por puertos distintos, sin cruzarse", () => {
    const izq = nodo(0, 100, { nro: 1 });
    const der = nodo(300, 100, { nro: 2 });
    const destino = nodo(150, 250, { nro: 3 });
    const [desdeIzq, desdeDer] = buildFlowConnections([
      { start: izq, end: destino, type: "sequential" },
      { start: der, end: destino, type: "sequential" },
    ]);
    const llegadaIzq = puntos(desdeIzq.path).at(-1).x;
    const llegadaDer = puntos(desdeDer.path).at(-1).x;
    expect(llegadaIzq).not.toBe(llegadaDer);
    expect(llegadaIzq).toBeLessThan(llegadaDer);
  });

  it("los retornos reciben carriles crecientes", () => {
    const n1 = nodo(100, 100, { nro: 1 });
    const n2 = nodo(100, 200, { nro: 2 });
    const n3 = nodo(100, 300, { nro: 3 });
    const [r1, r2] = buildFlowConnections([
      { start: n2, end: n1, type: "return" },
      { start: n3, end: n1, type: "return" },
    ]);
    const maxX = (c) => Math.max(...puntos(c.path).map((q) => q.x));
    expect(maxX(r2)).toBeGreaterThan(maxX(r1));
  });

  it("propaga isEditor a todas las conexiones", () => {
    const res = buildFlowConnections(
      [{ start: nodo(0, 0), end: nodo(0, 100), type: "sequential" }],
      { isEditor: true },
    );
    expect(res[0].markerEnd).toBe("url(#editor-arrow)");
  });
});
