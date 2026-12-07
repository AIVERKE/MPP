import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  ObjectLiteral,
  Repository,
} from 'typeorm';
import { Requisitos } from './entities/requisitos.entity';
import { Riesgo } from './entities/riesgo.entity';
import { Control } from './entities/control.entity';
import { SistemaInformacion } from './entities/sistema-informacion.entity';
import { Equipo } from './entities/equipo.entity';
import { DocumentoReferencia } from './entities/documento-referencia.entity';
import { CreateRequisitosDto, UpdateRequisitosDto } from './dto/requisitos.dto';
import { CreateRiesgoDto, UpdateRiesgoDto } from './dto/riesgo.dto';
import { CreateControlDto, UpdateControlDto } from './dto/control.dto';
import {
  CreateSistemaInformacionDto,
  UpdateSistemaInformacionDto,
} from './dto/sistema-informacion.dto';
import { CreateEquipoDto, UpdateEquipoDto } from './dto/equipo.dto';
import {
  CreateDocumentoReferenciaDto,
  UpdateDocumentoReferenciaDto,
} from './dto/documento-referencia.dto';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { Operacion } from '../flujo/entities/operacion.entity';
import { AuditoriaService } from '../versiones/auditoria.service';
import {
  DestinoAuditado,
  VerificarEnTransaccion,
  eliminarAuditado,
  guardarAuditado,
} from '../versiones/persistencia-auditada';
import { ProcedimientoAccesoService } from '../procesos/acceso/procedimiento-acceso.service';
import { aplicarCambios } from '../../common/aplicar-cambios.util';

function cloneEntity<T>(entity: T): T {
  return JSON.parse(JSON.stringify(entity)) as T;
}

/** Ids que están en uno solo de los dos conjuntos (vínculos que cambian). */
function diferenciaSimetrica(a: number[], b: number[]): number[] {
  const sa = new Set(a.map(Number));
  const sb = new Set(b.map(Number));
  return [
    ...[...sa].filter((x) => !sb.has(x)),
    ...[...sb].filter((x) => !sa.has(x)),
  ];
}

@Injectable()
export class RecursosService {
  private readonly destinos: {
    requisitos: DestinoAuditado<Requisitos>;
    riesgo: DestinoAuditado<Riesgo>;
    control: DestinoAuditado<Control>;
    sistema: DestinoAuditado<SistemaInformacion>;
    equipo: DestinoAuditado<Equipo>;
    documento: DestinoAuditado<DocumentoReferencia>;
  };

  constructor(
    @InjectRepository(Requisitos)
    private readonly requisitosRepository: Repository<Requisitos>,
    @InjectRepository(Riesgo)
    private readonly riesgoRepository: Repository<Riesgo>,
    @InjectRepository(Control)
    private readonly controlRepository: Repository<Control>,
    @InjectRepository(SistemaInformacion)
    private readonly sistemaInformacionRepository: Repository<SistemaInformacion>,
    @InjectRepository(Equipo)
    private readonly equipoRepository: Repository<Equipo>,
    @InjectRepository(DocumentoReferencia)
    private readonly documentoReferenciaRepository: Repository<DocumentoReferencia>,
    @InjectRepository(Procedimiento)
    private readonly procedimientoRepository: Repository<Procedimiento>,
    @InjectRepository(Operacion)
    private readonly operacionRepository: Repository<Operacion>,
    private readonly auditoriaService: AuditoriaService,
    private readonly acceso: ProcedimientoAccesoService,
    private readonly dataSource: DataSource,
  ) {
    this.destinos = {
      requisitos: {
        tabla: 'Requisitos',
        repo: this.requisitosRepository,
        pk: 'id_requisitos',
        leer: (id, m) => this.findOneRequisitos(id, m),
      },
      riesgo: {
        tabla: 'Riesgo',
        repo: this.riesgoRepository,
        pk: 'id_riesgo',
        leer: (id, m) => this.findOneRiesgo(id, m),
      },
      control: {
        tabla: 'Control',
        repo: this.controlRepository,
        pk: 'id_control',
        leer: (id, m) => this.findOneControl(id, m),
      },
      sistema: {
        tabla: 'SistemaInformacion',
        repo: this.sistemaInformacionRepository,
        pk: 'id_sistema_informacion',
        leer: (id, m) => this.findOneSistemaInformacion(id, m),
      },
      equipo: {
        tabla: 'Equipo',
        repo: this.equipoRepository,
        pk: 'id_equipos',
        leer: (id, m) => this.findOneEquipo(id, m),
      },
      documento: {
        tabla: 'DocumentoReferencia',
        repo: this.documentoReferenciaRepository,
        pk: 'id_documento_referencia',
        leer: (id, m) => this.findOneDocumentoReferencia(id, m),
      },
    };
  }

  private repo<T extends ObjectLiteral>(
    fallback: Repository<T>,
    m?: EntityManager,
  ): Repository<T> {
    return m ? m.getRepository<T>(fallback.target) : fallback;
  }

  /**
   * Comprobación de permisos (dentro de la transacción) sobre los
   * procedimientos de las operaciones indicadas.
   */
  private sobreOperaciones(
    idUsuario: number | undefined,
    ...ids: Array<number | null | undefined>
  ): VerificarEnTransaccion {
    return (m) =>
      this.acceso.assertPuedeEditarFlujo(idUsuario, 'operacion', ids, m);
  }

  private sobreProcedimientos(
    idUsuario: number | undefined,
    ids: number[],
  ): VerificarEnTransaccion {
    return (m) => this.acceso.assertPuedeEditarContenido(idUsuario, ids, { m });
  }

  private async guardar<T extends ObjectLiteral>(
    destino: DestinoAuditado<T>,
    entidad: T,
    antes: object | null,
    idUsuario?: number,
    verificar?: VerificarEnTransaccion,
  ): Promise<T> {
    try {
      return await guardarAuditado(
        this.dataSource,
        this.auditoriaService,
        destino,
        entidad,
        antes,
        idUsuario,
        verificar,
      );
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  private eliminar<T extends ObjectLiteral>(
    destino: DestinoAuditado<T>,
    entidad: T,
    idUsuario?: number,
    verificar?: VerificarEnTransaccion,
  ): Promise<void> {
    return eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      destino,
      entidad,
      idUsuario,
      verificar,
    );
  }

  private async assertOperacionExiste(idOperacion?: number): Promise<void> {
    if (idOperacion == null) return;
    const operacion = await this.operacionRepository.findOne({
      where: { id_operaciones: idOperacion },
    });
    if (!operacion) {
      throw new BadRequestException(
        `La operación con ID ${idOperacion} no existe.`,
      );
    }
  }

  /** Carga los procedimientos indicados; 400 si alguno no existe. */
  private async cargarProcedimientos(ids: number[]): Promise<Procedimiento[]> {
    if (ids.length === 0) return [];
    const procedimientos = await this.procedimientoRepository.findBy({
      id_procedimiento: In(ids),
    });
    if (procedimientos.length !== new Set(ids).size) {
      throw new BadRequestException(`Uno o más procedimientos no existen.`);
    }
    return procedimientos;
  }

  private async cargarOperaciones(ids: number[]): Promise<Operacion[]> {
    if (ids.length === 0) return [];
    const operaciones = await this.operacionRepository.findBy({
      id_operaciones: In(ids),
    });
    if (operaciones.length !== new Set(ids).size) {
      throw new BadRequestException(`Uno o más operaciones no existen.`);
    }
    return operaciones;
  }

  // --- Requisitos ---

  async createRequisitos(
    createDto: CreateRequisitosDto,
    idUsuario?: number,
  ): Promise<Requisitos> {
    await this.assertOperacionExiste(createDto.id_operacion);
    const requisito = this.requisitosRepository.create(createDto);
    return this.guardar(
      this.destinos.requisitos,
      requisito,
      null,
      idUsuario,
      this.sobreOperaciones(idUsuario, createDto.id_operacion),
    );
  }

  async findAllRequisitos(): Promise<Requisitos[]> {
    return await this.requisitosRepository.find({ relations: ['operacion'] });
  }

  async findOneRequisitos(id: number, m?: EntityManager): Promise<Requisitos> {
    const requisito = await this.repo(this.requisitosRepository, m).findOne({
      where: { id_requisitos: id },
      relations: ['operacion'],
    });
    if (!requisito)
      throw new NotFoundException(`Requisito con ID ${id} no encontrado`);
    return requisito;
  }

  async updateRequisitos(
    id: number,
    updateDto: UpdateRequisitosDto,
    idUsuario?: number,
  ): Promise<Requisitos> {
    const requisito = await this.findOneRequisitos(id);
    const preSnapshot = cloneEntity(requisito);
    await this.assertOperacionExiste(updateDto.id_operacion);
    aplicarCambios(requisito, updateDto, { id_operacion: 'operacion' });
    return this.guardar(
      this.destinos.requisitos,
      requisito,
      preSnapshot,
      idUsuario,
      this.sobreOperaciones(
        idUsuario,
        preSnapshot.id_operacion,
        updateDto.id_operacion,
      ),
    );
  }

  async removeRequisitos(id: number, idUsuario?: number): Promise<void> {
    const requisito = await this.findOneRequisitos(id);
    await this.eliminar(
      this.destinos.requisitos,
      requisito,
      idUsuario,
      this.sobreOperaciones(idUsuario, requisito.id_operacion),
    );
  }

  // --- Riesgo ---

  async createRiesgo(
    createDto: CreateRiesgoDto,
    idUsuario?: number,
  ): Promise<Riesgo> {
    await this.assertOperacionExiste(createDto.id_operacion);
    const riesgo = this.riesgoRepository.create(createDto);
    return this.guardar(
      this.destinos.riesgo,
      riesgo,
      null,
      idUsuario,
      this.sobreOperaciones(idUsuario, createDto.id_operacion),
    );
  }

  async findAllRiesgos(): Promise<Riesgo[]> {
    return await this.riesgoRepository.find({ relations: ['operacion'] });
  }

  async findOneRiesgo(id: number, m?: EntityManager): Promise<Riesgo> {
    const riesgo = await this.repo(this.riesgoRepository, m).findOne({
      where: { id_riesgo: id },
      relations: ['operacion'],
    });
    if (!riesgo)
      throw new NotFoundException(`Riesgo con ID ${id} no encontrado`);
    return riesgo;
  }

  async updateRiesgo(
    id: number,
    updateDto: UpdateRiesgoDto,
    idUsuario?: number,
  ): Promise<Riesgo> {
    const riesgo = await this.findOneRiesgo(id);
    const preSnapshot = cloneEntity(riesgo);
    await this.assertOperacionExiste(updateDto.id_operacion);
    aplicarCambios(riesgo, updateDto, { id_operacion: 'operacion' });
    return this.guardar(
      this.destinos.riesgo,
      riesgo,
      preSnapshot,
      idUsuario,
      this.sobreOperaciones(
        idUsuario,
        preSnapshot.id_operacion,
        updateDto.id_operacion,
      ),
    );
  }

  async removeRiesgo(id: number, idUsuario?: number): Promise<void> {
    const riesgo = await this.findOneRiesgo(id);
    await this.eliminar(
      this.destinos.riesgo,
      riesgo,
      idUsuario,
      this.sobreOperaciones(idUsuario, riesgo.id_operacion),
    );
  }

  // --- Control ---

  async createControl(
    createDto: CreateControlDto,
    idUsuario?: number,
  ): Promise<Control> {
    await this.assertOperacionExiste(createDto.id_operacion);
    const control = this.controlRepository.create(createDto);
    return this.guardar(
      this.destinos.control,
      control,
      null,
      idUsuario,
      this.sobreOperaciones(idUsuario, createDto.id_operacion),
    );
  }

  async findAllControles(): Promise<Control[]> {
    return await this.controlRepository.find({ relations: ['operacion'] });
  }

  async findOneControl(id: number, m?: EntityManager): Promise<Control> {
    const control = await this.repo(this.controlRepository, m).findOne({
      where: { id_control: id },
      relations: ['operacion'],
    });
    if (!control)
      throw new NotFoundException(`Control con ID ${id} no encontrado`);
    return control;
  }

  async updateControl(
    id: number,
    updateDto: UpdateControlDto,
    idUsuario?: number,
  ): Promise<Control> {
    const control = await this.findOneControl(id);
    const preSnapshot = cloneEntity(control);
    await this.assertOperacionExiste(updateDto.id_operacion);
    aplicarCambios(control, updateDto, { id_operacion: 'operacion' });
    return this.guardar(
      this.destinos.control,
      control,
      preSnapshot,
      idUsuario,
      this.sobreOperaciones(
        idUsuario,
        preSnapshot.id_operacion,
        updateDto.id_operacion,
      ),
    );
  }

  async removeControl(id: number, idUsuario?: number): Promise<void> {
    const control = await this.findOneControl(id);
    await this.eliminar(
      this.destinos.control,
      control,
      idUsuario,
      this.sobreOperaciones(idUsuario, control.id_operacion),
    );
  }

  // --- SistemaInformacion ---

  async createSistemaInformacion(
    createDto: CreateSistemaInformacionDto,
    idUsuario?: number,
  ): Promise<SistemaInformacion> {
    const { id_procedimientos, ...data } = createDto;
    const sistema = this.sistemaInformacionRepository.create(data);
    sistema.procedimientos = await this.cargarProcedimientos(
      id_procedimientos ?? [],
    );
    return this.guardar(
      this.destinos.sistema,
      sistema,
      null,
      idUsuario,
      this.sobreProcedimientos(idUsuario, id_procedimientos ?? []),
    );
  }

  async findAllSistemasInformacion(): Promise<SistemaInformacion[]> {
    return await this.sistemaInformacionRepository.find({
      relations: ['procedimientos'],
    });
  }

  async findOneSistemaInformacion(
    id: number,
    m?: EntityManager,
  ): Promise<SistemaInformacion> {
    const sistema = await this.repo(
      this.sistemaInformacionRepository,
      m,
    ).findOne({
      where: { id_sistema_informacion: id },
      relations: ['procedimientos'],
    });
    if (!sistema)
      throw new NotFoundException(
        `Sistema de Información con ID ${id} no encontrado`,
      );
    return sistema;
  }

  async updateSistemaInformacion(
    id: number,
    updateDto: UpdateSistemaInformacionDto,
    idUsuario?: number,
  ): Promise<SistemaInformacion> {
    const sistema = await this.findOneSistemaInformacion(id);
    const preSnapshot = cloneEntity(sistema);
    const { id_procedimientos, ...data } = updateDto;
    const previos = (sistema.procedimientos ?? []).map(
      (p) => p.id_procedimiento,
    );

    Object.assign(sistema, data);
    if (id_procedimientos) {
      sistema.procedimientos =
        await this.cargarProcedimientos(id_procedimientos);
    }
    return this.guardar(
      this.destinos.sistema,
      sistema,
      preSnapshot,
      idUsuario,
      // Vincular o desvincular cambia el contenido de esos procedimientos.
      this.sobreProcedimientos(
        idUsuario,
        id_procedimientos
          ? diferenciaSimetrica(previos, id_procedimientos)
          : [],
      ),
    );
  }

  async removeSistemaInformacion(
    id: number,
    idUsuario?: number,
  ): Promise<void> {
    const sistema = await this.findOneSistemaInformacion(id);
    await this.eliminar(
      this.destinos.sistema,
      sistema,
      idUsuario,
      this.sobreProcedimientos(
        idUsuario,
        (sistema.procedimientos ?? []).map((p) => p.id_procedimiento),
      ),
    );
  }

  // --- Equipo ---

  async createEquipo(
    createDto: CreateEquipoDto,
    idUsuario?: number,
  ): Promise<Equipo> {
    const { id_procedimientos, ...data } = createDto;
    const equipo = this.equipoRepository.create(data);
    equipo.procedimientos = await this.cargarProcedimientos(
      id_procedimientos ?? [],
    );
    return this.guardar(
      this.destinos.equipo,
      equipo,
      null,
      idUsuario,
      this.sobreProcedimientos(idUsuario, id_procedimientos ?? []),
    );
  }

  async findAllEquipos(): Promise<Equipo[]> {
    return await this.equipoRepository.find({ relations: ['procedimientos'] });
  }

  async findOneEquipo(id: number, m?: EntityManager): Promise<Equipo> {
    const equipo = await this.repo(this.equipoRepository, m).findOne({
      where: { id_equipos: id },
      relations: ['procedimientos'],
    });
    if (!equipo)
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    return equipo;
  }

  async updateEquipo(
    id: number,
    updateDto: UpdateEquipoDto,
    idUsuario?: number,
  ): Promise<Equipo> {
    const equipo = await this.findOneEquipo(id);
    const preSnapshot = cloneEntity(equipo);
    const { id_procedimientos, ...data } = updateDto;
    const previos = (equipo.procedimientos ?? []).map(
      (p) => p.id_procedimiento,
    );

    Object.assign(equipo, data);
    if (id_procedimientos) {
      equipo.procedimientos =
        await this.cargarProcedimientos(id_procedimientos);
    }
    return this.guardar(
      this.destinos.equipo,
      equipo,
      preSnapshot,
      idUsuario,
      this.sobreProcedimientos(
        idUsuario,
        id_procedimientos
          ? diferenciaSimetrica(previos, id_procedimientos)
          : [],
      ),
    );
  }

  async removeEquipo(id: number, idUsuario?: number): Promise<void> {
    const equipo = await this.findOneEquipo(id);
    await this.eliminar(
      this.destinos.equipo,
      equipo,
      idUsuario,
      this.sobreProcedimientos(
        idUsuario,
        (equipo.procedimientos ?? []).map((p) => p.id_procedimiento),
      ),
    );
  }

  // --- DocumentoReferencia ---

  async createDocumentoReferencia(
    createDto: CreateDocumentoReferenciaDto,
    idUsuario?: number,
  ): Promise<DocumentoReferencia> {
    const { id_operaciones, ...data } = createDto;
    const documento = this.documentoReferenciaRepository.create(data);
    documento.operaciones = await this.cargarOperaciones(id_operaciones ?? []);
    return this.guardar(
      this.destinos.documento,
      documento,
      null,
      idUsuario,
      this.sobreOperaciones(idUsuario, ...(id_operaciones ?? [])),
    );
  }

  async findAllDocumentosReferencia(): Promise<DocumentoReferencia[]> {
    return await this.documentoReferenciaRepository.find({
      relations: ['operaciones'],
    });
  }

  async findOneDocumentoReferencia(
    id: number,
    m?: EntityManager,
  ): Promise<DocumentoReferencia> {
    const documento = await this.repo(
      this.documentoReferenciaRepository,
      m,
    ).findOne({
      where: { id_documento_referencia: id },
      relations: ['operaciones'],
    });
    if (!documento)
      throw new NotFoundException(
        `Documento de Referencia con ID ${id} no encontrado`,
      );
    return documento;
  }

  async updateDocumentoReferencia(
    id: number,
    updateDto: UpdateDocumentoReferenciaDto,
    idUsuario?: number,
  ): Promise<DocumentoReferencia> {
    const documento = await this.findOneDocumentoReferencia(id);
    const preSnapshot = cloneEntity(documento);
    const { id_operaciones, ...data } = updateDto;
    const previas = (documento.operaciones ?? []).map((o) => o.id_operaciones);

    Object.assign(documento, data);
    if (id_operaciones) {
      documento.operaciones = await this.cargarOperaciones(id_operaciones);
    }
    // El documento es contenido de sus operaciones: hace falta poder editar
    // los procedimientos de las que tenía y de las que tendrá.
    return this.guardar(
      this.destinos.documento,
      documento,
      preSnapshot,
      idUsuario,
      this.sobreOperaciones(idUsuario, ...previas, ...(id_operaciones ?? [])),
    );
  }

  async removeDocumentoReferencia(
    id: number,
    idUsuario?: number,
  ): Promise<void> {
    const documento = await this.findOneDocumentoReferencia(id);
    await this.eliminar(
      this.destinos.documento,
      documento,
      idUsuario,
      this.sobreOperaciones(
        idUsuario,
        ...(documento.operaciones ?? []).map((o) => o.id_operaciones),
      ),
    );
  }

  private handleDatabaseError(error: unknown): never {
    const code = (error as { code?: string } | null)?.code;
    if (code === '23505') {
      throw new ConflictException('Ya existe un registro con estos datos.');
    }
    if (code === '23503') {
      throw new BadRequestException(
        'Una o más relaciones especificadas no existen.',
      );
    }
    throw error;
  }
}
