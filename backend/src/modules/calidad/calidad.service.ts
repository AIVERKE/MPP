import {
  Injectable,
  NotFoundException,
  ConflictException,
  InternalServerErrorException,
  BadRequestException,
  HttpException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, ObjectLiteral, Repository } from 'typeorm';
import { Normativa } from './entities/normativa.entity';
import { Indicador } from './entities/indicador.entity';
import { CreateNormativaDto, UpdateNormativaDto } from './dto/normativa.dto';
import { CreateIndicadorDto, UpdateIndicadorDto } from './dto/indicador.dto';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { AuditoriaService } from '../versiones/auditoria.service';
import {
  DestinoAuditado,
  VerificarEnTransaccion,
  eliminarAuditado,
  guardarAuditado,
} from '../versiones/persistencia-auditada';
import { ProcedimientoAccesoService } from '../procesos/acceso/procedimiento-acceso.service';

function cloneEntity<T>(entity: T): T {
  return JSON.parse(JSON.stringify(entity)) as T;
}

/** Referencias a procedimientos por id (la FK valida que existan). */
function refsProcedimientos(ids: number[]): Procedimiento[] {
  return ids.map((id) => ({ id_procedimiento: id }) as Procedimiento);
}

function idsProcedimientos(entidad: { procedimientos?: Procedimiento[] }) {
  return (entidad.procedimientos ?? []).map((p) => p.id_procedimiento);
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
export class CalidadService {
  private readonly destinoNormativa: DestinoAuditado<Normativa>;
  private readonly destinoIndicador: DestinoAuditado<Indicador>;

  constructor(
    @InjectRepository(Normativa)
    private readonly normativaRepository: Repository<Normativa>,
    @InjectRepository(Indicador)
    private readonly indicadorRepository: Repository<Indicador>,
    private readonly auditoriaService: AuditoriaService,
    private readonly acceso: ProcedimientoAccesoService,
    private readonly dataSource: DataSource,
  ) {
    this.destinoNormativa = {
      tabla: 'Normativa',
      repo: this.normativaRepository,
      pk: 'id_normativa',
      leer: (id, m) => this.findOneNormativa(id, m),
    };
    this.destinoIndicador = {
      tabla: 'Indicador',
      repo: this.indicadorRepository,
      pk: 'id_indicador',
      leer: (id, m) => this.findOneIndicador(id, m),
    };
  }

  private handleDatabaseError(error: unknown): never {
    // Los errores HTTP (404, 400...) ya son la respuesta correcta.
    if (error instanceof HttpException) throw error;
    const dbError = error as { code?: string } | null;
    if (dbError?.code === '23505') {
      throw new ConflictException('El registro ya existe (duplicado).');
    }
    if (dbError?.code === '23503') {
      throw new BadRequestException(
        'El registro hace referencia a una entidad que no existe.',
      );
    }
    throw new InternalServerErrorException(
      'Error inesperado en la base de datos.',
    );
  }

  /**
   * Normativas e indicadores son catálogos compartidos: editar sus campos no
   * exige permisos sobre los procedimientos, pero vincular o desvincular uno
   * cambia el contenido de ese procedimiento (Borrador + Elaborador con alcance).
   */
  private sobreProcedimientos(
    idUsuario: number | undefined,
    ids: number[],
  ): VerificarEnTransaccion {
    return async (m) => {
      try {
        await this.acceso.assertPuedeEditarContenido(idUsuario, ids, { m });
      } catch (error) {
        if (error instanceof NotFoundException) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
    };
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

  private async eliminar<T extends ObjectLiteral>(
    destino: DestinoAuditado<T>,
    entidad: T,
    idUsuario?: number,
    verificar?: VerificarEnTransaccion,
  ): Promise<void> {
    try {
      await eliminarAuditado(
        this.dataSource,
        this.auditoriaService,
        destino,
        entidad,
        idUsuario,
        verificar,
      );
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  // ============================
  // NORMATIVA
  // ============================

  async createNormativa(createDto: CreateNormativaDto, idUsuario?: number) {
    const { id_procedimientos, ...rest } = createDto;
    const nuevaNormativa = this.normativaRepository.create(rest);
    if (id_procedimientos?.length) {
      nuevaNormativa.procedimientos = refsProcedimientos(id_procedimientos);
    }
    return this.guardar(
      this.destinoNormativa,
      nuevaNormativa,
      null,
      idUsuario,
      this.sobreProcedimientos(idUsuario, id_procedimientos ?? []),
    );
  }

  findAllNormativas() {
    return this.normativaRepository.find({ relations: ['procedimientos'] });
  }

  async findOneNormativa(id: number, m?: EntityManager) {
    const repo = m ? m.getRepository(Normativa) : this.normativaRepository;
    const normativa = await repo.findOne({
      where: { id_normativa: id },
      relations: ['procedimientos'],
    });

    if (!normativa) {
      throw new NotFoundException(`Normativa con ID ${id} no encontrada`);
    }

    return normativa;
  }

  async updateNormativa(
    id: number,
    updateDto: UpdateNormativaDto,
    idUsuario?: number,
  ) {
    const normativa = await this.findOneNormativa(id);
    const preSnapshot = cloneEntity(normativa);
    const { id_procedimientos, ...rest } = updateDto;
    const previos = idsProcedimientos(normativa);

    Object.assign(normativa, rest);
    if (id_procedimientos !== undefined) {
      normativa.procedimientos = refsProcedimientos(id_procedimientos);
    }
    return this.guardar(
      this.destinoNormativa,
      normativa,
      preSnapshot,
      idUsuario,
      this.sobreProcedimientos(
        idUsuario,
        id_procedimientos !== undefined
          ? diferenciaSimetrica(previos, id_procedimientos)
          : [],
      ),
    );
  }

  async removeNormativa(id: number, idUsuario?: number) {
    const normativa = await this.findOneNormativa(id);
    await this.eliminar(
      this.destinoNormativa,
      normativa,
      idUsuario,
      this.sobreProcedimientos(idUsuario, idsProcedimientos(normativa)),
    );
  }

  // ============================
  // INDICADOR
  // ============================

  async createIndicador(createDto: CreateIndicadorDto, idUsuario?: number) {
    const { id_procedimientos, ...rest } = createDto;
    const nuevoIndicador = this.indicadorRepository.create(rest);
    if (id_procedimientos?.length) {
      nuevoIndicador.procedimientos = refsProcedimientos(id_procedimientos);
    }
    return this.guardar(
      this.destinoIndicador,
      nuevoIndicador,
      null,
      idUsuario,
      this.sobreProcedimientos(idUsuario, id_procedimientos ?? []),
    );
  }

  findAllIndicadores() {
    return this.indicadorRepository.find({ relations: ['procedimientos'] });
  }

  async findOneIndicador(id: number, m?: EntityManager) {
    const repo = m ? m.getRepository(Indicador) : this.indicadorRepository;
    const indicador = await repo.findOne({
      where: { id_indicador: id },
      relations: ['procedimientos'],
    });

    if (!indicador) {
      throw new NotFoundException(`Indicador con ID ${id} no encontrado`);
    }

    return indicador;
  }

  async updateIndicador(
    id: number,
    updateDto: UpdateIndicadorDto,
    idUsuario?: number,
  ) {
    const indicador = await this.findOneIndicador(id);
    const preSnapshot = cloneEntity(indicador);
    const { id_procedimientos, ...rest } = updateDto;
    const previos = idsProcedimientos(indicador);

    Object.assign(indicador, rest);
    if (id_procedimientos !== undefined) {
      indicador.procedimientos = refsProcedimientos(id_procedimientos);
    }
    return this.guardar(
      this.destinoIndicador,
      indicador,
      preSnapshot,
      idUsuario,
      this.sobreProcedimientos(
        idUsuario,
        id_procedimientos !== undefined
          ? diferenciaSimetrica(previos, id_procedimientos)
          : [],
      ),
    );
  }

  async removeIndicador(id: number, idUsuario?: number) {
    const indicador = await this.findOneIndicador(id);
    await this.eliminar(
      this.destinoIndicador,
      indicador,
      idUsuario,
      this.sobreProcedimientos(idUsuario, idsProcedimientos(indicador)),
    );
  }
}
