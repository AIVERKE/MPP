import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository, In } from 'typeorm';
import { Proceso } from './entities/proceso.entity';
import { Procedimiento } from './entities/procedimiento.entity';
import { CargoProceso } from './entities/cargo-proceso.entity';
import { CreateProcesoDto, UpdateProcesoDto } from './dto/proceso.dto';
import {
  CambiarEstadoProcedimientoDto,
  CreateProcedimientoDto,
  UpdateProcedimientoDto,
} from './dto/procedimiento.dto';
import {
  CreateCargoProcesoDto,
  UpdateCargoProcesoDto,
} from './dto/cargo-proceso.dto';
import { Unidad } from '../estructura-organizacional/entities/unidad.entity';
import { Cargo } from '../estructura-organizacional/entities/cargo.entity';
import { AuditoriaService } from '../versiones/auditoria.service';
import { VersionesService } from '../versiones/versiones.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import {
  ESTADOS_PUBLICADOS,
  esEstadoPublicado,
} from '../seguridad/roles.constants';
import {
  DestinoAuditado,
  eliminarAuditado,
  guardarAuditado,
} from '../versiones/persistencia-auditada';
import { aplicarCambios } from '../../common/aplicar-cambios.util';
import { borrarFlujoDeProcedimiento } from '../flujo/flujo-cascada';
import { ProcedimientoAccesoService } from './acceso/procedimiento-acceso.service';
import { ESTADO_INICIAL, EstadoVersion } from './estado-procedimiento';
import { copiarProcedimiento } from './nueva-version';

export type ProcedimientosListFilters = {
  q?: string;
  id_unidad?: number;
  tipo_proceso?: string;
  page?: number;
  limit?: number;
};

/** Tope de procedimientos por página. */
export const MAX_LIMIT_PROCEDIMIENTOS = 100;

export interface PaginaProcedimientos {
  data: Procedimiento[];
  total: number;
  page: number;
  limit: number;
}

/** Escapa los comodines de LIKE para buscar el texto tal cual. */
function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function cloneEntity<T>(entity: T): T {
  return JSON.parse(JSON.stringify(entity)) as T;
}

/** Campos de cabecera que cuentan como contenido (no estado ni versión). */
const CAMPOS_CONTENIDO = [
  'id_proceso',
  'codigo',
  'nombre',
  'objetivos',
  'alcance',
  'periodicidad',
] as const;

function mismoValor(a: unknown, b: unknown): boolean {
  const n = (v: unknown) =>
    v === null || v === undefined ? '' : String(v as string | number);
  return n(a) === n(b);
}

function mismosIds(a: number[], b: number[]): boolean {
  const sa = new Set(a.map(Number));
  const sb = new Set(b.map(Number));
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

/** Código base sin el sufijo de versión ("PRC-001-v1.1" → "PRC-001"). */
function codigoBase(codigo: string | null | undefined, id: number): string {
  const base = (codigo ?? '').replace(/[\s\-_]*v\d+(\.\d+)*$/i, '').trim();
  return base || `PROC-${id}`;
}

@Injectable()
export class ProcesosService {
  constructor(
    @InjectRepository(Proceso)
    private readonly procesoRepository: Repository<Proceso>,
    @InjectRepository(Procedimiento)
    private readonly procedimientoRepository: Repository<Procedimiento>,
    @InjectRepository(CargoProceso)
    private readonly cargoProcesoRepository: Repository<CargoProceso>,
    @InjectRepository(Unidad)
    private readonly unidadRepository: Repository<Unidad>,
    @InjectRepository(Cargo)
    private readonly cargoRepository: Repository<Cargo>,
    private readonly auditoriaService: AuditoriaService,
    private readonly versionesService: VersionesService,
    private readonly seguridadService: SeguridadService,
    private readonly acceso: ProcedimientoAccesoService,
    private readonly dataSource: DataSource,
  ) {}

  private get destinoProceso(): DestinoAuditado<Proceso> {
    return {
      tabla: 'Proceso',
      repo: this.procesoRepository,
      pk: 'id_proceso',
      leer: (id, m) => this.findOneProceso(id, m),
    };
  }

  private get destinoCargoProceso(): DestinoAuditado<CargoProceso> {
    return {
      tabla: 'CargoProceso',
      repo: this.cargoProcesoRepository,
      pk: 'id',
      leer: (id, m) => this.findOneCargoProceso(id, m),
    };
  }

  /** Alcance sobre las unidades del proceso indicado (Elaborador o Super admin). */
  private async assertPuedeGestionarProcesoId(
    idUsuario: number | undefined,
    idProceso: number,
  ): Promise<void> {
    await this.acceso.assertPuedeGestionarProceso(
      idUsuario,
      await this.acceso.unidadesDeProceso(idProceso),
    );
  }

  // --- Procesos ---

  async createProceso(
    createDto: CreateProcesoDto,
    idUsuario?: number,
  ): Promise<Proceso> {
    const { id_unidades, ...procesoData } = createDto;
    await this.acceso.assertPuedeGestionarProceso(
      idUsuario,
      null,
      id_unidades ?? [],
    );

    // Verificar unicidad de código
    if (procesoData.codigo) {
      const existing = await this.procesoRepository.findOne({
        where: { codigo: procesoData.codigo },
      });
      if (existing) {
        throw new ConflictException(
          `Ya existe un proceso con el código ${procesoData.codigo}`,
        );
      }
    }

    const proceso = this.procesoRepository.create(procesoData);

    if (id_unidades && id_unidades.length > 0) {
      const unidades = await this.unidadRepository.findBy({
        id_unidad: In(id_unidades),
      });
      if (unidades.length !== id_unidades.length) {
        throw new BadRequestException(
          'Una o más unidades especificadas no existen',
        );
      }
      proceso.unidades = unidades;
    }

    try {
      return await guardarAuditado(
        this.dataSource,
        this.auditoriaService,
        this.destinoProceso,
        proceso,
        null,
        idUsuario,
      );
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (error.code === '23505') {
        throw new ConflictException(
          `Ya existe un proceso con el código ${procesoData.codigo}`,
        );
      }
      throw error;
    }
  }

  async findAllProcesos(): Promise<Proceso[]> {
    return await this.procesoRepository.find({
      relations: [
        'unidades',
        'cargoProcesos',
        'cargoProcesos.cargo',
        'cargoProcesos.unidad',
      ],
    });
  }

  async findOneProceso(id: number, m?: EntityManager): Promise<Proceso> {
    const repo = m ? m.getRepository(Proceso) : this.procesoRepository;
    const proceso = await repo.findOne({
      where: { id_proceso: id },
      relations: [
        'unidades',
        'cargoProcesos',
        'cargoProcesos.cargo',
        'cargoProcesos.unidad',
      ],
    });
    if (!proceso)
      throw new NotFoundException(`Proceso con ID ${id} no encontrado`);
    return proceso;
  }

  async updateProceso(
    id: number,
    updateDto: UpdateProcesoDto,
    idUsuario?: number,
  ): Promise<Proceso> {
    const proceso = await this.findOneProceso(id);
    const preSnapshot = cloneEntity(proceso);
    const { id_unidades, ...procesoData } = updateDto;
    await this.acceso.assertPuedeGestionarProceso(
      idUsuario,
      (proceso.unidades ?? []).map((u) => u.id_unidad),
      id_unidades,
    );

    // Verificar unicidad de código si está cambiando
    if (procesoData.codigo && procesoData.codigo !== proceso.codigo) {
      const existing = await this.procesoRepository.findOne({
        where: { codigo: procesoData.codigo },
      });
      if (existing) {
        throw new ConflictException(
          `Ya existe un proceso con el código ${procesoData.codigo}`,
        );
      }
    }

    Object.assign(proceso, procesoData);

    if (id_unidades) {
      const unidades =
        id_unidades.length > 0
          ? await this.unidadRepository.findBy({ id_unidad: In(id_unidades) })
          : [];
      if (id_unidades.length > 0 && unidades.length !== id_unidades.length) {
        throw new BadRequestException(
          'Una o más unidades especificadas no existen',
        );
      }
      proceso.unidades = unidades;
    }

    // cargoProcesos es OneToMany: se gestiona desde /cargo-procesos.
    delete (proceso as Partial<Proceso>).cargoProcesos;

    try {
      return await guardarAuditado(
        this.dataSource,
        this.auditoriaService,
        this.destinoProceso,
        proceso,
        preSnapshot,
        idUsuario,
      );
    } catch (error) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (error.code === '23505') {
        throw new ConflictException(
          `Ya existe un proceso con el código ${procesoData.codigo}`,
        );
      }
      throw error;
    }
  }

  async removeProceso(id: number, idUsuario?: number): Promise<void> {
    const proceso = await this.findOneProceso(id);
    await this.acceso.assertPuedeGestionarProceso(
      idUsuario,
      (proceso.unidades ?? []).map((u) => u.id_unidad),
    );
    const enUso = await this.procedimientoRepository.count({
      where: { id_proceso: id },
    });
    if (enUso > 0) {
      throw new ConflictException(
        `El proceso tiene ${enUso} procedimiento(s); elimínelos o muévalos a otro proceso antes`,
      );
    }
    delete (proceso as Partial<Proceso>).cargoProcesos;
    await eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoProceso,
      proceso,
      idUsuario,
    );
  }

  // --- Procedimientos ---

  async createProcedimiento(
    createDto: CreateProcedimientoDto,
    idUsuario?: number,
  ): Promise<Procedimiento> {
    const { id_instalaciones, ...procedimientoData } = createDto;
    await this.assertProcesoExiste(procedimientoData.id_proceso);

    const unidadIds = id_instalaciones?.length
      ? id_instalaciones
      : await this.acceso.unidadesDeProceso(procedimientoData.id_proceso);
    await this.acceso.assertPuedeCrearProcedimiento(idUsuario, unidadIds);

    // Verificar unicidad de código
    if (procedimientoData.codigo) {
      const existing = await this.procedimientoRepository.findOne({
        where: { codigo: procedimientoData.codigo },
      });
      if (existing) {
        throw new ConflictException(
          `Ya existe un procedimiento con el código ${procedimientoData.codigo}`,
        );
      }
    }

    // Todo procedimiento nace en Borrador y sin versión (se asigna al aprobar).
    const procedimiento = this.procedimientoRepository.create({
      ...procedimientoData,
      estado_version: ESTADO_INICIAL,
      estado: ESTADO_INICIAL,
      id_elaborador: idUsuario ?? null,
    });

    if (id_instalaciones && id_instalaciones.length > 0) {
      const instalaciones = await this.unidadRepository.findBy({
        id_unidad: In(id_instalaciones),
      });
      if (instalaciones.length !== new Set(id_instalaciones).size) {
        throw new BadRequestException(
          'Una o más instalaciones (unidades) especificadas no existen',
        );
      }
      procedimiento.instalaciones = instalaciones;
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const saved = await manager.save(procedimiento);
        const postSnapshot = await this.findOneProcedimientoWithManager(
          saved.id_procedimiento,
          manager,
        );
        await this.auditoriaService.registrarCambio(
          'Procedimiento',
          saved.id_procedimiento,
          'CREATE',
          {},
          postSnapshot,
          idUsuario,
          undefined,
          manager,
        );
        return postSnapshot;
      });
    } catch (error) {
      this.rethrowCodigoDuplicado(error, procedimientoData.codigo);
    }
  }

  /**
   * Lista de procedimientos con los filtros resueltos en SQL (antes se cargaba
   * la tabla entera y se filtraba en memoria).
   *
   * Sin `page` ni `limit` devuelve el array completo, como siempre, porque
   * varias pantallas lo necesitan entero. Con alguno de ellos devuelve una
   * página `{ data, total, page, limit }`, con un máximo de
   * MAX_LIMIT_PROCEDIMIENTOS elementos.
   */
  async findAllProcedimientos(
    idUsuario?: number,
    filters?: ProcedimientosListFilters,
  ): Promise<Procedimiento[] | PaginaProcedimientos> {
    const qb = this.procedimientoRepository
      .createQueryBuilder('procedimiento')
      .leftJoinAndSelect('procedimiento.proceso', 'proceso')
      .leftJoinAndSelect('proceso.unidades', 'proceso_unidades')
      .leftJoinAndSelect('proceso.cargoProcesos', 'cargo_procesos')
      .leftJoinAndSelect('cargo_procesos.cargo', 'cargo_procesos_cargo')
      .leftJoinAndSelect('procedimiento.instalaciones', 'instalaciones')
      .orderBy('procedimiento.id_procedimiento', 'ASC');

    if (idUsuario) {
      const roleNames = await this.seguridadService.getNombresRoles(idUsuario);
      if (this.seguridadService.esSoloConsultor(roleNames)) {
        qb.andWhere('procedimiento.estado_version IN (:...publicados)', {
          publicados: [...ESTADOS_PUBLICADOS],
        });
      }
    }

    const q = filters?.q?.trim();
    if (q) {
      qb.andWhere(
        '(procedimiento.nombre ILIKE :q OR procedimiento.codigo ILIKE :q' +
          ' OR proceso.nombre ILIKE :q OR proceso.codigo ILIKE :q)',
        { q: `%${escaparLike(q)}%` },
      );
    }

    if (filters?.id_unidad != null) {
      // EXISTS en lugar de filtrar los joins: así las relaciones devueltas
      // siguen completas (todas las unidades del proceso, no solo la buscada).
      qb.andWhere(
        `(EXISTS (SELECT 1 FROM proceso_unidad pu
             JOIN "Unidad" u ON u.id_unidad = pu.id_unidad AND u.deleted_at IS NULL
             WHERE pu.id_proceso = procedimiento.id_proceso AND pu.id_unidad = :idUnidad)
          OR EXISTS (SELECT 1 FROM procedimiento_instalacion pi
             JOIN "Unidad" u ON u.id_unidad = pi.id_unidad AND u.deleted_at IS NULL
             WHERE pi.id_procedimiento = procedimiento.id_procedimiento AND pi.id_unidad = :idUnidad))`,
        { idUnidad: Number(filters.id_unidad) },
      );
    }

    if (filters?.tipo_proceso) {
      qb.andWhere('proceso.tipo_proceso = :tipo', {
        tipo: filters.tipo_proceso,
      });
    }

    if (filters?.page == null && filters?.limit == null) {
      return qb.getMany();
    }

    const page = Math.max(1, Math.trunc(Number(filters.page) || 1));
    const limit = Math.min(
      MAX_LIMIT_PROCEDIMIENTOS,
      Math.max(1, Math.trunc(Number(filters.limit) || 20)),
    );
    const [data, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { data, total, page, limit };
  }

  async findOneProcedimiento(
    id: number,
    idUsuario?: number,
  ): Promise<Procedimiento> {
    const procedimiento = await this.procedimientoRepository.findOne({
      where: { id_procedimiento: id },
      relations: [
        'proceso',
        'proceso.unidades',
        'proceso.cargoProcesos',
        'proceso.cargoProcesos.cargo',
        'instalaciones',
      ],
    });
    if (!procedimiento)
      throw new NotFoundException(`Procedimiento con ID ${id} no encontrado`);

    if (idUsuario) {
      const roleNames = await this.seguridadService.getNombresRoles(idUsuario);
      if (
        this.seguridadService.esSoloConsultor(roleNames) &&
        !esEstadoPublicado(procedimiento.estado_version)
      ) {
        throw new ForbiddenException(
          'El rol Consultor solo puede consultar procedimientos publicados',
        );
      }
    }

    return procedimiento;
  }

  async findHistorialVersionesProcedimiento(
    id: number,
    query?: { page?: number; limit?: number },
    idUsuario?: number,
  ) {
    await this.findOneProcedimiento(id, idUsuario);
    return this.auditoriaService.findAll({
      tablaAfectada: 'Procedimiento',
      idRegistroOriginal: id,
      accion: 'VERSION',
      page: query?.page,
      limit: query?.limit,
    });
  }

  private async findOneProcedimientoWithManager(
    id: number,
    manager: EntityManager,
  ): Promise<Procedimiento> {
    const procedimiento = await manager.findOne(Procedimiento, {
      where: { id_procedimiento: id },
      relations: ['proceso', 'instalaciones'],
    });
    if (!procedimiento)
      throw new NotFoundException(`Procedimiento con ID ${id} no encontrado`);
    return procedimiento;
  }

  /** Campos de contenido que el DTO cambia de verdad respecto a la BD. */
  private camposCambiados(
    actual: Procedimiento,
    datos: Partial<Record<(typeof CAMPOS_CONTENIDO)[number], unknown>>,
    idInstalaciones?: number[],
  ): string[] {
    const cambiados: string[] = CAMPOS_CONTENIDO.filter(
      (campo) =>
        datos[campo] !== undefined && !mismoValor(datos[campo], actual[campo]),
    );
    if (
      idInstalaciones !== undefined &&
      !mismosIds(
        idInstalaciones,
        (actual.instalaciones ?? []).map((u) => u.id_unidad),
      )
    ) {
      cambiados.push('id_instalaciones');
    }
    return cambiados;
  }

  /**
   * Edita la cabecera (solo en Borrador, Elaborador con alcance o Super admin).
   *
   * Por compatibilidad con el frontend actual, un `estado_version` distinto
   * del actual se trata como cambio de estado (ver `cambiarEstado`); no se
   * puede combinar con cambios de contenido. Los campos que llegan con el
   * mismo valor que ya tienen no cuentan como cambio, y una petición sin
   * cambios no escribe nada.
   */
  async updateProcedimiento(
    id: number,
    updateDto: UpdateProcedimientoDto,
    idUsuario?: number,
  ): Promise<Procedimiento> {
    await this.acceso.roles(idUsuario);
    const procedimiento = await this.findOneProcedimiento(id);
    const preSnapshot = cloneEntity(procedimiento);
    const {
      id_instalaciones,
      estado_version: nuevoEstado,
      motivo_cambio: motivoCambio,
      // `estado` es un espejo heredado de estado_version: lo mantiene el backend.
      estado: _estadoLegado,
      ...procedimientoData
    } = updateDto;
    void _estadoLegado;

    const cambiados = this.camposCambiados(
      procedimiento,
      procedimientoData,
      id_instalaciones,
    );
    const cambiaEstado =
      nuevoEstado !== undefined && nuevoEstado !== procedimiento.estado_version;

    if (cambiaEstado && cambiados.length) {
      throw new BadRequestException(
        `No se puede cambiar el estado y el contenido a la vez (${cambiados.join(', ')}). ` +
          'Guarde primero el contenido y cambie el estado con PATCH /procesos/procedimientos/:id/estado.',
      );
    }
    if (cambiaEstado) {
      return this.cambiarEstado(
        id,
        { estado_version: nuevoEstado, motivo_cambio: motivoCambio },
        idUsuario,
      );
    }
    if (!cambiados.length) return procedimiento;

    // Verificar unicidad de código si está cambiando
    if (
      procedimientoData.codigo &&
      procedimientoData.codigo !== procedimiento.codigo
    ) {
      const existing = await this.procedimientoRepository.findOne({
        where: { codigo: procedimientoData.codigo },
      });
      if (existing) {
        throw new ConflictException(
          `Ya existe un procedimiento con el código ${procedimientoData.codigo}`,
        );
      }
    }

    if (procedimientoData.id_proceso != null) {
      await this.assertProcesoExiste(procedimientoData.id_proceso);
    }

    if (id_instalaciones) {
      const instalaciones =
        id_instalaciones.length > 0
          ? await this.unidadRepository.findBy({
              id_unidad: In(id_instalaciones),
            })
          : [];
      if (instalaciones.length !== new Set(id_instalaciones).size) {
        throw new BadRequestException(
          'Una o más instalaciones (unidades) especificadas no existen',
        );
      }
      procedimiento.instalaciones = instalaciones;
    }

    // Si cambian las unidades (instalaciones o proceso), también hace falta
    // alcance sobre las nuevas.
    let unidadesNuevas: number[] | undefined;
    if (
      cambiados.includes('id_instalaciones') ||
      cambiados.includes('id_proceso')
    ) {
      const propias = (procedimiento.instalaciones ?? []).map(
        (u) => u.id_unidad,
      );
      unidadesNuevas = propias.length
        ? propias
        : await this.acceso.unidadesDeProceso(
            procedimientoData.id_proceso ?? procedimiento.id_proceso,
          );
    }

    aplicarCambios(procedimiento, procedimientoData, { id_proceso: 'proceso' });

    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.acceso.assertPuedeEditarContenido(idUsuario, id, {
          m: manager,
          unidadesNuevas,
        });
        await manager.save(procedimiento);
        const postSnapshot = await this.findOneProcedimientoWithManager(
          id,
          manager,
        );
        await this.auditoriaService.registrarCambio(
          'Procedimiento',
          id,
          'UPDATE',
          preSnapshot,
          postSnapshot,
          idUsuario,
          undefined,
          manager,
        );
        return postSnapshot;
      });
    } catch (error) {
      this.rethrowCodigoDuplicado(error, procedimientoData.codigo);
    }
  }

  /**
   * Cambia el estado según la máquina de estados (estado-procedimiento.ts).
   * La fila se bloquea (FOR UPDATE) para que dos validadores o una edición
   * concurrente no se crucen. Aprobar asigna la versión.
   */
  async cambiarEstado(
    id: number,
    dto: CambiarEstadoProcedimientoDto,
    idUsuario?: number,
  ): Promise<Procedimiento> {
    const nuevo: EstadoVersion = dto.estado_version;
    return this.dataSource.transaction(async (manager) => {
      const [acceso] = await this.acceso.cargar([id], manager, 'FOR UPDATE');
      if (acceso.estado_version === nuevo) {
        return this.findOneProcedimientoWithManager(id, manager);
      }
      await this.acceso.assertPuedeTransicionar(idUsuario, acceso, nuevo);

      const pre = await this.findOneProcedimientoWithManager(id, manager);
      const versionAnterior = pre.version ?? null;
      const { versionNueva, debeRegistrar } =
        this.versionesService.aplicarVersionamientoSiCorresponde(pre, nuevo);
      await manager.update(
        Procedimiento,
        { id_procedimiento: id },
        {
          estado: nuevo,
          ...(debeRegistrar && versionNueva ? { version: versionNueva } : {}),
        },
      );

      await this.versionesService.cambiarEstadoProcedimiento(
        id,
        nuevo,
        idUsuario,
        dto.motivo_cambio,
        manager,
      );
      if (debeRegistrar && versionNueva) {
        await this.versionesService.registrarVersionamiento(
          id,
          versionAnterior || '',
          versionNueva,
          idUsuario,
          manager,
        );
      }
      return this.findOneProcedimientoWithManager(id, manager);
    });
  }

  /** Estados a los que el usuario puede llevar el procedimiento ahora. */
  async transicionesDisponibles(
    id: number,
    idUsuario?: number,
  ): Promise<{ estado_actual: EstadoVersion; disponibles: EstadoVersion[] }> {
    const procedimiento = await this.findOneProcedimiento(id, idUsuario);
    return {
      estado_actual: procedimiento.estado_version,
      disponibles: await this.acceso.transicionesDisponibles(idUsuario, id),
    };
  }

  /**
   * Crea una nueva versión en Borrador de un procedimiento Aprobado o
   * Renovado, copiando su cabecera, flujo y recursos (ver nueva-version.ts).
   * El código es "<base>-v<siguiente versión>"; si ya existe, 409.
   */
  async crearNuevaVersion(
    id: number,
    idUsuario?: number,
  ): Promise<Procedimiento> {
    let codigo = '';
    try {
      return await this.dataSource.transaction(async (manager) => {
        const [acceso] = await this.acceso.cargar([id], manager, 'FOR UPDATE');
        await this.acceso.assertPuedeCrearVersion(idUsuario, acceso);

        const origen = await manager.findOne(Procedimiento, {
          where: { id_procedimiento: id },
          relations: ['instalaciones'],
        });
        if (!origen) {
          throw new NotFoundException(
            `Procedimiento con ID ${id} no encontrado`,
          );
        }
        const siguiente = this.versionesService.calcularNuevaVersion(
          origen.version,
        );
        codigo = `${codigoBase(origen.codigo, id)}-v${siguiente}`;
        if (await manager.exists(Procedimiento, { where: { codigo } })) {
          throw new ConflictException(
            `Ya existe la versión en curso ${codigo}; edite esa en lugar de crear otra`,
          );
        }

        // La copia conserva la versión publicada; al aprobarse pasa a `siguiente`.
        const idNuevo = await copiarProcedimiento(
          {
            m: manager,
            auditoria: this.auditoriaService,
            idUsuario,
            motivo: `Nueva versión a partir del procedimiento ${id} (v${origen.version ?? '-'})`,
          },
          origen,
          { codigo, version: origen.version ?? null },
        );
        return this.findOneProcedimientoWithManager(idNuevo, manager);
      });
    } catch (error) {
      this.rethrowCodigoDuplicado(error, codigo);
    }
  }

  async removeProcedimiento(id: number, idUsuario?: number): Promise<void> {
    const procedimiento = await this.findOneProcedimiento(id);
    const preSnapshot = cloneEntity(procedimiento);
    // El procedimiento y todo su flujo se borran juntos (o nada).
    await this.dataSource.transaction(async (manager) => {
      await this.acceso.assertPuedeEditarContenido(idUsuario, id, {
        m: manager,
      });
      await borrarFlujoDeProcedimiento(
        { manager, auditoria: this.auditoriaService, idUsuario },
        id,
      );
      await manager.softDelete(Procedimiento, { id_procedimiento: id });
      await this.auditoriaService.registrarCambio(
        'Procedimiento',
        id,
        'DELETE',
        preSnapshot,
        null,
        idUsuario,
        undefined,
        manager,
      );
    });
  }

  private rethrowCodigoDuplicado(error: unknown, codigo?: string): never {
    if ((error as { code?: string } | null)?.code === '23505') {
      throw new ConflictException(
        `Ya existe un procedimiento con el código ${codigo}`,
      );
    }
    throw error;
  }

  private async assertProcesoExiste(idProceso: number): Promise<void> {
    const existe = await this.procesoRepository.exists({
      where: { id_proceso: idProceso },
    });
    if (!existe) {
      throw new BadRequestException(
        `El proceso con ID ${idProceso} no existe.`,
      );
    }
  }

  // --- CargoProcesos ---

  async createCargoProceso(
    createDto: CreateCargoProcesoDto,
    idUsuario?: number,
  ): Promise<CargoProceso> {
    const { id_cargo, id_proceso, id_unidad } = createDto;

    // Validar que el cargo exista
    const cargo = await this.cargoRepository.findOne({ where: { id_cargo } });
    if (!cargo) {
      throw new BadRequestException(`El cargo con ID ${id_cargo} no existe.`);
    }

    // Validar que el proceso exista
    const proceso = await this.procesoRepository.findOne({
      where: { id_proceso },
    });
    if (!proceso) {
      throw new BadRequestException(
        `El proceso con ID ${id_proceso} no existe.`,
      );
    }

    // Validar que la unidad exista (si se especificó)
    if (id_unidad) {
      const unidad = await this.unidadRepository.findOne({
        where: { id_unidad },
      });
      if (!unidad) {
        throw new BadRequestException(
          `La unidad con ID ${id_unidad} no existe.`,
        );
      }
    }

    await this.assertPuedeGestionarProcesoId(idUsuario, id_proceso);
    const cargoProceso = this.cargoProcesoRepository.create(createDto);
    return guardarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoCargoProceso,
      cargoProceso,
      null,
      idUsuario,
    );
  }

  async findAllCargoProcesos(): Promise<CargoProceso[]> {
    return await this.cargoProcesoRepository.find({
      relations: ['cargo', 'proceso', 'unidad'],
    });
  }

  async findOneCargoProceso(
    id: number,
    m?: EntityManager,
  ): Promise<CargoProceso> {
    const repo = m
      ? m.getRepository(CargoProceso)
      : this.cargoProcesoRepository;
    const cargoProceso = await repo.findOne({
      where: { id },
      relations: ['cargo', 'proceso', 'unidad'],
    });
    if (!cargoProceso)
      throw new NotFoundException(
        `Relación Cargo-Proceso con ID ${id} no encontrada`,
      );
    return cargoProceso;
  }

  async updateCargoProceso(
    id: number,
    updateDto: UpdateCargoProcesoDto,
    idUsuario?: number,
  ): Promise<CargoProceso> {
    const cargoProceso = await this.findOneCargoProceso(id);
    const preSnapshot = cloneEntity(cargoProceso);
    await this.assertPuedeGestionarProcesoId(
      idUsuario,
      cargoProceso.id_proceso,
    );

    const { id_cargo, id_proceso, id_unidad } = updateDto;

    if (id_cargo) {
      const cargo = await this.cargoRepository.findOne({ where: { id_cargo } });
      if (!cargo) {
        throw new BadRequestException(`El cargo con ID ${id_cargo} no existe.`);
      }
    }

    if (id_proceso) {
      const proceso = await this.procesoRepository.findOne({
        where: { id_proceso },
      });
      if (!proceso) {
        throw new BadRequestException(
          `El proceso con ID ${id_proceso} no existe.`,
        );
      }
    }

    if (id_unidad) {
      const unidad = await this.unidadRepository.findOne({
        where: { id_unidad },
      });
      if (!unidad) {
        throw new BadRequestException(
          `La unidad con ID ${id_unidad} no existe.`,
        );
      }
    }

    if (id_proceso && id_proceso !== cargoProceso.id_proceso) {
      await this.assertPuedeGestionarProcesoId(idUsuario, id_proceso);
    }

    aplicarCambios(cargoProceso, updateDto, {
      id_cargo: 'cargo',
      id_proceso: 'proceso',
      id_unidad: 'unidad',
    });
    return guardarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoCargoProceso,
      cargoProceso,
      preSnapshot,
      idUsuario,
    );
  }

  async removeCargoProceso(id: number, idUsuario?: number): Promise<void> {
    const cargoProceso = await this.findOneCargoProceso(id);
    await this.assertPuedeGestionarProcesoId(
      idUsuario,
      cargoProceso.id_proceso,
    );
    await eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoCargoProceso,
      cargoProceso,
      idUsuario,
    );
  }
}
