import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Unidad } from './entities/unidad.entity';
import { Cargo } from './entities/cargo.entity';
import { Instalacion } from './entities/instalacion.entity';
import { CreateCargoDto, UpdateCargoDto } from './dto/cargo.dto';
import { CreateUnidadDto, UpdateUnidadDto } from './dto/unidad.dto';
import {
  CreateInstalacionDto,
  UpdateInstalacionDto,
} from './dto/instalacion.dto';
import { aplicarCambios } from '../../common/aplicar-cambios.util';
import { AuditoriaService } from '../versiones/auditoria.service';
import {
  DestinoAuditado,
  eliminarAuditado,
  guardarAuditado,
} from '../versiones/persistencia-auditada';

/** Copia plana del estado anterior, para la auditoría. */
function clonar<T>(valor: T): T {
  return JSON.parse(JSON.stringify(valor)) as T;
}

/** Error de Postgres al violar NOT NULL en una columna concreta. */
function esNotNullEn(error: unknown, columna: string): boolean {
  const e = error as { code?: string; column?: string } | null;
  return e?.code === '23502' && e?.column === columna;
}

@Injectable()
export class EstructuraOrganizacionalService {
  private readonly destinoCargo: DestinoAuditado<Cargo>;
  private readonly destinoUnidad: DestinoAuditado<Unidad>;
  private readonly destinoInstalacion: DestinoAuditado<Instalacion>;

  constructor(
    @InjectRepository(Unidad)
    private readonly unidadRepository: Repository<Unidad>,
    @InjectRepository(Cargo)
    private readonly cargoRepository: Repository<Cargo>,
    @InjectRepository(Instalacion)
    private readonly instalacionRepository: Repository<Instalacion>,
    private readonly dataSource: DataSource,
    private readonly auditoriaService: AuditoriaService,
  ) {
    this.destinoCargo = {
      tabla: 'Cargo',
      repo: this.cargoRepository,
      pk: 'id_cargo',
      leer: (id, m) => this.findOneCargo(id, m),
    };
    this.destinoUnidad = {
      tabla: 'Unidad',
      repo: this.unidadRepository,
      pk: 'id_unidad',
      leer: (id, m) => this.findOneUnidad(id, m),
    };
    this.destinoInstalacion = {
      tabla: 'Instalacion',
      repo: this.instalacionRepository,
      pk: 'id_instalacion',
      leer: (id, m) => this.findOneInstalacion(id, m),
    };
  }

  // --- Cargos ---

  async createCargo(
    createCargoDto: CreateCargoDto,
    idUsuario?: number,
  ): Promise<Cargo> {
    try {
      const cargo = this.cargoRepository.create(createCargoDto);
      return await guardarAuditado(
        this.dataSource,
        this.auditoriaService,
        this.destinoCargo,
        cargo,
        null,
        idUsuario,
      );
    } catch (error: unknown) {
      // Violación NOT NULL en id_cargo: la columna no tiene autoincrement porque
      // los IDs los provee el sistema MOF externo. Los cargos no pueden crearse
      // manualmente sin un ID proveniente del MOF.
      if (esNotNullEn(error, 'id_cargo')) {
        throw new UnprocessableEntityException(
          'No es posible crear un cargo manualmente. ' +
            'Los cargos son gestionados por el sistema MOF y sus IDs son asignados externamente. ' +
            'Para agregar cargos, utilizá el endpoint POST /mof/cargos/sync.',
        );
      }
      throw error;
    }
  }

  async findAllCargos(): Promise<Cargo[]> {
    return await this.cargoRepository.find();
  }

  async findOneCargo(id: number, m?: EntityManager): Promise<Cargo> {
    const repo = m ? m.getRepository(Cargo) : this.cargoRepository;
    const cargo = await repo.findOne({ where: { id_cargo: id } });
    if (!cargo) {
      throw new NotFoundException(`Cargo con ID ${id} no encontrado`);
    }
    return cargo;
  }

  async updateCargo(
    id: number,
    updateCargoDto: UpdateCargoDto,
    idUsuario?: number,
  ): Promise<Cargo> {
    const cargo = await this.findOneCargo(id);
    const antes = clonar(cargo);
    Object.assign(cargo, updateCargoDto);
    return guardarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoCargo,
      cargo,
      antes,
      idUsuario,
    );
  }

  async removeCargo(id: number, idUsuario?: number): Promise<void> {
    const cargo = await this.findOneCargo(id);
    await eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoCargo,
      cargo,
      idUsuario,
    );
  }

  // --- Unidades ---

  async createUnidad(
    createUnidadDto: CreateUnidadDto,
    idUsuario?: number,
  ): Promise<Unidad> {
    const { id_cargos, ...unidadData } = createUnidadDto;
    const unidad = this.unidadRepository.create(unidadData);

    if (id_cargos && id_cargos.length > 0) {
      unidad.cargos = await this.cargoRepository.findBy({
        id_cargo: In(id_cargos),
      });
    }

    try {
      return await guardarAuditado(
        this.dataSource,
        this.auditoriaService,
        this.destinoUnidad,
        unidad,
        null,
        idUsuario,
      );
    } catch (error: unknown) {
      // Igual que los cargos: id_unidad no es autoincremental porque lo
      // asigna el MOF; antes esto acababa en un 500 sin explicación.
      if (esNotNullEn(error, 'id_unidad')) {
        throw new UnprocessableEntityException(
          'No es posible crear una unidad manualmente. ' +
            'Las unidades son gestionadas por el sistema MOF y sus IDs son asignados externamente. ' +
            'Para agregar unidades, utilizá el endpoint POST /mof/sync.',
        );
      }
      throw error;
    }
  }

  async findAllUnidades(): Promise<Unidad[]> {
    return await this.unidadRepository.find({ relations: ['cargos'] });
  }

  async findOneUnidad(id: number, m?: EntityManager): Promise<Unidad> {
    const repo = m ? m.getRepository(Unidad) : this.unidadRepository;
    const unidad = await repo.findOne({
      where: { id_unidad: id },
      relations: ['cargos'],
    });
    if (!unidad) {
      throw new NotFoundException(`Unidad con ID ${id} no encontrada`);
    }
    return unidad;
  }

  async updateUnidad(
    id: number,
    updateUnidadDto: UpdateUnidadDto,
    idUsuario?: number,
  ): Promise<Unidad> {
    const unidad = await this.findOneUnidad(id);
    const antes = clonar(unidad);
    const { id_cargos, ...unidadData } = updateUnidadDto;

    Object.assign(unidad, unidadData);

    if (id_cargos) {
      if (id_cargos.length > 0) {
        unidad.cargos = await this.cargoRepository.findBy({
          id_cargo: In(id_cargos),
        });
      } else {
        unidad.cargos = [];
      }
    }

    return guardarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoUnidad,
      unidad,
      antes,
      idUsuario,
    );
  }

  async removeUnidad(id: number, idUsuario?: number): Promise<void> {
    const unidad = await this.findOneUnidad(id);
    await eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoUnidad,
      unidad,
      idUsuario,
    );
  }

  // --- Instalaciones ---

  private async assertUnidadExiste(id_unidad: number): Promise<void> {
    const unidad = await this.unidadRepository.findOne({
      where: { id_unidad },
    });
    if (!unidad) {
      throw new BadRequestException(`Unidad con ID ${id_unidad} no encontrada`);
    }
  }

  async createInstalacion(
    createInstalacionDto: CreateInstalacionDto,
    idUsuario?: number,
  ): Promise<Instalacion> {
    await this.assertUnidadExiste(createInstalacionDto.id_unidad);

    const instalacion = this.instalacionRepository.create(createInstalacionDto);
    return guardarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoInstalacion,
      instalacion,
      null,
      idUsuario,
    );
  }

  async findAllInstalaciones(): Promise<Instalacion[]> {
    return await this.instalacionRepository.find({ relations: ['unidad'] });
  }

  async findOneInstalacion(
    id: number,
    m?: EntityManager,
  ): Promise<Instalacion> {
    const repo = m ? m.getRepository(Instalacion) : this.instalacionRepository;
    const instalacion = await repo.findOne({
      where: { id_instalacion: id },
      relations: ['unidad'],
    });
    if (!instalacion) {
      throw new NotFoundException(`Instalación con ID ${id} no encontrada`);
    }
    return instalacion;
  }

  async updateInstalacion(
    id: number,
    updateInstalacionDto: UpdateInstalacionDto,
    idUsuario?: number,
  ): Promise<Instalacion> {
    const instalacion = await this.findOneInstalacion(id);
    const antes = clonar(instalacion);
    const { id_unidad } = updateInstalacionDto;

    if (id_unidad !== undefined) {
      await this.assertUnidadExiste(id_unidad);
    }

    aplicarCambios(instalacion, updateInstalacionDto, {
      id_unidad: 'unidad',
    });
    return guardarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoInstalacion,
      instalacion,
      antes,
      idUsuario,
    );
  }

  async removeInstalacion(id: number, idUsuario?: number): Promise<void> {
    const instalacion = await this.findOneInstalacion(id);
    await eliminarAuditado(
      this.dataSource,
      this.auditoriaService,
      this.destinoInstalacion,
      instalacion,
      idUsuario,
    );
  }
}
