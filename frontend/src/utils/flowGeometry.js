/**
 * Anclas, distribución de puertos y rutas ortogonales redondeadas
 * para el diagrama de flujo MPP (editor y vista previa).
 */

/** Separación mínima para que la punta del marker repose en el borde, no dentro. */
const TIP_GAP = 3;

/** Radio máximo de las esquinas redondeadas en curvas ortogonales. */
const CORNER_RADIUS = 8;

/**
 * Calcula un punto de anclaje sobre el perímetro real de cada figura.
 * `offset` desplaza el punto a lo largo del lado (px) para separar
 * múltiples flechas que llegan al mismo borde sin superponerse.
 *
 * @param {{ cx: number, cy: number, w: number, h: number, shape?: string }} point
 * @param {'top' | 'bottom' | 'left' | 'right'} side
 * @param {number} [offset=0]
 * @returns {{ x: number, y: number }}
 */
export function getShapeAnchor(point, side, offset = 0) {
  const shape = point.shape || 'rectangulo';
  const { cx, cy, w, h } = point;
  const inset = 1;
  const rx = Math.max(4, w / 2 - inset);
  const ry = Math.max(4, h / 2 - inset);
  const maxXOffset = Math.min(26, rx * 0.55);
  const maxYOffset = Math.min(18, ry * 0.45);
  const dx = Math.max(-maxXOffset, Math.min(maxXOffset, offset));
  const dy = Math.max(-maxYOffset, Math.min(maxYOffset, offset));

  if (shape === 'triangulo') {
    if (side === 'top') {
      const tdx = Math.max(-rx * 0.25, Math.min(rx * 0.25, offset));
      return { x: cx + tdx, y: cy - ry + (Math.abs(tdx) / rx) * (2 * ry) };
    }
    if (side === 'bottom') return { x: cx + dx, y: cy + ry };
    if (side === 'left') return { x: cx - rx * 0.62, y: cy + ry * 0.24 + dy * 0.4 };
    return { x: cx + rx * 0.62, y: cy + ry * 0.24 + dy * 0.4 };
  }

  if (shape === 'rombo') {
    if (side === 'top') {
      const rdx = Math.max(-rx * 0.35, Math.min(rx * 0.35, offset));
      return { x: cx + rdx, y: cy - ry + (Math.abs(rdx) / rx) * ry };
    }
    if (side === 'bottom') {
      const rdx = Math.max(-rx * 0.35, Math.min(rx * 0.35, offset));
      return { x: cx + rdx, y: cy + ry - (Math.abs(rdx) / rx) * ry };
    }
    if (side === 'left') return { x: cx - rx, y: cy };
    return { x: cx + rx, y: cy };
  }

  if (shape === 'paralelogramo') {
    // clip-path: polygon(12% 0%, 100% 0%, 88% 100%, 0% 100%)
    // cx (50%) cae dentro del borde superior (12%..100%) e inferior (0%..88%),
    // manteniendo flechas verticales 100% rectas en la misma columna.
    const skewShift = w * 0.06;
    if (side === 'top') return { x: cx + dx * 0.75, y: cy - ry };
    if (side === 'bottom') return { x: cx + dx * 0.75, y: cy + ry };
    if (side === 'left') return { x: cx - rx + skewShift, y: cy + dy * 0.5 };
    return { x: cx + rx - skewShift, y: cy + dy * 0.5 };
  }

  if (shape === 'hexagono') {
    if (side === 'top') return { x: cx + dx * 0.75, y: cy - ry };
    if (side === 'bottom') return { x: cx + dx * 0.75, y: cy + ry };
    if (side === 'left') return { x: cx - rx, y: cy };
    return { x: cx + rx, y: cy };
  }

  if (shape === 'circulo' || shape === 'elipse') {
    if (side === 'top') {
      const ex = Math.max(-rx * 0.5, Math.min(rx * 0.5, offset));
      const ey = ry * Math.sqrt(Math.max(0.1, 1 - (ex / rx) ** 2));
      return { x: cx + ex, y: cy - ey };
    }
    if (side === 'bottom') {
      const ex = Math.max(-rx * 0.5, Math.min(rx * 0.5, offset));
      const ey = ry * Math.sqrt(Math.max(0.1, 1 - (ex / rx) ** 2));
      return { x: cx + ex, y: cy + ey };
    }
    if (side === 'left') return { x: cx - rx, y: cy + dy * 0.4 };
    return { x: cx + rx, y: cy + dy * 0.4 };
  }

  // rectangulo por defecto
  if (side === 'top') return { x: cx + dx, y: cy - ry };
  if (side === 'bottom') return { x: cx + dx, y: cy + ry };
  if (side === 'left') return { x: cx - rx, y: cy + dy };
  return { x: cx + rx, y: cy + dy };
}

/**
 * Acorta el extremo del último segmento para que la punta del marker
 * repose sobre el borde de la figura (no dentro).
 */
function shortenEnd(fromX, fromY, toX, toY, gap = TIP_GAP) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < gap + 1) return { x: toX, y: toY };
  const ratio = (len - gap) / len;
  return { x: fromX + dx * ratio, y: fromY + dy * ratio };
}

/**
 * Elimina puntos consecutivos duplicados o colineales redundantes.
 */
function simplifyPoints(rawPoints) {
  const deduped = [];
  for (const p of rawPoints) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.75) {
      deduped.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    }
  }
  if (deduped.length <= 2) return deduped;

  const clean = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = clean[clean.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.75 && Math.abs(b.x - c.x) < 0.75;
    const sameY = Math.abs(a.y - b.y) < 0.75 && Math.abs(b.y - c.y) < 0.75;
    if (!sameX && !sameY) {
      clean.push(b);
    }
  }
  clean.push(deduped[deduped.length - 1]);
  return clean;
}

/**
 * Convierte una polilínea ortogonal en un SVG path `d` con esquinas redondeadas suaves.
 */
export function buildRoundedPath(rawPoints, radius = CORNER_RADIUS) {
  const pts = simplifyPoints(rawPoints);
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r < 1) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * Elige las salidas limpias (sin cruces innecesarios) para las ramas IF y ELSE
 * de un rombo según la posición relativa de ambos destinos.
 *
 * @param {object} start
 * @param {object | null} ifDest
 * @param {object | null} elseDest
 * @returns {{ ifSide: 'left' | 'right' | 'bottom', elseSide: 'left' | 'right' | 'bottom' }}
 */
export function resolveDecisionExitSides(start, ifDest, elseDest) {
  if (!ifDest && !elseDest) return { ifSide: 'left', elseSide: 'right' };

  const classify = (dest) => {
    if (!dest) return null;
    const dx = dest.cx - start.cx;
    const dy = dest.cy - start.cy;
    if (Math.abs(dx) < 24 && dy > 0) return 'below';
    if (dx > 24) return 'right';
    if (dx < -24) return 'left';
    return 'above';
  };

  const ifPos = classify(ifDest);
  const elsePos = classify(elseDest);

  if (ifDest && !elseDest) {
    return {
      ifSide: ifPos === 'below' ? 'bottom' : ifPos === 'right' ? 'right' : 'left',
      elseSide: 'right',
    };
  }
  if (!ifDest && elseDest) {
    return {
      ifSide: 'left',
      elseSide: elsePos === 'below' ? 'bottom' : elsePos === 'left' ? 'left' : 'right',
    };
  }

  // Ambos existen
  if (ifPos === 'below' && elsePos === 'right') return { ifSide: 'bottom', elseSide: 'right' };
  if (ifPos === 'below' && elsePos === 'left') return { ifSide: 'bottom', elseSide: 'left' };
  if (elsePos === 'below' && ifPos === 'right') return { ifSide: 'right', elseSide: 'bottom' };
  if (elsePos === 'below' && ifPos === 'left') return { ifSide: 'left', elseSide: 'bottom' };

  if (ifPos === 'left' && elsePos === 'right') return { ifSide: 'left', elseSide: 'right' };
  if (ifPos === 'right' && elsePos === 'left') return { ifSide: 'right', elseSide: 'left' };

  // Ambos a la derecha: el más lejano sale por la derecha, el más cercano por abajo
  if (ifPos === 'right' && elsePos === 'right') {
    return ifDest.cx >= elseDest.cx
      ? { ifSide: 'right', elseSide: 'bottom' }
      : { ifSide: 'bottom', elseSide: 'right' };
  }

  // Ambos a la izquierda: el más lejano sale por la izquierda, el más cercano por abajo
  if (ifPos === 'left' && elsePos === 'left') {
    return ifDest.cx <= elseDest.cx
      ? { ifSide: 'left', elseSide: 'bottom' }
      : { ifSide: 'bottom', elseSide: 'left' };
  }

  // Misma columna o retorno hacia arriba: el más próximo hacia abajo sale por bottom
  if (ifPos === 'below' && elsePos === 'below') {
    return ifDest.cy <= elseDest.cy
      ? { ifSide: 'bottom', elseSide: 'right' }
      : { ifSide: 'left', elseSide: 'bottom' };
  }

  return { ifSide: 'left', elseSide: 'right' };
}

/**
 * Construye una conexión ortogonal individual (compatible con llamadas directas).
 *
 * @param {{ cx: number, cy: number, w: number, h: number, shape?: string, nro?: number }} start
 * @param {{ cx: number, cy: number, w: number, h: number, shape?: string, nro?: number }} end
 * @param {{
 *   type?: 'sequential' | 'return' | 'if' | 'else',
 *   isEditor?: boolean,
 *   exitSide?: 'left' | 'right' | 'bottom',
 *   targetOffset?: number,
 *   returnLane?: number,
 *   corridorShift?: number,
 * }} [options]
 */
export function buildOrthogonalPath(start, end, options = {}) {
  const {
    type = 'sequential',
    isEditor = false,
    exitSide,
    targetOffset = 0,
    returnLane = 0,
    corridorShift = 0,
  } = options;
  const prefix = isEditor ? 'editor-' : '';

  let color = '#028191';
  let markerEnd = `url(#${prefix}arrow)`;
  let isReturn = false;
  let dashed = false;
  let label = null;
  let labelX = null;
  let labelY = null;

  if (type === 'return') {
    color = '#d97706';
    markerEnd = `url(#${prefix}arrow-return)`;
    isReturn = true;
    dashed = true;
    label = end?.nro ? `Ir a ${end.nro}` : null;
  } else if (type === 'if') {
    color = '#16a34a';
    markerEnd = `url(#${prefix}arrow-if)`;
    label = 'SÍ';
  } else if (type === 'else') {
    color = '#dc2626';
    markerEnd = `url(#${prefix}arrow-else)`;
    label = 'NO';
  }

  // 1. Retorno / salto explícito desde texto ("ir a paso N")
  if (type === 'return') {
    const a = getShapeAnchor(start, 'right');
    const b = getShapeAnchor(end, 'right');
    const xRight = Math.max(a.x, b.x) + 36 + returnLane * 16;
    const tip = shortenEnd(xRight, b.y, b.x, b.y);
    const points = [
      a,
      { x: xRight, y: a.y },
      { x: xRight, y: b.y },
      tip,
    ];
    labelX = xRight;
    labelY = a.y + (b.y > a.y ? 22 : -22);
    return {
      path: buildRoundedPath(points),
      color,
      isReturn,
      dashed,
      markerEnd,
      label,
      labelX,
      labelY,
    };
  }

  // 2. Ramas condicionales IF / ELSE desde rombo
  if (type === 'if' || type === 'else') {
    const sideOut = exitSide || (type === 'if' ? 'left' : 'right');
    const a = getShapeAnchor(start, sideOut);
    const goingUp = end.cy < start.cy - 10;

    if (goingUp) {
      // Rama que vuelve hacia arriba: sale por el costado y entra por el costado del destino
      const side = sideOut === 'bottom' ? (type === 'if' ? 'left' : 'right') : sideOut;
      const aSide = getShapeAnchor(start, side);
      const bSide = getShapeAnchor(end, side);
      const pad = 34 + returnLane * 14;
      const xOuter =
        side === 'left'
          ? Math.min(aSide.x, bSide.x) - pad
          : Math.max(aSide.x, bSide.x) + pad;
      const tip = shortenEnd(xOuter, bSide.y, bSide.x, bSide.y);
      const points = [
        aSide,
        { x: xOuter, y: aSide.y },
        { x: xOuter, y: bSide.y },
        tip,
      ];
      labelX = (aSide.x + xOuter) / 2;
      labelY = aSide.y - 11;
      return {
        path: buildRoundedPath(points),
        color,
        isReturn,
        dashed,
        markerEnd,
        label,
        labelX,
        labelY,
      };
    }

    const b = getShapeAnchor(end, 'top', targetOffset);
    const clearGap = Math.max(18, Math.min(28, (b.y - a.y) * 0.45));

    if (sideOut === 'bottom') {
      const yMid =
        Math.abs(a.x - b.x) < 10
          ? (a.y + b.y) / 2
          : Math.min(b.y - 16, Math.max(a.y + 14, a.y + (b.y - a.y) * 0.42)) + corridorShift;

      if (Math.abs(a.x - b.x) < 10) {
        const tip = shortenEnd(a.x, a.y, a.x, b.y);
        labelX = a.x + (type === 'if' ? -18 : 18);
        labelY = (a.y + tip.y) / 2;
        return {
          path: buildRoundedPath([a, tip]),
          color,
          isReturn,
          dashed,
          markerEnd,
          label,
          labelX,
          labelY,
        };
      }

      const tip = shortenEnd(b.x, yMid, b.x, b.y);
      const points = [a, { x: a.x, y: yMid }, { x: b.x, y: yMid }, tip];
      labelX = a.x + (b.x > a.x ? 24 : -24);
      labelY = yMid - 11;
      return {
        path: buildRoundedPath(points),
        color,
        isReturn,
        dashed,
        markerEnd,
        label,
        labelX,
        labelY,
      };
    }

    // Salida lateral ('left' o 'right')
    const directSideDrop =
      (sideOut === 'right' && b.x > a.x + 22) ||
      (sideOut === 'left' && b.x < a.x - 22);

    if (directSideDrop) {
      // Codo L directo: horizontal desde el vértice hasta b.x y baja limpio al borde superior
      const tip = shortenEnd(b.x, a.y, b.x, b.y);
      const points = [a, { x: b.x, y: a.y }, tip];
      labelX = a.x + (sideOut === 'right' ? 24 : -24);
      labelY = a.y - 11;
      return {
        path: buildRoundedPath(points),
        color,
        isReturn,
        dashed,
        markerEnd,
        label,
        labelX,
        labelY,
      };
    }

    // Si el destino está en la misma columna o lado contrario: desvío lateral limpio
    const sidePad = 30;
    const xDetour =
      sideOut === 'left'
        ? Math.min(a.x, b.x) - sidePad
        : Math.max(a.x, b.x) + sidePad;
    const approachY = b.y - clearGap + corridorShift;
    const tip = shortenEnd(b.x, approachY, b.x, b.y);
    const points = [
      a,
      { x: xDetour, y: a.y },
      { x: xDetour, y: approachY },
      { x: b.x, y: approachY },
      tip,
    ];
    labelX = a.x + (sideOut === 'right' ? 18 : -18);
    labelY = a.y - 11;
    return {
      path: buildRoundedPath(points),
      color,
      isReturn,
      dashed,
      markerEnd,
      label,
      labelX,
      labelY,
    };
  }

  // 3. Secuencial: salida inferior → llegada superior con aproximación vertical
  const a = getShapeAnchor(start, 'bottom');
  const b = getShapeAnchor(end, 'top', targetOffset);
  const gapY = b.y - a.y;
  const minDrop = Math.min(18, Math.max(8, gapY * 0.45));
  let yMid = a.y + Math.max(minDrop, gapY / 2) + corridorShift;

  // Evitar que el tramo medio quede por debajo del destino
  if (yMid >= b.y - TIP_GAP - 6) {
    yMid = Math.max(a.y + 6, b.y - TIP_GAP - 10);
  }

  if (Math.abs(a.x - b.x) < 6) {
    const tip = shortenEnd(b.x, a.y, b.x, b.y);
    return {
      path: buildRoundedPath([a, tip]),
      color,
      isReturn,
      dashed,
      markerEnd,
      label,
      labelX,
      labelY,
    };
  }

  const tip = shortenEnd(b.x, yMid, b.x, b.y);
  const points = [a, { x: a.x, y: yMid }, { x: b.x, y: yMid }, tip];
  return {
    path: buildRoundedPath(points),
    color,
    isReturn,
    dashed,
    markerEnd,
    label,
    labelX,
    labelY,
  };
}

/**
 * Construye todas las conexiones de un diagrama aplicando:
 * - Selección inteligente de salidas en rombos (sin cruces ni ganchos innecesarios)
 * - Separación automática de puertos cuando 2+ flechas llegan al mismo nodo
 * - Carriles separados para retornos paralelos
 *
 * @param {Array<{ start: object, end: object, type: 'sequential' | 'return' | 'if' | 'else', exitSide?: string }>} edges
 * @param {{ isEditor?: boolean }} [options]
 */
export function buildFlowConnections(edges, options = {}) {
  const { isEditor = false } = options;

  // Agrupar aristas que llegan al borde superior del mismo nodo para repartir puertos X
  const topIncomingByDest = new Map();
  edges.forEach((edge, idx) => {
    const isTopEntry =
      edge.type === 'sequential' ||
      ((edge.type === 'if' || edge.type === 'else') &&
        edge.end.cy >= edge.start.cy - 10);
    if (!isTopEntry) return;
    const key = edge.end.nro ?? `${edge.end.cx}:${edge.end.cy}`;
    if (!topIncomingByDest.has(key)) topIncomingByDest.set(key, []);
    topIncomingByDest.get(key).push({ idx, edge });
  });

  const targetOffsets = new Map();
  const corridorShifts = new Map();
  for (const group of topIncomingByDest.values()) {
    if (group.length <= 1) continue;
    // Ordenar puertos de izquierda a derecha evitando cruces:
    // - Si vienen de lados distintos: izquierda < centro < derecha
    // - Si ambos vienen de la izquierda: el más cercano (abajo) toma el puerto izquierdo,
    //   el más alto (arco exterior) pasa por encima hacia el puerto derecho
    // - Si ambos vienen de la derecha: simétrico
    const destCx = group[0].edge.end.cx;
    const sideOf = (e) => {
      if (e.start.cx < destCx - 10) return -1;
      if (e.start.cx > destCx + 10) return 1;
      return 0;
    };
    group.sort((a, b) => {
      const sa = sideOf(a.edge);
      const sb = sideOf(b.edge);
      if (sa !== sb) return sa - sb;
      if (sa === -1) return b.edge.start.cy - a.edge.start.cy;
      if (sa === 1) return a.edge.start.cy - b.edge.start.cy;
      return a.edge.start.cx - b.edge.start.cx;
    });
    const spacing = Math.min(26, Math.max(16, (group[0].edge.end.w * 0.45) / (group.length - 1)));
    const mid = (group.length - 1) / 2;
    group.forEach((item, pos) => {
      targetOffsets.set(item.idx, (pos - mid) * spacing);
      corridorShifts.set(item.idx, (pos - mid) * 5);
    });
  }

  let returnCount = 0;
  return edges.map((edge, idx) => {
    const lane = edge.type === 'return' ? returnCount++ : 0;
    return buildOrthogonalPath(edge.start, edge.end, {
      type: edge.type,
      isEditor,
      exitSide: edge.exitSide,
      targetOffset: targetOffsets.get(idx) ?? 0,
      returnLane: lane,
      corridorShift: corridorShifts.get(idx) ?? 0,
    });
  });
}
