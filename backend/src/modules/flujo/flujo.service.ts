import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Operacion } from './entities/operacion.entity';
import { Actividad } from './entities/actividad.entity';
import { Accion } from './entities/accion.entity';
import { Figura } from './entities/figura.entity';
import { OperacionCargo } from './entities/operacion-cargo.entity';
import { Tarea } from './entities/tarea.entity';
import { CondicionTarea } from './entities/condicion-tarea.entity';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { Cargo } from '../estructura-organizacional/entities/cargo.entity';
import { CreateAccionDto, UpdateAccionDto } from './dto/accion.dto';
import { CreateFiguraDto, UpdateFiguraDto } from './dto/figura.dto';
import { CreateActividadDto, UpdateActividadDto } from './dto/actividad.dto';
import { CreateOperacionDto, UpdateOperacionDto } from './dto/operacion.dto';
import {
  CreateOperacionCargoDto,
  UpdateOperacionCargoDto,
} from './dto/operacion-cargo.dto';
import { CreateTareaDto, UpdateTareaDto } from './dto/tarea.dto';
import {
  CreateCondicionTareaDto,
  UpdateCondicionTareaDto,
} from './dto/condicion-tarea.dto';
import { AuditoriaService } from '../versiones/auditoria.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { esEstadoPublicado } from '../seguridad/roles.constants';
import { esFormaSoportada } from './figuras.constants';
import {
  ElementoFlujo,
  ProcedimientoAccesoService,
} from '../procesos/acceso/procedimiento-acceso.service';
import { aplicarCambios } from '../../common/aplicar-cambios.util';
import {
  ContextoCascada,
  borrarActividades,
  borrarOperaciones,
  borrarTareas,
} from './flujo-cascada';

function cloneEntity<T>(entity: T): T {
  return JSON.parse(JSON.stringify(entity)) as T;
}

@Injectable()
export class FlujoService {
  constructor(
    @InjectRepository(Operacion)
    private readonly operacionRepository: Repository<Operacion>,
    @InjectRepository(Actividad)
    private readonly actividadRepository: Repository<Actividad>,
    @InjectRepository(Accion)
    private readonly accionRepository: Repository<Accion>,
    @InjectRepository(Figura)
    private readonly figuraRepository: Repository<Figura>,
    @InjectRepository(OperacionCargo)
    private readonly operacionCargoRepository: Repository<OperacionCargo>,
    @InjectRepository(Tarea)
    private readonly tareaRepository: Repository<Tarea>,
    @InjectRepository(CondicionTarea)
    private readonly condicionTareaRepository: Repository<CondicionTarea>,
    @InjectRepository(Procedimiento)
    private readonly procedimientoRepository: Repository<Procedimiento>,
    @InjectRepository(Cargo)
    private readonly cargoRepository: Repository<Cargo>,
    private readonly auditoriaService: AuditoriaService,
    private readonly seguridadService: SeguridadService,
    private readonly acceso: ProcedimientoAccesoService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * El procedimiento dueño del elemento debe estar en Borrador y el usuario
   * poder editarlo. Se llama dentro de la transacción (bloquea la fila).
   */
  private assertEditable(
    m: EntityManager,
    idUsuario: number | undefined,
    tipo: ElementoFlujo,
    ...ids: Array<number | null | undefined>
  ): Promise<void> {
    return this.acceso.assertPuedeEditarFlujo(idUsuario, tipo, ids, m);
  }

  /** Repositorio de la transacción si la hay; si no, el inyectado. */
  private repo<T extends object>(
    fallback: Repository<T>,
    m?: EntityManager,
  ): Repository<T> {
    return m ? m.getRepository<T>(fallback.target) : fallback;
  }

  private ctx(m: EntityManager, idUsuario?: number): ContextoCascada {
    return { manager: m, auditoria: this.auditoriaService, idUsuario };
  }

  // --- Figuras ---

  async createFigura(
    createDto: CreateFiguraDto,
    idUsuario?: number,
  ): Promise<Figura> {
    if (!esFormaSoportada(createDto.codigo)) {
      throw new BadRequestException(
        `Forma no soportada: ${String(createDto.codigo)}. Use una de las formas oficiales.`,
      );
    }
    return this.dataSource.transaction(async (m) => {
      const repo = this.repo(this.figuraRepository, m);
      const registro = repo.create({ ...createDto, es_oficial: false });
      const saved = await repo.save(registro);
      const postSnapshot = await this.findOneFigura(saved.id_figura, m);
      await this.auditoriaService.registrarCambio(
        'Figura',
        saved.id_figura,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findAllFiguras(): Promise<Figura[]> {
    return await this.figuraRepository.find({
      order: { es_oficial: 'DESC', nombre: 'ASC' },
    });
  }

  async findOneFigura(id: number, m?: EntityManager): Promise<Figura> {
    const registro = await this.repo(this.figuraRepository, m).findOne({
      where: { id_figura: id },
    });
    if (!registro) {
      throw new NotFoundException(`Figura con ID ${id} no encontrada`);
    }
    return registro;
  }

  async updateFigura(
    id: number,
    updateDto: UpdateFiguraDto,
    idUsuario?: number,
  ): Promise<Figura> {
    const registro = await this.findOneFigura(id);
    const preSnapshot = cloneEntity(registro);

    if (registro.es_oficial) {
      if (
        updateDto.codigo !== undefined &&
        updateDto.codigo !== registro.codigo
      ) {
        throw new ForbiddenException(
          'No se puede cambiar el tipo de forma de una figura oficial',
        );
      }
      if (updateDto.nombre !== undefined) {
        registro.nombre = updateDto.nombre;
      }
    } else {
      if (
        updateDto.codigo !== undefined &&
        !esFormaSoportada(updateDto.codigo)
      ) {
        throw new BadRequestException(
          `Forma no soportada: ${String(updateDto.codigo)}. Use una de las formas oficiales.`,
        );
      }
      Object.assign(registro, updateDto);
      registro.es_oficial = false;
    }

    return this.dataSource.transaction(async (m) => {
      await this.repo(this.figuraRepository, m).save(registro);
      const postSnapshot = await this.findOneFigura(id, m);
      await this.auditoriaService.registrarCambio(
        'Figura',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeFigura(id: number, idUsuario?: number): Promise<void> {
    const registro = await this.findOneFigura(id);
    if (registro.es_oficial) {
      throw new ForbiddenException(
        'Las figuras oficiales del catálogo base no se pueden eliminar',
      );
    }
    const enUso = await this.accionRepository.count({
      where: { id_figura: id },
    });
    if (enUso > 0) {
      throw new ConflictException(
        `La figura está en uso por ${enUso} acción(es); reasígnelas antes de eliminarla`,
      );
    }
    const preSnapshot = cloneEntity(registro);
    await this.dataSource.transaction(async (m) => {
      await this.repo(this.figuraRepository, m).softRemove(registro);
      await this.auditoriaService.registrarCambio(
        'Figura',
        id,
        'DELETE',
        preSnapshot,
        null,
        idUsuario,
        undefined,
        m,
      );
    });
  }

  // --- Acciones ---

  private async assertFiguraExiste(id_figura: number): Promise<void> {
    const exist = await this.figuraRepository.findOne({
      where: { id_figura },
    });
    if (!exist) {
      throw new BadRequestException(`Figura con ID ${id_figura} no encontrada`);
    }
  }

  async createAccion(
    createDto: CreateAccionDto,
    idUsuario?: number,
  ): Promise<Accion> {
    await this.assertFiguraExiste(createDto.id_figura);
    return this.dataSource.transaction(async (m) => {
      const repo = this.repo(this.accionRepository, m);
      const saved = await repo.save(repo.create(createDto));
      const postSnapshot = await this.findOneAccion(saved.id_accion, m);
      await this.auditoriaService.registrarCambio(
        'Accion',
        saved.id_accion,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findAllAcciones(): Promise<Accion[]> {
    return await this.accionRepository.find({ relations: ['figura'] });
  }

  async findOneAccion(id: number, m?: EntityManager): Promise<Accion> {
    const registro = await this.repo(this.accionRepository, m).findOne({
      where: { id_accion: id },
      relations: ['figura'],
    });
    if (!registro) {
      throw new NotFoundException(`Acción con ID ${id} no encontrada`);
    }
    return registro;
  }

  async updateAccion(
    id: number,
    updateDto: UpdateAccionDto,
    idUsuario?: number,
  ): Promise<Accion> {
    const registro = await this.findOneAccion(id);
    const preSnapshot = cloneEntity(registro);
    if (updateDto.id_figura != null) {
      await this.assertFiguraExiste(updateDto.id_figura);
    }

    aplicarCambios(registro, updateDto, { id_figura: 'figura' });
    return this.dataSource.transaction(async (m) => {
      await this.repo(this.accionRepository, m).save(registro);
      const postSnapshot = await this.findOneAccion(id, m);
      await this.auditoriaService.registrarCambio(
        'Accion',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeAccion(id: number, idUsuario?: number): Promise<void> {
    const registro = await this.findOneAccion(id);
    const enUso = await this.tareaRepository.count({
      where: { id_accion: id },
    });
    if (enUso > 0) {
      throw new ConflictException(
        `La acción está en uso por ${enUso} tarea(s); reasígnelas antes de eliminarla`,
      );
    }
    const preSnapshot = cloneEntity(registro);
    await this.dataSource.transaction(async (m) => {
      await this.repo(this.accionRepository, m).softRemove(registro);
      await this.auditoriaService.registrarCambio(
        'Accion',
        id,
        'DELETE',
        preSnapshot,
        null,
        idUsuario,
        undefined,
        m,
      );
    });
  }

  // --- Actividades ---

  private async assertOperacionExiste(id_operaciones: number): Promise<void> {
    const exist = await this.operacionRepository.findOne({
      where: { id_operaciones },
    });
    if (!exist) {
      throw new BadRequestException(
        `Operación con ID ${id_operaciones} no encontrada`,
      );
    }
  }

  async createActividad(
    createDto: CreateActividadDto,
    idUsuario?: number,
  ): Promise<Actividad> {
    await this.assertOperacionExiste(createDto.id_operaciones);
    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'operacion',
        createDto.id_operaciones,
      );
      const repo = this.repo(this.actividadRepository, m);
      const saved = await repo.save(repo.create(createDto));
      const postSnapshot = await this.findOneActividad(saved.id_actividad, m);
      await this.auditoriaService.registrarCambio(
        'Actividad',
        saved.id_actividad,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findAllActividades(): Promise<Actividad[]> {
    return await this.actividadRepository.find({
      relations: ['operacion', 'tareas'],
    });
  }

  async findOneActividad(id: number, m?: EntityManager): Promise<Actividad> {
    const registro = await this.repo(this.actividadRepository, m).findOne({
      where: { id_actividad: id },
      relations: ['operacion', 'tareas'],
    });
    if (!registro) {
      throw new NotFoundException(`Actividad con ID ${id} no encontrada`);
    }
    return registro;
  }

  async updateActividad(
    id: number,
    updateDto: UpdateActividadDto,
    idUsuario?: number,
  ): Promise<Actividad> {
    const registro = await this.findOneActividad(id);
    const preSnapshot = cloneEntity(registro);
    if (updateDto.id_operaciones != null) {
      await this.assertOperacionExiste(updateDto.id_operaciones);
    }

    aplicarCambios(registro, updateDto, { id_operaciones: 'operacion' });
    // `tareas` es OneToMany: no se modifica desde aquí.
    delete (registro as Partial<Actividad>).tareas;
    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'operacion',
        preSnapshot.id_operaciones,
        updateDto.id_operaciones,
      );
      await this.repo(this.actividadRepository, m).save(registro);
      const postSnapshot = await this.findOneActividad(id, m);
      await this.auditoriaService.registrarCambio(
        'Actividad',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeActividad(id: number, idUsuario?: number): Promise<void> {
    await this.findOneActividad(id);
    await this.dataSource.transaction(async (m) => {
      await this.assertEditable(m, idUsuario, 'actividad', id);
      await borrarActividades(this.ctx(m, idUsuario), [id]);
    });
  }

  // --- Operaciones ---

  private async assertProcedimientoExiste(
    id_procedimiento: number,
  ): Promise<void> {
    const exist = await this.procedimientoRepository.findOne({
      where: { id_procedimiento },
    });
    if (!exist) {
      throw new BadRequestException(
        `Procedimiento con ID ${id_procedimiento} no encontrado`,
      );
    }
  }

  async createOperacion(
    createDto: CreateOperacionDto,
    idUsuario?: number,
  ): Promise<Operacion> {
    await this.assertProcedimientoExiste(createDto.id_procedimiento);
    return this.dataSource.transaction(async (m) => {
      await this.acceso.assertPuedeEditarContenido(
        idUsuario,
        createDto.id_procedimiento,
        { m },
      );
      const repo = this.repo(this.operacionRepository, m);
      const saved = await repo.save(repo.create(createDto));
      const postSnapshot = await this.findOneOperacion(saved.id_operaciones, m);
      await this.auditoriaService.registrarCambio(
        'Operacion',
        saved.id_operaciones,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findAllOperaciones(
    idUsuario?: number,
    idProcedimiento?: number,
  ): Promise<Operacion[]> {
    if (idProcedimiento != null) {
      await this.assertPuedeVerFlujo(idProcedimiento, idUsuario);
      return this.operacionRepository.find({
        where: { id_procedimiento: idProcedimiento },
        relations: ['procedimiento', 'operacionCargos', 'actividades'],
      });
    }

    const all = await this.operacionRepository.find({
      relations: ['procedimiento', 'operacionCargos', 'actividades'],
    });
    if (
      idUsuario &&
      (await this.seguridadService.esUsuarioSoloConsultor(idUsuario))
    ) {
      return all.filter((op) =>
        esEstadoPublicado(op.procedimiento?.estado_version),
      );
    }
    return all;
  }

  /** Consultor: solo puede ver el flujo de procedimientos publicados. */
  async assertPuedeVerFlujo(
    idProcedimiento: number,
    idUsuario?: number,
  ): Promise<void> {
    if (!idUsuario) return;
    if (!(await this.seguridadService.esUsuarioSoloConsultor(idUsuario))) {
      return;
    }
    const proc = await this.procedimientoRepository.findOne({
      where: { id_procedimiento: idProcedimiento },
    });
    if (!proc || !esEstadoPublicado(proc.estado_version)) {
      throw new ForbiddenException(
        'El rol Consultor solo puede consultar el flujo de procedimientos publicados',
      );
    }
  }

  async findOneOperacion(id: number, m?: EntityManager): Promise<Operacion> {
    const registro = await this.repo(this.operacionRepository, m).findOne({
      where: { id_operaciones: id },
      relations: ['procedimiento', 'operacionCargos', 'actividades'],
    });
    if (!registro) {
      throw new NotFoundException(`Operación con ID ${id} no encontrada`);
    }
    return registro;
  }

  async updateOperacion(
    id: number,
    updateDto: UpdateOperacionDto,
    idUsuario?: number,
  ): Promise<Operacion> {
    const registro = await this.findOneOperacion(id);
    const preSnapshot = cloneEntity(registro);
    if (updateDto.id_procedimiento != null) {
      await this.assertProcedimientoExiste(updateDto.id_procedimiento);
    }

    aplicarCambios(registro, updateDto, { id_procedimiento: 'procedimiento' });
    // Relaciones OneToMany: se gestionan desde sus propios endpoints.
    delete (registro as Partial<Operacion>).operacionCargos;
    delete (registro as Partial<Operacion>).actividades;
    return this.dataSource.transaction(async (m) => {
      await this.acceso.assertPuedeEditarContenido(
        idUsuario,
        [preSnapshot.id_procedimiento, updateDto.id_procedimiento].filter(
          (x): x is number => x != null,
        ),
        { m },
      );
      await this.repo(this.operacionRepository, m).save(registro);
      const postSnapshot = await this.findOneOperacion(id, m);
      await this.auditoriaService.registrarCambio(
        'Operacion',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeOperacion(id: number, idUsuario?: number): Promise<void> {
    await this.findOneOperacion(id);
    await this.dataSource.transaction(async (m) => {
      await this.assertEditable(m, idUsuario, 'operacion', id);
      await borrarOperaciones(this.ctx(m, idUsuario), [id]);
    });
  }

  // --- OperacionCargo ---

  /** Verifica que el cargo pertenezca a la unidad indicada (tabla unidad_cargos). */
  async validarCargoEnUnidad(
    idCargo: number,
    idUnidad?: number | null,
  ): Promise<void> {
    if (idUnidad == null) return;
    const filas: unknown[] = await this.cargoRepository.query(
      `SELECT 1 FROM "unidad_cargos" WHERE "id_unidad" = $1 AND "id_cargo" = $2 LIMIT 1`,
      [Number(idUnidad), Number(idCargo)],
    );
    if (!filas.length) {
      throw new BadRequestException(
        `El cargo con ID ${idCargo} no pertenece a la unidad con ID ${idUnidad}`,
      );
    }
  }

  async assertCargoExiste(id_cargo: number): Promise<void> {
    const exist = await this.cargoRepository.findOne({ where: { id_cargo } });
    if (!exist) {
      throw new BadRequestException(`Cargo con ID ${id_cargo} no encontrado`);
    }
  }

  async createOperacionCargo(
    createDto: CreateOperacionCargoDto,
    idUsuario?: number,
  ): Promise<OperacionCargo> {
    await this.assertOperacionExiste(createDto.id_operacion);
    await this.assertCargoExiste(createDto.id_cargo);
    await this.validarCargoEnUnidad(createDto.id_cargo, createDto.id_unidad);

    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'operacion',
        createDto.id_operacion,
      );
      const repo = this.repo(this.operacionCargoRepository, m);
      const saved = await repo.save(repo.create(createDto));
      const postSnapshot = await this.findOneOperacionCargo(saved.id, m);
      await this.auditoriaService.registrarCambio(
        'OperacionCargo',
        saved.id,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findAllOperacionCargos(): Promise<OperacionCargo[]> {
    return await this.operacionCargoRepository.find({
      relations: ['operacion', 'cargo'],
    });
  }

  async findOneOperacionCargo(
    id: number,
    m?: EntityManager,
  ): Promise<OperacionCargo> {
    const registro = await this.repo(this.operacionCargoRepository, m).findOne({
      where: { id },
      relations: ['operacion', 'cargo'],
    });
    if (!registro) {
      throw new NotFoundException(
        `Relación Operación-Cargo con ID ${id} no encontrada`,
      );
    }
    return registro;
  }

  async updateOperacionCargo(
    id: number,
    updateDto: UpdateOperacionCargoDto,
    idUsuario?: number,
  ): Promise<OperacionCargo> {
    const registro = await this.findOneOperacionCargo(id);
    const preSnapshot = cloneEntity(registro);
    const { id_operacion, id_cargo } = updateDto;

    if (id_operacion != null) await this.assertOperacionExiste(id_operacion);
    if (id_cargo != null) await this.assertCargoExiste(id_cargo);

    // Cambiar cargo o unidad exige que el par siga siendo coherente.
    if (id_cargo != null || updateDto.id_unidad !== undefined) {
      await this.validarCargoEnUnidad(
        id_cargo ?? registro.id_cargo,
        updateDto.id_unidad !== undefined
          ? updateDto.id_unidad
          : registro.id_unidad,
      );
    }

    aplicarCambios(registro, updateDto, {
      id_operacion: 'operacion',
      id_cargo: 'cargo',
      id_unidad: 'unidad',
    });
    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'operacion',
        preSnapshot.id_operacion,
        updateDto.id_operacion,
      );
      await this.repo(this.operacionCargoRepository, m).save(registro);
      const postSnapshot = await this.findOneOperacionCargo(id, m);
      await this.auditoriaService.registrarCambio(
        'OperacionCargo',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeOperacionCargo(id: number, idUsuario?: number): Promise<void> {
    const registro = await this.findOneOperacionCargo(id);
    const preSnapshot = cloneEntity(registro);
    await this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'operacion',
        registro.id_operacion,
      );
      await this.repo(this.operacionCargoRepository, m).softRemove(registro);
      await this.auditoriaService.registrarCambio(
        'OperacionCargo',
        id,
        'DELETE',
        preSnapshot,
        null,
        idUsuario,
        undefined,
        m,
      );
    });
  }

  // --- Tareas ---

  private async assertActividadExiste(id_actividad: number): Promise<void> {
    const exist = await this.actividadRepository.findOne({
      where: { id_actividad },
    });
    if (!exist) {
      throw new BadRequestException(
        `Actividad con ID ${id_actividad} no encontrada`,
      );
    }
  }

  async assertAccionExiste(id_accion: number): Promise<void> {
    const exist = await this.accionRepository.findOne({
      where: { id_accion },
    });
    if (!exist) {
      throw new BadRequestException(`Acción con ID ${id_accion} no encontrada`);
    }
  }

  async createTarea(
    createDto: CreateTareaDto,
    idUsuario?: number,
  ): Promise<Tarea> {
    await this.assertActividadExiste(createDto.id_actividad);
    await this.assertAccionExiste(createDto.id_accion);

    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'actividad',
        createDto.id_actividad,
      );
      const repo = this.repo(this.tareaRepository, m);
      const saved = await repo.save(repo.create(createDto));
      const postSnapshot = await this.findOneTarea(saved.id_tarea, m);
      await this.auditoriaService.registrarCambio(
        'Tarea',
        saved.id_tarea,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findAllTareas(): Promise<Tarea[]> {
    return await this.tareaRepository.find({
      relations: ['actividad', 'accion', 'accion.figura'],
    });
  }

  async findOneTarea(id: number, m?: EntityManager): Promise<Tarea> {
    const registro = await this.repo(this.tareaRepository, m).findOne({
      where: { id_tarea: id },
      relations: ['actividad', 'accion', 'accion.figura'],
    });
    if (!registro) {
      throw new NotFoundException(`Tarea con ID ${id} no encontrada`);
    }
    return registro;
  }

  async updateTarea(
    id: number,
    updateDto: UpdateTareaDto,
    idUsuario?: number,
  ): Promise<Tarea> {
    const registro = await this.findOneTarea(id);
    const preSnapshot = cloneEntity(registro);
    if (updateDto.id_actividad != null) {
      await this.assertActividadExiste(updateDto.id_actividad);
    }
    if (updateDto.id_accion != null) {
      await this.assertAccionExiste(updateDto.id_accion);
    }

    aplicarCambios(registro, updateDto, {
      id_actividad: 'actividad',
      id_accion: 'accion',
    });
    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'actividad',
        preSnapshot.id_actividad,
        updateDto.id_actividad,
      );
      await this.repo(this.tareaRepository, m).save(registro);
      const postSnapshot = await this.findOneTarea(id, m);
      await this.auditoriaService.registrarCambio(
        'Tarea',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeTarea(id: number, idUsuario?: number): Promise<void> {
    await this.findOneTarea(id);
    await this.dataSource.transaction(async (m) => {
      await this.assertEditable(m, idUsuario, 'tarea', id);
      await borrarTareas(this.ctx(m, idUsuario), [id]);
    });
  }

  // --- Condiciones de Tarea ---

  /** Procedimiento al que pertenece una tarea activa (400 si no existe). */
  private async procedimientoDeTarea(
    idTarea: number,
    etiqueta: string,
  ): Promise<number> {
    const filas: Array<{ id: number }> = await this.tareaRepository.query(
      `SELECT o.id_procedimiento AS id
         FROM "Tarea" t
         JOIN "Actividad" a ON a.id_actividad = t.id_actividad
         JOIN "Operacion" o ON o.id_operaciones = a.id_operaciones
        WHERE t.id_tarea = $1 AND t.deleted_at IS NULL`,
      [idTarea],
    );
    if (!filas.length) {
      throw new BadRequestException(
        `${etiqueta} con ID ${idTarea} no encontrada`,
      );
    }
    return Number(filas[0].id);
  }

  /** Los destinos IF/ELSE existen, no son la propia tarea y están en el mismo procedimiento. */
  private async validarDestinosCondicion(
    idTarea: number,
    idIf: number | null | undefined,
    idElse: number | null | undefined,
  ): Promise<void> {
    const idProcedimiento = await this.procedimientoDeTarea(idTarea, 'Tarea');
    const destinos: Array<[number | null | undefined, string]> = [
      [idIf, 'IF'],
      [idElse, 'ELSE'],
    ];
    for (const [destino, rama] of destinos) {
      if (destino == null) continue;
      if (Number(destino) === Number(idTarea)) {
        throw new BadRequestException(
          `La tarea siguiente ${rama} no puede ser la propia tarea`,
        );
      }
      const procDestino = await this.procedimientoDeTarea(
        destino,
        `Tarea siguiente ${rama}`,
      );
      if (procDestino !== idProcedimiento) {
        throw new BadRequestException(
          `La tarea siguiente ${rama} pertenece a otro procedimiento`,
        );
      }
    }
  }

  async createCondicion(
    createDto: CreateCondicionTareaDto,
    idUsuario?: number,
  ): Promise<CondicionTarea> {
    await this.validarDestinosCondicion(
      createDto.id_tarea,
      createDto.id_tarea_siguiente_if,
      createDto.id_tarea_siguiente_else,
    );

    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(m, idUsuario, 'tarea', createDto.id_tarea);
      const repo = this.repo(this.condicionTareaRepository, m);
      const saved = await repo.save(repo.create(createDto));
      const postSnapshot = await this.findOneCondicion(saved.id_condicion, m);
      await this.auditoriaService.registrarCambio(
        'CondicionTarea',
        saved.id_condicion,
        'CREATE',
        {},
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async findCondicionesByTarea(idTarea: number): Promise<CondicionTarea[]> {
    await this.procedimientoDeTarea(idTarea, 'Tarea');
    return await this.condicionTareaRepository.find({
      where: { id_tarea: idTarea },
      relations: ['tarea', 'tareaSiguienteIf', 'tareaSiguienteElse'],
      order: { orden: 'ASC', id_condicion: 'ASC' },
    });
  }

  async findOneCondicion(
    id: number,
    m?: EntityManager,
  ): Promise<CondicionTarea> {
    const registro = await this.repo(this.condicionTareaRepository, m).findOne({
      where: { id_condicion: id },
      relations: ['tarea', 'tareaSiguienteIf', 'tareaSiguienteElse'],
    });
    if (!registro) {
      throw new NotFoundException(`Condición con ID ${id} no encontrada`);
    }
    return registro;
  }

  async updateCondicion(
    id: number,
    updateDto: UpdateCondicionTareaDto,
    idUsuario?: number,
  ): Promise<CondicionTarea> {
    const registro = await this.findOneCondicion(id);
    const preSnapshot = cloneEntity(registro);
    const { id_tarea, id_tarea_siguiente_if, id_tarea_siguiente_else } =
      updateDto;

    if (
      id_tarea !== undefined ||
      id_tarea_siguiente_if !== undefined ||
      id_tarea_siguiente_else !== undefined
    ) {
      // Se valida el estado final: lo que cambia más lo que se conserva.
      await this.validarDestinosCondicion(
        id_tarea ?? registro.id_tarea,
        id_tarea_siguiente_if !== undefined
          ? id_tarea_siguiente_if
          : registro.id_tarea_siguiente_if,
        id_tarea_siguiente_else !== undefined
          ? id_tarea_siguiente_else
          : registro.id_tarea_siguiente_else,
      );
    }

    aplicarCambios(registro, updateDto, {
      id_tarea: 'tarea',
      id_tarea_siguiente_if: 'tareaSiguienteIf',
      id_tarea_siguiente_else: 'tareaSiguienteElse',
    });
    return this.dataSource.transaction(async (m) => {
      await this.assertEditable(
        m,
        idUsuario,
        'tarea',
        preSnapshot.id_tarea,
        updateDto.id_tarea,
      );
      await this.repo(this.condicionTareaRepository, m).save(registro);
      const postSnapshot = await this.findOneCondicion(id, m);
      await this.auditoriaService.registrarCambio(
        'CondicionTarea',
        id,
        'UPDATE',
        preSnapshot,
        postSnapshot,
        idUsuario,
        undefined,
        m,
      );
      return postSnapshot;
    });
  }

  async removeCondicion(id: number, idUsuario?: number): Promise<void> {
    const registro = await this.findOneCondicion(id);
    const preSnapshot = cloneEntity(registro);
    await this.dataSource.transaction(async (m) => {
      await this.assertEditable(m, idUsuario, 'tarea', registro.id_tarea);
      await this.repo(this.condicionTareaRepository, m).softRemove(registro);
      await this.auditoriaService.registrarCambio(
        'CondicionTarea',
        id,
        'DELETE',
        preSnapshot,
        null,
        idUsuario,
        undefined,
        m,
      );
    });
  }
}
