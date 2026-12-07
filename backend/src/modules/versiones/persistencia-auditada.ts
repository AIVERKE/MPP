import { DataSource, EntityManager, ObjectLiteral, Repository } from 'typeorm';
import { AuditoriaService } from './auditoria.service';

/** Dónde y cómo se guarda una entidad auditada. */
export interface DestinoAuditado<T extends ObjectLiteral> {
  /** Nombre con el que se registra en Auditoria_Cambios. */
  tabla: string;
  repo: Repository<T>;
  pk: keyof T & string;
  /** Relee el registro (con sus relaciones) dentro de la transacción. */
  leer: (id: number, m: EntityManager) => Promise<T>;
}

function clonar<T>(valor: T): T {
  return JSON.parse(JSON.stringify(valor)) as T;
}

/**
 * Guarda la entidad y su registro de auditoría en la misma transacción:
 * si falla la auditoría no queda un cambio sin rastro (ni al revés).
 * `antes` null → CREATE; si no → UPDATE.
 */
export async function guardarAuditado<T extends ObjectLiteral>(
  dataSource: DataSource,
  auditoria: AuditoriaService,
  destino: DestinoAuditado<T>,
  entidad: T,
  antes: object | null,
  idUsuario?: number,
): Promise<T> {
  return dataSource.transaction(async (m) => {
    const guardado = await m
      .getRepository<T>(destino.repo.target)
      .save(entidad);
    const id = guardado[destino.pk] as number;
    const despues = await destino.leer(id, m);
    await auditoria.registrarCambio(
      destino.tabla,
      id,
      antes ? 'UPDATE' : 'CREATE',
      antes ?? {},
      despues,
      idUsuario,
      undefined,
      m,
    );
    return despues;
  });
}

/** Borrado lógico y su auditoría en la misma transacción. */
export async function eliminarAuditado<T extends ObjectLiteral>(
  dataSource: DataSource,
  auditoria: AuditoriaService,
  destino: DestinoAuditado<T>,
  entidad: T,
  idUsuario?: number,
): Promise<void> {
  const antes = clonar(entidad);
  await dataSource.transaction(async (m) => {
    await m.getRepository<T>(destino.repo.target).softRemove(entidad);
    await auditoria.registrarCambio(
      destino.tabla,
      entidad[destino.pk] as number,
      'DELETE',
      antes,
      null,
      idUsuario,
      undefined,
      m,
    );
  });
}
