import { EntityManager, EntityTarget, In, ObjectLiteral } from 'typeorm';
import { AuditoriaService } from '../versiones/auditoria.service';
import { Operacion } from './entities/operacion.entity';
import { Actividad } from './entities/actividad.entity';
import { Tarea } from './entities/tarea.entity';
import { CondicionTarea } from './entities/condicion-tarea.entity';
import { OperacionCargo } from './entities/operacion-cargo.entity';
import { Riesgo } from '../recursos/entities/riesgo.entity';
import { Control } from '../recursos/entities/control.entity';
import { Requisitos } from '../recursos/entities/requisitos.entity';
import { DocumentoSalida } from './entities/documento-salida.entity';
import { DocumentoReferencia } from '../recursos/entities/documento-referencia.entity';

/**
 * Borrado lógico en cascada del flujo de un procedimiento.
 *
 * Todas las funciones trabajan con el `EntityManager` de una transacción
 * abierta por quien las llama: o se borra todo (con su auditoría) o nada.
 * Cada registro borrado deja un `DELETE` en la auditoría con su estado previo.
 */
export interface ContextoCascada {
  manager: EntityManager;
  auditoria: AuditoriaService;
  idUsuario?: number;
}

async function borrarYAuditar<T extends ObjectLiteral>(
  ctx: ContextoCascada,
  entidad: EntityTarget<T>,
  tabla: string,
  pk: keyof T & string,
  filas: T[],
): Promise<void> {
  if (!filas.length) return;
  const ids = filas.map((f) => f[pk] as number);
  await ctx.manager.softDelete(entidad, { [pk]: In(ids) } as never);
  for (const fila of filas) {
    await ctx.auditoria.registrarCambio(
      tabla,
      fila[pk] as number,
      'DELETE',
      fila,
      null,
      ctx.idUsuario,
      undefined,
      ctx.manager,
    );
  }
}

/** Borra las tareas, sus condiciones, y desengancha las condiciones que apuntan a ellas. */
export async function borrarTareas(
  ctx: ContextoCascada,
  tareaIds: number[],
): Promise<void> {
  if (!tareaIds.length) return;
  const m = ctx.manager;

  const condiciones = await m.find(CondicionTarea, {
    where: { id_tarea: In(tareaIds) },
  });
  await borrarYAuditar(
    ctx,
    CondicionTarea,
    'CondicionTarea',
    'id_condicion',
    condiciones,
  );

  // Condiciones de otras tareas cuyo destino IF/ELSE desaparece.
  const apuntan = await m.find(CondicionTarea, {
    where: [
      { id_tarea_siguiente_if: In(tareaIds) },
      { id_tarea_siguiente_else: In(tareaIds) },
    ],
  });
  for (const condicion of apuntan) {
    const antes = { ...condicion };
    if (tareaIds.includes(Number(condicion.id_tarea_siguiente_if))) {
      condicion.id_tarea_siguiente_if = null;
    }
    if (tareaIds.includes(Number(condicion.id_tarea_siguiente_else))) {
      condicion.id_tarea_siguiente_else = null;
    }
    await m.update(CondicionTarea, condicion.id_condicion, {
      id_tarea_siguiente_if: condicion.id_tarea_siguiente_if,
      id_tarea_siguiente_else: condicion.id_tarea_siguiente_else,
    });
    await ctx.auditoria.registrarCambio(
      'CondicionTarea',
      condicion.id_condicion,
      'UPDATE',
      antes,
      condicion,
      ctx.idUsuario,
      'Destino eliminado',
      m,
    );
  }

  const tareas = await m.find(Tarea, { where: { id_tarea: In(tareaIds) } });
  await borrarYAuditar(ctx, Tarea, 'Tarea', 'id_tarea', tareas);
}

/** Borra las actividades y sus tareas. */
export async function borrarActividades(
  ctx: ContextoCascada,
  actividadIds: number[],
): Promise<void> {
  if (!actividadIds.length) return;
  const tareas = await ctx.manager.find(Tarea, {
    where: { id_actividad: In(actividadIds) },
  });
  await borrarTareas(
    ctx,
    tareas.map((t) => t.id_tarea),
  );
  const actividades = await ctx.manager.find(Actividad, {
    where: { id_actividad: In(actividadIds) },
  });
  await borrarYAuditar(
    ctx,
    Actividad,
    'Actividad',
    'id_actividad',
    actividades,
  );
}

/**
 * Borra las operaciones con todo lo que cuelga de ellas: actividades, tareas,
 * condiciones, responsables, riesgos, controles, requisitos, documentos de
 * salida y los documentos de referencia que solo usaban esas operaciones.
 */
export async function borrarOperaciones(
  ctx: ContextoCascada,
  operacionIds: number[],
): Promise<void> {
  if (!operacionIds.length) return;
  const m = ctx.manager;
  const porOperacion = { id_operacion: In(operacionIds) };

  const actividades = await m.find(Actividad, {
    where: { id_operaciones: In(operacionIds) },
  });
  await borrarActividades(
    ctx,
    actividades.map((a) => a.id_actividad),
  );

  await borrarYAuditar(
    ctx,
    OperacionCargo,
    'OperacionCargo',
    'id',
    await m.find(OperacionCargo, { where: porOperacion }),
  );
  await borrarYAuditar(
    ctx,
    Riesgo,
    'Riesgo',
    'id_riesgo',
    await m.find(Riesgo, { where: porOperacion }),
  );
  await borrarYAuditar(
    ctx,
    Control,
    'Control',
    'id_control',
    await m.find(Control, { where: porOperacion }),
  );
  await borrarYAuditar(
    ctx,
    Requisitos,
    'Requisitos',
    'id_requisitos',
    await m.find(Requisitos, { where: porOperacion }),
  );
  await borrarYAuditar(
    ctx,
    DocumentoSalida,
    'DocumentoSalida',
    'id_documento_salida',
    await m.find(DocumentoSalida, { where: porOperacion }),
  );

  // Documentos de referencia que ninguna otra operación activa sigue usando.
  const exclusivos: Array<{ id: number }> = await m.query(
    `SELECT DISTINCT d.id_documento_referencia AS id
       FROM documento_referencia d
       JOIN operacion_documento_referencia odr
         ON odr.id_documento_referencia = d.id_documento_referencia
      WHERE odr.id_operacion = ANY($1)
        AND d.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1
            FROM operacion_documento_referencia otra
            JOIN "Operacion" o ON o.id_operaciones = otra.id_operacion
           WHERE otra.id_documento_referencia = d.id_documento_referencia
             AND o.deleted_at IS NULL
             AND NOT (otra.id_operacion = ANY($1))
        )`,
    [operacionIds],
  );
  if (exclusivos.length) {
    await borrarYAuditar(
      ctx,
      DocumentoReferencia,
      'DocumentoReferencia',
      'id_documento_referencia',
      await m.find(DocumentoReferencia, {
        where: { id_documento_referencia: In(exclusivos.map((d) => d.id)) },
      }),
    );
  }

  const operaciones = await m.find(Operacion, {
    where: { id_operaciones: In(operacionIds) },
  });
  await borrarYAuditar(
    ctx,
    Operacion,
    'Operacion',
    'id_operaciones',
    operaciones,
  );
}

/** Borra todo el flujo (operaciones y dependientes) de un procedimiento. */
export async function borrarFlujoDeProcedimiento(
  ctx: ContextoCascada,
  idProcedimiento: number,
): Promise<void> {
  const operaciones = await ctx.manager.find(Operacion, {
    where: { id_procedimiento: idProcedimiento },
  });
  await borrarOperaciones(
    ctx,
    operaciones.map((o) => o.id_operaciones),
  );
}
