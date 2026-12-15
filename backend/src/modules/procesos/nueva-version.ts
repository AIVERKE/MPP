import { EntityManager, EntityTarget, In, ObjectLiteral } from 'typeorm';
import { AuditoriaService } from '../versiones/auditoria.service';
import { Procedimiento } from './entities/procedimiento.entity';
import { Operacion } from '../flujo/entities/operacion.entity';
import { OperacionCargo } from '../flujo/entities/operacion-cargo.entity';
import { Actividad } from '../flujo/entities/actividad.entity';
import { Tarea } from '../flujo/entities/tarea.entity';
import { CondicionTarea } from '../flujo/entities/condicion-tarea.entity';
import { Riesgo } from '../recursos/entities/riesgo.entity';
import { Control } from '../recursos/entities/control.entity';
import { Requisitos } from '../recursos/entities/requisitos.entity';
import { DocumentoSalida } from '../flujo/entities/documento-salida.entity';
import { DocumentoReferencia } from '../recursos/entities/documento-referencia.entity';

/**
 * Copia de un procedimiento publicado como nueva versión en Borrador.
 *
 * Se copian la cabecera, las instalaciones, todo el flujo (operaciones,
 * responsables, actividades, tareas y condiciones con sus destinos
 * remapeados), los riesgos, controles, requisitos, documentos de salida y
 * documentos de referencia de cada operación. Los documentos se duplican porque la matriz edita su
 * texto en el sitio: compartidos, editar el borrador cambiaría la versión
 * publicada. Normativas, indicadores, sistemas y equipos son catálogos
 * compartidos: se vinculan los mismos.
 *
 * Todo ocurre en la transacción `m`; cada fila creada queda auditada.
 */
export interface ContextoCopia {
  m: EntityManager;
  auditoria: AuditoriaService;
  idUsuario?: number;
  motivo: string;
}

/** Tablas N:M procedimiento ↔ catálogo y la columna del catálogo. */
const VINCULOS_PROCEDIMIENTO: ReadonlyArray<[tabla: string, columna: string]> =
  [
    ['procedimiento_sistema_informacion', 'id_sistema_informacion'],
    ['equipos_procedimientos', 'id_equipo'],
    ['normativa_procedimiento', 'id_normativa'],
    ['procedimiento_indicador', 'id_indicador'],
  ];

/** Inserta copias de las filas (sin pk ni fechas) y devuelve id viejo → id nuevo. */
async function copiarFilas<T extends ObjectLiteral>(
  ctx: ContextoCopia,
  entidad: EntityTarget<T>,
  tabla: string,
  filas: T[],
  cambios: (fila: T) => Partial<T>,
): Promise<Map<number, number>> {
  const meta = ctx.m.connection.getMetadata(entidad);
  const pk = meta.primaryColumns[0].propertyName;
  const omitir = [
    ...meta.primaryColumns,
    meta.createDateColumn,
    meta.updateDateColumn,
    meta.deleteDateColumn,
  ]
    .filter((c) => c != null)
    .map((c) => c.propertyName);

  const mapa = new Map<number, number>();
  const repo = ctx.m.getRepository<T>(entidad);
  for (const fila of filas) {
    const datos: Record<string, unknown> = { ...fila };
    for (const prop of omitir) delete datos[prop];
    Object.assign(datos, cambios(fila));
    const guardada = await repo.save(repo.create(datos as T));
    const idNuevo = Number(guardada[pk]);
    mapa.set(Number(fila[pk]), idNuevo);
    await ctx.auditoria.registrarCambio(
      tabla,
      idNuevo,
      'CREATE',
      {},
      guardada,
      ctx.idUsuario,
      ctx.motivo,
      ctx.m,
    );
  }
  return mapa;
}

function remapear(
  mapa: Map<number, number>,
  id: number | null | undefined,
): number | null {
  if (id == null) return null;
  return mapa.get(Number(id)) ?? null;
}

/** Crea la copia y devuelve el id del nuevo procedimiento. */
export async function copiarProcedimiento(
  ctx: ContextoCopia,
  origen: Procedimiento,
  datos: { codigo: string; version: string | null },
): Promise<number> {
  const { m } = ctx;
  const idOrigen = origen.id_procedimiento;

  // Cabecera (con sus instalaciones, que es una relación N:M del propio procedimiento).
  const procMap = await copiarFilas(
    ctx,
    Procedimiento,
    'Procedimiento',
    [origen],
    () => ({
      codigo: datos.codigo,
      version: datos.version as string,
      estado_version: 'Borrador' as const,
      estado: 'Borrador',
      id_elaborador: ctx.idUsuario ?? null,
      instalaciones: origen.instalaciones ?? [],
    }),
  );
  const idNuevo = procMap.get(idOrigen) as number;

  for (const [tabla, columna] of VINCULOS_PROCEDIMIENTO) {
    await m.query(
      `INSERT INTO ${tabla} (${columna}, id_procedimiento)
       SELECT ${columna}, $2 FROM ${tabla} WHERE id_procedimiento = $1`,
      [idOrigen, idNuevo],
    );
  }

  // Flujo
  const operaciones = await m.find(Operacion, {
    where: { id_procedimiento: idOrigen },
    order: { orden: 'ASC', id_operaciones: 'ASC' },
  });
  const opMap = await copiarFilas(
    ctx,
    Operacion,
    'Operacion',
    operaciones,
    () => ({ id_procedimiento: idNuevo }),
  );
  const opIds = [...opMap.keys()];
  if (!opIds.length) return idNuevo;
  const porOperacion = { id_operacion: In(opIds) };
  const nuevaOp = (f: { id_operacion: number }) => ({
    id_operacion: opMap.get(Number(f.id_operacion)) as number,
  });

  await copiarFilas(
    ctx,
    OperacionCargo,
    'OperacionCargo',
    await m.find(OperacionCargo, { where: porOperacion }),
    nuevaOp,
  );
  await copiarFilas(
    ctx,
    Riesgo,
    'Riesgo',
    await m.find(Riesgo, { where: porOperacion }),
    nuevaOp,
  );
  await copiarFilas(
    ctx,
    Control,
    'Control',
    await m.find(Control, { where: porOperacion }),
    nuevaOp,
  );
  await copiarFilas(
    ctx,
    Requisitos,
    'Requisitos',
    await m.find(Requisitos, { where: porOperacion }),
    nuevaOp,
  );
  await copiarFilas(
    ctx,
    DocumentoSalida,
    'DocumentoSalida',
    await m.find(DocumentoSalida, { where: porOperacion }),
    nuevaOp,
  );

  // Documentos de referencia: una copia por cada vínculo operación ↔ documento.
  const vinculosDoc = await m.query<
    Array<{ id_operacion: number; id_documento_referencia: number }>
  >(
    `SELECT odr.id_operacion, odr.id_documento_referencia
       FROM operacion_documento_referencia odr
       JOIN documento_referencia d
         ON d.id_documento_referencia = odr.id_documento_referencia
      WHERE odr.id_operacion = ANY($1) AND d.deleted_at IS NULL`,
    [opIds],
  );
  if (vinculosDoc.length) {
    const documentos = await m.find(DocumentoReferencia, {
      where: {
        id_documento_referencia: In(
          vinculosDoc.map((v) => v.id_documento_referencia),
        ),
      },
    });
    for (const vinculo of vinculosDoc) {
      const doc = documentos.find(
        (d) =>
          d.id_documento_referencia === Number(vinculo.id_documento_referencia),
      );
      if (!doc) continue;
      await copiarFilas(
        ctx,
        DocumentoReferencia,
        'DocumentoReferencia',
        [doc],
        () => ({
          operaciones: [
            {
              id_operaciones: opMap.get(Number(vinculo.id_operacion)),
            } as Operacion,
          ],
        }),
      );
    }
  }

  const actividades = await m.find(Actividad, {
    where: { id_operaciones: In(opIds) },
  });
  const actMap = await copiarFilas(
    ctx,
    Actividad,
    'Actividad',
    actividades,
    (a) => ({
      id_operaciones: opMap.get(Number(a.id_operaciones)) as number,
    }),
  );

  const actIds = [...actMap.keys()];
  if (!actIds.length) return idNuevo;
  const tareas = await m.find(Tarea, { where: { id_actividad: In(actIds) } });
  const tareaMap = await copiarFilas(ctx, Tarea, 'Tarea', tareas, (t) => ({
    id_actividad: actMap.get(Number(t.id_actividad)) as number,
  }));

  const tareaIds = [...tareaMap.keys()];
  if (!tareaIds.length) return idNuevo;
  const condiciones = await m.find(CondicionTarea, {
    where: { id_tarea: In(tareaIds) },
  });
  await copiarFilas(
    ctx,
    CondicionTarea,
    'CondicionTarea',
    condiciones,
    (c) => ({
      id_tarea: tareaMap.get(Number(c.id_tarea)) as number,
      id_tarea_siguiente_if: remapear(tareaMap, c.id_tarea_siguiente_if),
      id_tarea_siguiente_else: remapear(tareaMap, c.id_tarea_siguiente_else),
    }),
  );

  return idNuevo;
}
