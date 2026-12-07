import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { SeguridadService } from '../../seguridad/seguridad.service';
import { ROLES_MPP, RolMppNombre } from '../../seguridad/roles.constants';
import {
  ESTADO_EDITABLE,
  EstadoVersion,
  TRANSICIONES,
  buscarTransicion,
  exigeSegregacion,
} from '../estado-procedimiento';

/** Datos de un procedimiento que deciden quién puede tocarlo. */
export interface ProcedimientoAcceso {
  id_procedimiento: number;
  estado_version: EstadoVersion;
  id_elaborador: number | null;
  /** Instalaciones del procedimiento o, si no tiene, unidades de su proceso. */
  unidades: number[];
}

/** Entidades del flujo cuyo procedimiento se puede resolver por id. */
export type ElementoFlujo = 'operacion' | 'actividad' | 'tarea';

const SQL_PROCEDIMIENTO_DE: Record<ElementoFlujo, string> = {
  operacion: `SELECT o.id_operaciones AS id, o.id_procedimiento AS proc
                FROM "Operacion" o
               WHERE o.id_operaciones = ANY($1)`,
  actividad: `SELECT a.id_actividad AS id, o.id_procedimiento AS proc
                FROM "Actividad" a
                JOIN "Operacion" o ON o.id_operaciones = a.id_operaciones
               WHERE a.id_actividad = ANY($1)`,
  tarea: `SELECT t.id_tarea AS id, o.id_procedimiento AS proc
            FROM "Tarea" t
            JOIN "Actividad" a ON a.id_actividad = t.id_actividad
            JOIN "Operacion" o ON o.id_operaciones = a.id_operaciones
           WHERE t.id_tarea = ANY($1)`,
};

/**
 * Reglas de acceso a procedimientos: quién edita contenido, quién gestiona
 * procesos y quién cambia de estado. Es la única fuente de estas reglas; la
 * usan procesos, flujo, recursos y calidad.
 *
 * Cuando se pasa el `EntityManager` de una transacción, las filas de los
 * procedimientos se bloquean (FOR SHARE al editar, FOR UPDATE al cambiar de
 * estado) para que una edición y una aprobación no se crucen.
 */
@Injectable()
export class ProcedimientoAccesoService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly seguridadService: SeguridadService,
  ) {}

  // --- Lectura de datos de acceso ---

  /** Carga estado, elaborador y unidades; 404 si alguno no existe. */
  async cargar(
    ids: number[],
    m?: EntityManager,
    bloqueo?: 'FOR SHARE' | 'FOR UPDATE',
  ): Promise<ProcedimientoAcceso[]> {
    const unicos = [...new Set(ids.map(Number))];
    if (!unicos.length) return [];
    const q = (m ?? this.dataSource.manager).query.bind(
      m ?? this.dataSource.manager,
    ) as (sql: string, p: unknown[]) => Promise<unknown>;

    const filas = (await q(
      `SELECT id_procedimiento, id_proceso, estado_version, id_elaborador
         FROM "Procedimiento"
        WHERE id_procedimiento = ANY($1) AND deleted_at IS NULL
        ${m && bloqueo ? bloqueo : ''}`,
      [unicos],
    )) as Array<{
      id_procedimiento: number;
      id_proceso: number;
      estado_version: EstadoVersion;
      id_elaborador: number | null;
    }>;
    const faltan = unicos.filter(
      (id) => !filas.some((f) => Number(f.id_procedimiento) === id),
    );
    if (faltan.length) {
      throw new NotFoundException(
        `Procedimiento con ID ${faltan.join(', ')} no encontrado`,
      );
    }

    const instalaciones = (await q(
      `SELECT id_procedimiento, id_unidad FROM procedimiento_instalacion
        WHERE id_procedimiento = ANY($1)`,
      [unicos],
    )) as Array<{ id_procedimiento: number; id_unidad: number }>;
    const unidadesProceso = (await q(
      `SELECT pu.id_proceso, pu.id_unidad FROM proceso_unidad pu
        WHERE pu.id_proceso = ANY($1)`,
      [[...new Set(filas.map((f) => Number(f.id_proceso)))]],
    )) as Array<{ id_proceso: number; id_unidad: number }>;

    return filas.map((f) => {
      const propias = instalaciones
        .filter(
          (i) => Number(i.id_procedimiento) === Number(f.id_procedimiento),
        )
        .map((i) => Number(i.id_unidad));
      const delProceso = unidadesProceso
        .filter((u) => Number(u.id_proceso) === Number(f.id_proceso))
        .map((u) => Number(u.id_unidad));
      return {
        id_procedimiento: Number(f.id_procedimiento),
        estado_version: f.estado_version,
        id_elaborador: f.id_elaborador == null ? null : Number(f.id_elaborador),
        unidades: [...new Set(propias.length ? propias : delProceso)],
      };
    });
  }

  /** Unidades de un proceso (para los procedimientos que no tienen instalaciones). */
  async unidadesDeProceso(
    idProceso: number,
    m?: EntityManager,
  ): Promise<number[]> {
    const filas = await (m ?? this.dataSource.manager).query<
      Array<{ id_unidad: number }>
    >(`SELECT id_unidad FROM proceso_unidad WHERE id_proceso = $1`, [
      idProceso,
    ]);
    return filas.map((f) => Number(f.id_unidad));
  }

  /** Procedimientos a los que pertenecen operaciones, actividades o tareas. */
  async procedimientosDe(
    tipo: ElementoFlujo,
    ids: Array<number | null | undefined>,
    m?: EntityManager,
  ): Promise<number[]> {
    const validos = [
      ...new Set(ids.filter((id): id is number => id != null).map(Number)),
    ];
    if (!validos.length) return [];
    const filas = await (m ?? this.dataSource.manager).query<
      Array<{ id: number; proc: number }>
    >(SQL_PROCEDIMIENTO_DE[tipo], [validos]);
    if (filas.length !== validos.length) {
      const encontrados = new Set(filas.map((f) => Number(f.id)));
      const faltan = validos.filter((id) => !encontrados.has(id));
      throw new NotFoundException(
        `${tipo} con ID ${faltan.join(', ')} no encontrada`,
      );
    }
    return [...new Set(filas.map((f) => Number(f.proc)))];
  }

  // --- Roles y alcance ---

  async roles(idUsuario: number | undefined): Promise<string[]> {
    if (!idUsuario) {
      throw new ForbiddenException(
        'Se requiere autenticación para esta operación',
      );
    }
    const roles = await this.seguridadService.getNombresRoles(idUsuario);
    if (!this.seguridadService.tieneRolEscritura(roles)) {
      throw new ForbiddenException(
        'Su rol es de solo lectura; no puede crear, modificar ni eliminar recursos',
      );
    }
    return roles;
  }

  private async tieneAlcance(
    idUsuario: number,
    rol: RolMppNombre,
    unidades: number[],
  ): Promise<boolean> {
    if (!unidades.length) return false;
    const autorizadas = new Set(
      await this.seguridadService.getUnidadesAlcance(idUsuario, rol),
    );
    return unidades.some((u) => autorizadas.has(u));
  }

  /** Elaborador con alcance sobre alguna de las unidades, o Super admin. */
  private async assertElaboradorDe(
    idUsuario: number,
    roles: string[],
    unidades: number[],
    queSeHace: string,
  ): Promise<void> {
    if (this.seguridadService.esSuperAdmin(roles)) return;
    if (!roles.includes(ROLES_MPP.ELABORADOR)) {
      throw new ForbiddenException(
        `Solo un Elaborador o el Super admin pueden ${queSeHace}`,
      );
    }
    if (!(await this.tieneAlcance(idUsuario, ROLES_MPP.ELABORADOR, unidades))) {
      throw new ForbiddenException(
        `No tiene alcance de Elaborador sobre las unidades para ${queSeHace}`,
      );
    }
  }

  // --- Reglas ---

  /**
   * Editar el contenido de uno o varios procedimientos (cabecera, flujo,
   * recursos, vínculos de calidad, borrado): deben estar en Borrador y el
   * usuario ser Elaborador con alcance sobre sus unidades actuales (y sobre
   * las nuevas, si se cambian) o Super admin.
   */
  async assertPuedeEditarContenido(
    idUsuario: number | undefined,
    idsProcedimiento: number | number[],
    opciones: { m?: EntityManager; unidadesNuevas?: number[] } = {},
  ): Promise<void> {
    const ids = Array.isArray(idsProcedimiento)
      ? idsProcedimiento
      : [idsProcedimiento];
    if (!ids.length) return;
    const roles = await this.roles(idUsuario);
    const procs = await this.cargar(ids, opciones.m, 'FOR SHARE');

    for (const proc of procs) {
      if (proc.estado_version !== ESTADO_EDITABLE) {
        throw new ConflictException(
          `El procedimiento ${proc.id_procedimiento} está "${proc.estado_version}": ` +
            `solo se edita en ${ESTADO_EDITABLE}. ` +
            (proc.estado_version === 'En revisión'
              ? 'Pida que lo devuelvan a Borrador para modificarlo.'
              : 'Cree una nueva versión para modificarlo.'),
        );
      }
      await this.assertElaboradorDe(
        idUsuario as number,
        roles,
        proc.unidades,
        'editar este procedimiento',
      );
    }
    if (opciones.unidadesNuevas) {
      await this.assertElaboradorDe(
        idUsuario as number,
        roles,
        opciones.unidadesNuevas,
        'asignar el procedimiento a esas unidades',
      );
    }
  }

  /** Igual que la anterior, resolviendo el procedimiento desde el flujo. */
  async assertPuedeEditarFlujo(
    idUsuario: number | undefined,
    tipo: ElementoFlujo,
    ids: Array<number | null | undefined>,
    m?: EntityManager,
  ): Promise<void> {
    const procs = await this.procedimientosDe(tipo, ids, m);
    await this.assertPuedeEditarContenido(idUsuario, procs, { m });
  }

  /** Crear un procedimiento: Elaborador con alcance sobre sus unidades, o Super admin. */
  async assertPuedeCrearProcedimiento(
    idUsuario: number | undefined,
    unidades: number[],
  ): Promise<void> {
    const roles = await this.roles(idUsuario);
    await this.assertElaboradorDe(
      idUsuario as number,
      roles,
      unidades,
      'crear procedimientos en esas unidades',
    );
  }

  /**
   * Crear, modificar o borrar un proceso (y sus cargos): Elaborador con
   * alcance sobre las unidades actuales del proceso y sobre las nuevas, o
   * Super admin.
   */
  async assertPuedeGestionarProceso(
    idUsuario: number | undefined,
    unidadesActuales: number[] | null,
    unidadesNuevas?: number[],
  ): Promise<void> {
    const roles = await this.roles(idUsuario);
    if (unidadesActuales) {
      await this.assertElaboradorDe(
        idUsuario as number,
        roles,
        unidadesActuales,
        'modificar este proceso',
      );
    }
    if (unidadesNuevas) {
      await this.assertElaboradorDe(
        idUsuario as number,
        roles,
        unidadesNuevas,
        'asignar el proceso a esas unidades',
      );
    }
  }

  /** Crear una nueva versión de un procedimiento publicado. */
  async assertPuedeCrearVersion(
    idUsuario: number | undefined,
    proc: ProcedimientoAcceso,
  ): Promise<void> {
    if (
      proc.estado_version !== 'Aprobado' &&
      proc.estado_version !== 'Renovado'
    ) {
      throw new ConflictException(
        `Solo se crea una nueva versión de un procedimiento Aprobado o Renovado ` +
          `(este está "${proc.estado_version}"; edítelo directamente).`,
      );
    }
    const roles = await this.roles(idUsuario);
    await this.assertElaboradorDe(
      idUsuario as number,
      roles,
      proc.unidades,
      'crear una nueva versión de este procedimiento',
    );
  }

  /**
   * Cambio de estado. 409 si la transición no existe en la máquina de
   * estados; 403 si existe pero el usuario no puede ejecutarla.
   */
  async assertPuedeTransicionar(
    idUsuario: number | undefined,
    proc: ProcedimientoAcceso,
    nuevo: EstadoVersion,
  ): Promise<void> {
    const roles = await this.roles(idUsuario);
    const esSuperAdmin = this.seguridadService.esSuperAdmin(roles);
    const regla = buscarTransicion(proc.estado_version, nuevo);
    if (!regla && !esSuperAdmin) {
      throw new ConflictException(
        `Transición no permitida: ${proc.estado_version} → ${nuevo}`,
      );
    }
    if (
      exigeSegregacion(nuevo) &&
      proc.id_elaborador != null &&
      proc.id_elaborador === idUsuario
    ) {
      throw new ForbiddenException(
        'Segregación de funciones: quien elaboró el procedimiento no puede aprobarlo',
      );
    }
    if (esSuperAdmin || !regla) return;

    for (const permiso of regla.permitidos) {
      if (!roles.includes(permiso.rol)) continue;
      if (
        !permiso.exigeAlcance ||
        (await this.tieneAlcance(
          idUsuario as number,
          permiso.rol,
          proc.unidades,
        ))
      ) {
        return;
      }
    }
    const quienes = regla.permitidos.map((p) => p.rol).join(' o ');
    throw new ForbiddenException(
      `Pasar de ${proc.estado_version} a ${nuevo} requiere ser ${quienes} ` +
        `con alcance sobre las unidades del procedimiento`,
    );
  }

  /** Estados a los que el usuario puede llevar el procedimiento ahora. */
  async transicionesDisponibles(
    idUsuario: number | undefined,
    idProcedimiento: number,
  ): Promise<EstadoVersion[]> {
    const [proc] = await this.cargar([idProcedimiento]);
    const roles = idUsuario
      ? await this.seguridadService.getNombresRoles(idUsuario)
      : [];
    if (!this.seguridadService.tieneRolEscritura(roles)) return [];

    const candidatos = this.seguridadService.esSuperAdmin(roles)
      ? (['Borrador', 'En revisión', 'Aprobado', 'Renovado'] as EstadoVersion[])
      : TRANSICIONES.filter((t) => t.de === proc.estado_version).map(
          (t) => t.a,
        );
    const disponibles: EstadoVersion[] = [];
    for (const estado of candidatos) {
      if (estado === proc.estado_version) continue;
      try {
        await this.assertPuedeTransicionar(idUsuario, proc, estado);
        disponibles.push(estado);
      } catch {
        // no disponible para este usuario
      }
    }
    return disponibles;
  }
}
