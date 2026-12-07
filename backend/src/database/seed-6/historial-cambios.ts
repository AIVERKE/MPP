import { EntityManager } from 'typeorm';
import { Procedimiento } from '../../modules/procesos/entities/procedimiento.entity';
import { ProcedimientoDemo } from '../seed-4/procedimientos-demo.data';
import {
  ContextoHistorial,
  PasoCreado,
} from '../seed-4/procedimientos-demo.seeder';

/**
 * Genera en Auditoria_Cambios el historial que la aplicación habría registrado
 * para un procedimiento: creación, construcción de la matriz, modificaciones de
 * sus relaciones (responsables, figuras, plazos, riesgos, controles, decisiones),
 * envíos a revisión, observaciones, aprobaciones con versionamiento y renovación.
 *
 * Imita a AuditoriaService.registrarCambio: snapshots completos antes/después,
 * acciones CREATE / UPDATE / CAMBIO_ESTADO / VERSION y el usuario que actuó.
 */

type Accion = 'CREATE' | 'UPDATE' | 'CAMBIO_ESTADO' | 'VERSION';
type Estado = Procedimiento['estado_version'];

interface EstadoProcedimiento {
  estado_version: Estado;
  version: string | null;
  objetivos: string;
  alcance: string;
}

interface Evento {
  /** Minutos desde el inicio del historial. */
  t: number;
  tabla: string;
  id: number;
  accion: Accion;
  usuario: number | null;
  motivo?: string;
  /** Snapshots; para Procedimiento se materializan con el estado registrado. */
  ant: Record<string, unknown> | null;
  nue: Record<string, unknown> | null;
  proc?: { ant: EstadoProcedimiento | null; nue: EstadoProcedimiento };
}

const HORA = 60;
const DIA = 24 * HORA;

const clonar = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Generador pseudoaleatorio determinista (mismo historial en cada ejecución). */
const azar = (semilla: number) => {
  let s = (semilla * 9301 + 49297) % 233280;
  return (min: number, max: number) => {
    s = (s * 9301 + 49297) % 233280;
    return min + Math.floor((s / 233280) * (max - min + 1));
  };
};

const primeraFrase = (texto: string) => {
  const corte = texto.search(
    /,| y concluye| mediante| verificando| garantizando/,
  );
  const base = corte > 20 ? texto.slice(0, corte) : texto;
  return base.trim().replace(/[.,;]$/, '') + '.';
};

const MOTIVOS_OBSERVACION = [
  'Observado por Planificación: falta precisar responsables en los pasos de control y los plazos de respuesta.',
  'Observado por Planificación: las decisiones no indican la condición objetiva de cada rama.',
  'Observado por Planificación: la descripción de riesgos no coincide con la matriz institucional.',
  'Observado por Planificación: los textos de las figuras no siguen la guía de redacción (verbo en infinitivo).',
];

const MOTIVOS_REAPERTURA = [
  'Reapertura para actualización por cambio normativo.',
  'Reapertura por reasignación de funciones en el MOF.',
  'Reapertura por mejora continua: reducción de plazos de atención.',
  'Reapertura para incorporar recomendaciones de Auditoría Interna.',
];

export interface OpcionesHistorial {
  /** Si el procedimiento es copia (nueva versión) de otro: código y versión base. */
  base?: { codigo: string; version: string };
  /** Emitir la creación de los carriles del proceso (primer procedimiento del proceso). */
  lanesProceso?: Array<Record<string, unknown>>;
}

export async function registrarHistorialCompleto(
  manager: EntityManager,
  ctx: ContextoHistorial,
  opciones: OpcionesHistorial = {},
): Promise<number> {
  const { demo, procedimiento, flujo, usuarios, indice } = ctx;
  const id = procedimiento.id_procedimiento;
  const rnd = azar(indice + 7);
  const E = usuarios.elaborador;
  const VP = usuarios.validadorPlanificacion;
  const VT = usuarios.validadorTecnico;

  const finalSnap = clonar(
    await manager.findOneOrFail(Procedimiento, {
      where: { id_procedimiento: id },
      relations: ['proceso', 'instalaciones'],
    }),
  ) as unknown as Record<string, unknown>;

  const eventos: Evento[] = [];
  let t = 0;
  const avanzar = (min: number, max: number) => (t += rnd(min, max));

  // ---- Estado del procedimiento a lo largo del tiempo -----------------------
  const versiones = demo.historialVersiones?.length
    ? demo.historialVersiones
    : demo.estado_version === 'Aprobado' || demo.estado_version === 'Renovado'
      ? [demo.version]
      : [];
  const esCopia = !!opciones.base;
  const seAprueba = versiones.length > 0;
  let versionesAprobadas = 0;
  const estado: EstadoProcedimiento = {
    estado_version: 'Borrador',
    // Antes de la primera aprobación la versión es null (la asigna la aprobación);
    // borradores y copias conservan su número de versión de trabajo.
    version: seAprueba && !esCopia ? null : demo.version,
    objetivos: primeraFrase(demo.objetivos),
    alcance: primeraFrase(demo.alcance),
  };

  const eventoProc = (
    accion: Accion,
    usuario: number | null,
    cambio: Partial<EstadoProcedimiento>,
    motivo?: string,
  ) => {
    const ant = accion === 'CREATE' ? null : { ...estado };
    Object.assign(estado, cambio);
    eventos.push({
      t,
      tabla: 'Procedimiento',
      id,
      accion,
      usuario,
      motivo,
      ant: null,
      nue: null,
      proc: { ant, nue: { ...estado } },
    });
  };

  const cambiarEstado = (
    nuevo: Estado,
    usuario: number | null,
    motivo: string,
  ) => {
    const antes = { ...estado };
    const aprueba = nuevo === 'Aprobado' && antes.estado_version !== 'Aprobado';
    let versionNueva = antes.version;
    if (aprueba) {
      versionNueva = versiones[versionesAprobadas] ?? antes.version;
      versionesAprobadas++;
    }
    // Igual que updateProcedimiento: CAMBIO_ESTADO, VERSION (si aprueba) y UPDATE.
    eventoProc(
      'CAMBIO_ESTADO',
      usuario,
      { estado_version: nuevo, version: versionNueva },
      motivo,
    );
    if (aprueba && versionNueva) {
      eventos.push({
        t: t + 1,
        tabla: 'Procedimiento',
        id,
        accion: 'VERSION',
        usuario,
        ant: { version: antes.version ?? '' },
        nue: { version: versionNueva },
      });
    }
    eventos.push({
      t: t + 1,
      tabla: 'Procedimiento',
      id,
      accion: 'UPDATE',
      usuario,
      ant: null,
      nue: null,
      proc: { ant: antes, nue: { ...estado } },
    });
  };

  // ---- Snapshots de entidades del flujo -------------------------------------
  const entidad = (x: object) => clonar(x) as Record<string, unknown>;
  const crear = (tabla: string, idReg: number, x: object, usuario = E) =>
    eventos.push({
      t,
      tabla,
      id: idReg,
      accion: 'CREATE',
      usuario,
      ant: {},
      nue: entidad(x),
    });
  const modificar = (
    tabla: string,
    idReg: number,
    x: object,
    antes: Record<string, unknown>,
    usuario = E,
  ) =>
    eventos.push({
      t,
      tabla,
      id: idReg,
      accion: 'UPDATE',
      usuario,
      ant: { ...entidad(x), ...antes },
      nue: entidad(x),
    });

  // ---- Modificaciones de relaciones disponibles -----------------------------
  const pasosConCarrilPrevioDistinto = flujo.filter(
    (p, i) =>
      i > 0 &&
      (flujo[i - 1].carril.cargo.id_cargo !== p.carril.cargo.id_cargo ||
        flujo[i - 1].carril.unidad.id_unidad !== p.carril.unidad.id_unidad),
  );
  const elegir = <T>(lista: T[]) =>
    lista.length ? lista[rnd(0, lista.length - 1)] : undefined;

  const modificaciones: Array<() => void> = [];
  const tareaMod = elegir(
    flujo.filter((p) => !['circulo', 'rombo'].includes(p.paso.figura)),
  );
  if (tareaMod) {
    modificaciones.push(() =>
      modificar('Tarea', tareaMod.tarea.id_tarea, tareaMod.tarea, {
        texto_figura: tareaMod.paso.actividad,
      }),
    );
  }
  const respMod = elegir(pasosConCarrilPrevioDistinto);
  if (respMod) {
    const previo = flujo[respMod.nro - 2].carril;
    modificaciones.push(() =>
      modificar(
        'OperacionCargo',
        respMod.operacionCargo.id,
        respMod.operacionCargo,
        { id_cargo: previo.cargo.id_cargo, id_unidad: previo.unidad.id_unidad },
      ),
    );
  }
  const plazoMod = elegir(flujo.filter((p) => Number(p.paso.plazo) >= 1));
  if (plazoMod) {
    modificaciones.push(() =>
      modificar(
        'Operacion',
        plazoMod.operacion.id_operaciones,
        plazoMod.operacion,
        { plazo: Number(plazoMod.paso.plazo) * 2 },
      ),
    );
  }
  const condMod = elegir(flujo.filter((p) => p.condicion));
  if (condMod?.condicion) {
    const cond = condMod.condicion;
    modificaciones.push(() =>
      modificar('CondicionTarea', cond.id_condicion, cond, {
        expresion_condicion: condMod.paso.textoFigura,
      }),
    );
  }
  const riesgoMod = elegir(flujo.filter((p) => p.paso.riesgo.nivel === 'Alto'));
  if (riesgoMod) {
    modificaciones.push(() =>
      modificar('Riesgo', riesgoMod.riesgo.id_riesgo, riesgoMod.riesgo, {
        nivel: 'Medio',
      }),
    );
  }
  const controlMod = elegir(
    flujo.filter((p) => p.paso.control.tipo !== 'Detectivo'),
  );
  if (controlMod) {
    modificaciones.push(() =>
      modificar('Control', controlMod.control.id_control, controlMod.control, {
        tipo_control: 'Detectivo',
        descripcion: `Revisión posterior: ${controlMod.paso.control.descripcion.toLowerCase()}`,
      }),
    );
  }
  let siguienteMod = 0;
  const aplicarModificaciones = (cantidad: number) => {
    for (let i = 0; i < cantidad && siguienteMod < modificaciones.length; i++) {
      avanzar(2 * HORA, 20 * HORA);
      modificaciones[siguienteMod++]();
    }
  };

  // ==== 1. Creación y construcción de la matriz ==============================
  eventoProc(
    'CREATE',
    E,
    {},
    esCopia
      ? `Nueva versión basada en ${opciones.base!.codigo} v${opciones.base!.version}`
      : undefined,
  );
  if (opciones.lanesProceso?.length) {
    avanzar(30, 3 * HORA);
    for (const lane of opciones.lanesProceso) {
      eventos.push({
        t: (t += 2),
        tabla: 'CargoProceso',
        id: Number(lane.id),
        accion: 'CREATE',
        usuario: E,
        ant: {},
        nue: lane,
      });
    }
  }
  avanzar(DIA, 2 * DIA);
  for (const p of flujo) {
    avanzar(4, 15);
    crear('Operacion', p.operacion.id_operaciones, p.operacion);
    t += 1;
    crear('OperacionCargo', p.operacionCargo.id, {
      ...entidad(p.operacionCargo),
      id_cargo: p.carril.cargo.id_cargo,
      id_unidad: p.carril.unidad.id_unidad,
    });
    if (p.nro % 8 === 0) avanzar(DIA, 2 * DIA); // la matriz se arma en varios días
  }
  avanzar(3 * HORA, DIA);
  eventoProc('UPDATE', E, {
    objetivos: demo.objetivos,
    alcance: demo.alcance,
  });

  // ==== 2. Revisión, observación, aprobación y versiones =====================
  const observacion = MOTIVOS_OBSERVACION[indice % MOTIVOS_OBSERVACION.length];
  const enviarRevision = () => {
    avanzar(DIA, 3 * DIA);
    cambiarEstado(
      'En revisión',
      E,
      'Enviado a revisión de Planificación y visto bueno técnico.',
    );
  };
  const observar = () => {
    avanzar(2 * DIA, 5 * DIA);
    cambiarEstado('Borrador', VP, observacion);
  };

  const final = demo.estado_version;
  if (final === 'Borrador') {
    if (indice % 2 === 0) {
      enviarRevision();
      observar();
    }
    aplicarModificaciones(3);
  } else if (final === 'En revisión') {
    aplicarModificaciones(2);
    enviarRevision();
    if (indice % 2 === 1) {
      observar();
      aplicarModificaciones(2);
      enviarRevision();
    }
  } else {
    versiones.forEach((_, ciclo) => {
      if (ciclo === 0) {
        enviarRevision();
        observar();
        aplicarModificaciones(3);
        enviarRevision();
      } else {
        avanzar(60 * DIA, 120 * DIA);
        cambiarEstado(
          'Borrador',
          E,
          MOTIVOS_REAPERTURA[(indice + ciclo) % MOTIVOS_REAPERTURA.length],
        );
        aplicarModificaciones(2);
        enviarRevision();
      }
      avanzar(2 * DIA, 6 * DIA);
      cambiarEstado(
        'Aprobado',
        VT,
        'Visto bueno técnico otorgado: el procedimiento cumple la normativa y el MOF vigente.',
      );
    });
    if (final === 'Renovado') {
      avanzar(90 * DIA, 150 * DIA);
      cambiarEstado(
        'Renovado',
        VT,
        'Ratificado en la revisión anual: se mantiene vigente sin cambios de fondo.',
      );
    }
  }

  if (
    estado.estado_version !== demo.estado_version ||
    (estado.version ?? '') !== (demo.version ?? '')
  ) {
    console.warn(
      `  ! Historial de ${demo.codigo} termina en ${estado.estado_version} v${estado.version}, ` +
        `pero el procedimiento está en ${demo.estado_version} v${demo.version}`,
    );
  }

  // ==== 3. Materialización ====================================================
  const fin =
    Date.now() - (1 + (indice % 5)) * DIA * 60_000 - rnd(1, 8) * HORA * 60_000;
  const inicio = fin - t * 60_000;
  const fecha = (min: number) => new Date(inicio + min * 60_000);
  const snapshotProc = (e: EstadoProcedimiento, cuando: Date) => ({
    ...finalSnap,
    ...e,
    estado: finalSnap.estado,
    id_elaborador: E,
    updatedAt: cuando.toISOString(),
    createdAt: fecha(0).toISOString(),
  });

  await manager.query(
    `DELETE FROM "Auditoria_Cambios"
      WHERE tabla_afectada = 'Procedimiento' AND id_registro_original = $1`,
    [id],
  );

  let ultimaFechaProc = fecha(0);
  for (const e of eventos) {
    const cuando = fecha(e.t);
    let ant = e.ant;
    let nue = e.nue;
    if (e.proc) {
      ant = e.proc.ant ? snapshotProc(e.proc.ant, ultimaFechaProc) : {};
      nue = snapshotProc(e.proc.nue, cuando);
      ultimaFechaProc = cuando;
    } else if (e.tabla !== 'Procedimiento' && nue) {
      nue = { ...nue, updatedAt: cuando.toISOString() };
      if (e.accion === 'CREATE') nue.createdAt = cuando.toISOString();
    }
    await manager.query(
      `INSERT INTO "Auditoria_Cambios"
         (tabla_afectada, id_registro_original, accion, datos_anteriores,
          datos_nuevos, id_usuario, fecha_cambio, motivo_cambio)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        e.tabla,
        e.id,
        e.accion,
        JSON.stringify(ant ?? {}),
        nue ? JSON.stringify(nue) : null,
        e.usuario,
        cuando,
        e.motivo ?? null,
      ],
    );
  }

  // Fechas del procedimiento coherentes con su historial
  await manager.query(
    `UPDATE "Procedimiento" SET created_at = $2, updated_at = $3
      WHERE id_procedimiento = $1`,
    [id, fecha(0), ultimaFechaProc],
  );

  const versionesTxt = versiones.slice(0, versionesAprobadas).join(' -> ');
  console.log(
    `  + Historial: ${eventos.length} registros de auditoría` +
      (versionesTxt ? `, versiones ${versionesTxt}` : ''),
  );
  return eventos.length;
}

/** Código base de una copia de versión ("PRC-DEMO-004-v2.0" → "PRC-DEMO-004"). */
export const codigoBase = (codigo: string) =>
  codigo.replace(/[\s\-_]*v\d+(\.\d+)*$/i, '');

export const esCopiaDeVersion = (demo: ProcedimientoDemo) =>
  codigoBase(demo.codigo) !== demo.codigo;

export type { PasoCreado };
