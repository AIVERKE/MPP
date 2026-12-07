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
  ROLES_MPP,
  esEstadoPublicado,
} from '../seguridad/roles.constants';
import {
  DestinoAuditado,
  eliminarAuditado,
  guardarAuditado,
} from '../versiones/persistencia-auditada';
import { aplicarCambios } from '../../common/aplicar-cambios.util';
import { borrarFlujoDeProcedimiento } from '../flujo/flujo-cascada';

export type ProcedimientosListFilters = {
  q?: string;
  id_unidad?: number;
  tipo_proceso?: string;
};
function cloneEntity<T>(entity: T): T {
  return JSON.parse(JSON.stringify(entity));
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

  private async resolveUnidadIdsProcedimiento(
    procedimiento: Procedimiento,
    idInstalacionesOverride?: number[],
  ): Promise<number[]> {
    if (idInstalacionesOverride !== undefined) {
      return [...new Set(idInstalacionesOverride)];
    }
    const fromInst = (procedimiento.instalaciones || []).map(
      (u) => u.id_unidad,
    );
    if (fromInst.length > 0) return [...new Set(fromInst)];

    const proceso = await this.procesoRepository.findOne({
      where: { id_proceso: procedimiento.id_proceso },
      relations: ['unidades'],
    });
    return [...new Set((proceso?.unidades || []).map((u) => u.id_unidad))];
  }

  private intersecta(autorizadas: number[], delRecurso: number[]): boolean {
    if (autorizadas.length === 0 || delRecurso.length === 0) return false;
    const set = new Set(autorizadas);
    return delRecurso.some((id) => set.has(id));
  }

  private async assertPuedeMutarProcedimiento(
    idUsuario: number | undefined,
  ): Promise<string[]> {
    if (!idUsuario) {
      throw new ForbiddenException(
        'Se requiere autenticación para esta operación',
      );
    }
    const roleNames = await this.seguridadService.getNombresRoles(idUsuario);
    if (this.seguridadService.esSoloConsultor(roleNames)) {
      throw new ForbiddenException(
        'El rol Consultor solo puede consultar procedimientos publicados',
      );
    }
    return roleNames;
  }

  private async assertAlcanceElaborador(
    idUsuario: number,
    roleNames: string[],
    unidadIds: number[],
  ): Promise<void> {
    if (this.seguridadService.esSuperAdmin(roleNames)) return;
    if (!roleNames.includes(ROLES_MPP.ELABORADOR)) {
      if (
        roleNames.includes(ROLES_MPP.VALIDADOR_PLANIFICACION) ||
        roleNames.includes(ROLES_MPP.VALIDADOR_TECNICO)
      ) {
        return;
      }
      throw new ForbiddenException(
        'No tiene un rol autorizado para elaborar o modificar procedimientos',
      );
    }
    const autorizadas = await this.seguridadService.getUnidadesAlcance(
      idUsuario,
      ROLES_MPP.ELABORADOR,
    );
    if (!this.intersecta(autorizadas, unidadIds)) {
      throw new ForbiddenException(
        'No tiene alcance de Elaborador sobre las unidades del procedimiento',
      );
    }
  }

  private async assertAlcanceValidadorTecnico(
    idUsuario: number,
    roleNames: string[],
    unidadIds: number[],
  ): Promise<void> {
    if (this.seguridadService.esSuperAdmin(roleNames)) return;
    if (!roleNames.includes(ROLES_MPP.VALIDADOR_TECNICO)) {
      throw new ForbiddenException(
        'Se requiere el rol Validador Técnico para aprobar el procedimiento',
      );
    }
    const autorizadas = await this.seguridadService.getUnidadesAlcance(
      idUsuario,
      ROLES_MPP.VALIDADOR_TECNICO,
    );
    if (!this.intersecta(autorizadas, unidadIds)) {
      throw new ForbiddenException(
        'No tiene alcance de Validador Técnico sobre las unidades del procedimiento',
      );
    }
  }

  // --- Procesos ---

  async createProceso(
    createDto: CreateProcesoDto,
    idUsuario?: number,
  ): Promise<Proceso> {
    await this.seguridadService.assertNoSoloConsultor(idUsuario);
    const { id_unidades, ...procesoData } = createDto;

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
      relations: ['unidades', 'cargoProcesos', 'cargoProcesos.cargo', 'cargoProcesos.unidad'],
    });
  }

  async findOneProceso(id: number, m?: EntityManager): Promise<Proceso> {
    const repo = m ? m.getRepository(Proceso) : this.procesoRepository;
    const proceso = await repo.findOne({
      where: { id_proceso: id },
      relations: ['unidades', 'cargoProcesos', 'cargoProcesos.cargo', 'cargoProcesos.unidad'],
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
    await this.seguridadService.assertNoSoloConsultor(idUsuario);
    const proceso = await this.findOneProceso(id);
    const preSnapshot = cloneEntity(proceso);
    const { id_unidades, ...procesoData } = updateDto;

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
    await this.seguridadService.assertNoSoloConsultor(idUsuario);
    const proceso = await this.findOneProceso(id);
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
    const roleNames = await this.assertPuedeMutarProcedimiento(idUsuario);
    const { id_instalaciones, ...procedimientoData } = createDto;
    await this.assertProcesoExiste(procedimientoData.id_proceso);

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

    const unidadIds =
      id_instalaciones && id_instalaciones.length > 0
        ? id_instalaciones
        : (
            await this.procesoRepository.findOne({
              where: { id_proceso: procedimientoData.id_proceso },
              relations: ['unidades'],
            })
          )?.unidades?.map((u) => u.id_unidad) || [];

    await this.assertAlcanceElaborador(
      idUsuario as number,
      roleNames,
      unidadIds,
    );

    const { versionNueva, debeRegistrar } =
      this.versionesService.resolverVersionamientoEnCreacion(
        procedimientoData.estado_version,
      );

    const procedimiento = this.procedimientoRepository.create({
      ...procedimientoData,
      version: versionNueva ?? undefined,
      id_elaborador: idUsuario ?? null,
    });

    if (id_instalaciones && id_instalaciones.length > 0) {
      const instalaciones = await this.unidadRepository.findBy({
        id_unidad: In(id_instalaciones),
      });
      if (instalaciones.length !== id_instalaciones.length) {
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

        if (debeRegistrar && versionNueva) {
          await this.versionesService.registrarVersionamiento(
            saved.id_procedimiento,
            '',
            versionNueva,
            idUsuario,
            manager,
          );
        }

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
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (error.code === '23505') {
        throw new ConflictException(
          `Ya existe un procedimiento con el código ${procedimientoData.codigo}`,
        );
      }
      throw error;
    }
  }

  async findAllProcedimientos(
    idUsuario?: number,
    filters?: ProcedimientosListFilters,
  ): Promise<Procedimiento[]> {
    const all = await this.procedimientoRepository.find({
      relations: [
        'proceso',
        'proceso.unidades',
        'proceso.cargoProcesos',
        'proceso.cargoProcesos.cargo',
        'instalaciones',
      ],
    });

    let result = all;
    if (idUsuario) {
      const roleNames = await this.seguridadService.getNombresRoles(idUsuario);
      if (this.seguridadService.esSoloConsultor(roleNames)) {
        result = result.filter((p) => esEstadoPublicado(p.estado_version));
      }
    }

    const q = filters?.q?.trim().toLowerCase();
    if (q) {
      result = result.filter((p) => {
        const haystack = [
          p.nombre,
          p.codigo,
          p.proceso?.nombre,
          p.proceso?.codigo,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    if (filters?.id_unidad != null) {
      const idUnidad = Number(filters.id_unidad);
      result = result.filter((p) => {
        const procUnidades = p.proceso?.unidades || [];
        const instalaciones = p.instalaciones || [];
        return (
          procUnidades.some((u) => u.id_unidad === idUnidad) ||
          instalaciones.some((u) => u.id_unidad === idUnidad)
        );
      });
    }

    if (filters?.tipo_proceso) {
      result = result.filter(
        (p) => p.proceso?.tipo_proceso === filters.tipo_proceso,
      );
    }

    return result;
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

  async updateProcedimiento(
    id: number,
    updateDto: UpdateProcedimientoDto,
    idUsuario?: number,
  ): Promise<Procedimiento> {
    const roleNames = await this.assertPuedeMutarProcedimiento(idUsuario);
    const procedimiento = await this.findOneProcedimiento(id);
    const preSnapshot = cloneEntity(procedimiento);
    const {
      id_instalaciones,
      estado_version: nuevoEstado,
      motivo_cambio: motivoCambio,
      ...procedimientoData
    } = updateDto;

    const unidadIds = await this.resolveUnidadIdsProcedimiento(
      procedimiento,
      id_instalaciones,
    );

    const aprueba =
      nuevoEstado !== undefined &&
      nuevoEstado === 'Aprobado' &&
      preSnapshot.estado_version !== 'Aprobado';

    if (aprueba) {
      if (
        procedimiento.id_elaborador != null &&
        idUsuario === procedimiento.id_elaborador
      ) {
        throw new ForbiddenException(
          'Segregación de funciones: quien elaboró el procedimiento no puede otorgar el visto bueno técnico del mismo',
        );
      }
      await this.assertAlcanceValidadorTecnico(
        idUsuario as number,
        roleNames,
        unidadIds,
      );
    } else {
      await this.assertAlcanceElaborador(
        idUsuario as number,
        roleNames,
        unidadIds,
      );
    }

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

    aplicarCambios(procedimiento, procedimientoData, { id_proceso: 'proceso' });

    const estadoCambio =
      nuevoEstado !== undefined &&
      nuevoEstado !== preSnapshot.estado_version;

    const versionAnterior = preSnapshot.version ?? null;
    const { versionNueva, debeRegistrar } =
      this.versionesService.aplicarVersionamientoSiCorresponde(
        preSnapshot,
        nuevoEstado,
      );

    if (debeRegistrar && versionNueva) {
      procedimiento.version = versionNueva;
    }

    if (id_instalaciones) {
      const instalaciones =
        id_instalaciones.length > 0
          ? await this.unidadRepository.findBy({
              id_unidad: In(id_instalaciones),
            })
          : [];
      if (
        id_instalaciones.length > 0 &&
        instalaciones.length !== id_instalaciones.length
      ) {
        throw new BadRequestException(
          'Una o más instalaciones (unidades) especificadas no existen',
        );
      }
      procedimiento.instalaciones = instalaciones;
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        await manager.save(procedimiento);

        if (estadoCambio && nuevoEstado) {
          await this.versionesService.cambiarEstadoProcedimiento(
            id,
            nuevoEstado,
            idUsuario,
            motivoCambio,
            manager,
          );
        }

        const postSnapshot = await this.findOneProcedimientoWithManager(
          id,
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
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      if (error.code === '23505') {
        throw new ConflictException(
          `Ya existe un procedimiento con el código ${procedimientoData.codigo}`,
        );
      }
      throw error;
    }
  }

  async removeProcedimiento(id: number, idUsuario?: number): Promise<void> {
    await this.assertPuedeMutarProcedimiento(idUsuario);
    const procedimiento = await this.findOneProcedimiento(id);
    const preSnapshot = cloneEntity(procedimiento);
    // El procedimiento y todo su flujo se borran juntos (o nada).
    await this.dataSource.transaction(async (manager) => {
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
    await this.seguridadService.assertNoSoloConsultor(idUsuario);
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
    await this.seguridadService.assertNoSoloConsultor(idUsuario);
    const cargoProceso = await this.findOneCargoProceso(id);
    const preSnapshot = cloneEntity(cargoProceso);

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
    await this.seguridadService.assertNoSoloConsultor(idUsuario);
    const cargoProceso = await this.findOneCargoProceso(id);
    await eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoCargoProceso,
      cargoProceso,
      idUsuario,
    );
  }
}
