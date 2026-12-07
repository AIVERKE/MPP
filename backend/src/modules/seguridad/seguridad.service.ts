import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AuditoriaService } from '../versiones/auditoria.service';
import { BCRYPT_ROUNDS } from './password.constants';
import { Usuario } from './entities/usuario.entity';
import { Rol } from './entities/rol.entity';
import { UsuarioRolUnidad } from './entities/usuario-rol-unidad.entity';
import { Unidad } from '../estructura-organizacional/entities/unidad.entity';
import {
  AlcanceUnidadDto,
  CreateUsuarioDto,
  UpdateUsuarioAlcancesDto,
  UpdateUsuarioDto,
  UpdateUsuarioEstadoDto,
  UpdateUsuarioRolesDto,
} from './dto/usuario.dto';
import {
  ROLES_ALCANCE_OBLIGATORIO,
  ROLES_CON_ALCANCE_UNIDAD,
  ROLES_MPP,
  RolMppNombre,
} from './roles.constants';

/** Nombre con el que se registran los usuarios en Auditoria_Cambios. */
const TABLA_AUDITORIA_USUARIO = 'Usuario';

/**
 * Clave del bloqueo consultivo de Postgres que serializa los cambios que
 * pueden quitar un Super admin, para que dos peticiones simultáneas no se
 * quiten mutuamente el rol y dejen el sistema sin administrador.
 */
const LOCK_SUPER_ADMIN = 7_150_001;

/** Lo que se guarda en la auditoría de un usuario: nunca el hash. */
interface UsuarioAuditado {
  id_usuario: number;
  username: string;
  correo: string;
  activo: boolean;
  roles: string[];
  alcances: { id_rol: number; id_unidad: number }[];
}

@Injectable()
export class SeguridadService {
  constructor(
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
    @InjectRepository(Rol)
    private readonly rolRepository: Repository<Rol>,
    @InjectRepository(UsuarioRolUnidad)
    private readonly alcanceRepository: Repository<UsuarioRolUnidad>,
    @InjectRepository(Unidad)
    private readonly unidadRepository: Repository<Unidad>,
    private readonly dataSource: DataSource,
    private readonly auditoria: AuditoriaService,
  ) {}

  private snapshot(usuario: Usuario): UsuarioAuditado {
    return {
      id_usuario: usuario.id_usuario,
      username: usuario.username,
      correo: usuario.correo,
      activo: usuario.activo,
      roles: (usuario.roles || []).map((r) => r.nombre),
      alcances: (usuario.alcances || []).map((a) => ({
        id_rol: a.id_rol,
        id_unidad: a.id_unidad,
      })),
    };
  }

  private esSuperAdminActivo(u: UsuarioAuditado): boolean {
    return u.activo && this.esSuperAdmin(u.roles);
  }

  /**
   * Lanza 409 si el cambio deja al sistema sin ningún Super admin activo.
   * Se llama dentro de la transacción, con el bloqueo consultivo tomado.
   */
  private async assertQuedaSuperAdmin(
    m: EntityManager,
    antes: UsuarioAuditado,
    despues: UsuarioAuditado | null,
  ): Promise<void> {
    if (!this.esSuperAdminActivo(antes)) return;
    if (despues && this.esSuperAdminActivo(despues)) return;

    const otros = await m
      .getRepository(Usuario)
      .createQueryBuilder('usuario')
      .innerJoin('usuario.roles', 'rol')
      .where('rol.nombre = :rol', { rol: ROLES_MPP.SUPER_ADMIN })
      .andWhere('usuario.activo = true')
      .andWhere('usuario.id_usuario <> :id', { id: antes.id_usuario })
      .getCount();

    if (otros === 0) {
      throw new ConflictException(
        'No se puede quitar, desactivar ni eliminar al último Super admin activo',
      );
    }
  }

  private async leerUsuario(m: EntityManager, id: number): Promise<Usuario> {
    return m.getRepository(Usuario).findOneOrFail({
      where: { id_usuario: id },
      ...this.usuarioRelations(),
    });
  }

  /**
   * Guarda el usuario y, si se indican, reemplaza sus alcances, todo en una
   * transacción junto con su auditoría. El borrado de los alcances anteriores
   * y el alta de los nuevos van juntos, y los nuevos ya vienen validados
   * (antes se borraban y luego podía fallar la validación, dejando al usuario
   * sin alcances). `antes` null indica un alta.
   */
  private async guardarConAlcances(
    usuario: Usuario,
    antes: UsuarioAuditado | null,
    alcances?: UsuarioRolUnidad[],
    idActor?: number,
  ): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      if (antes) {
        await m.query('SELECT pg_advisory_xact_lock($1)', [LOCK_SUPER_ADMIN]);
        await this.assertQuedaSuperAdmin(m, antes, this.snapshot(usuario));
      }
      if (alcances) {
        if (antes) {
          await m.delete(UsuarioRolUnidad, { id_usuario: usuario.id_usuario });
        }
        usuario.alcances = alcances;
      }
      const guardado = await m.save(usuario);
      const despues = await this.leerUsuario(m, guardado.id_usuario);
      await this.auditoria.registrarCambio(
        TABLA_AUDITORIA_USUARIO,
        guardado.id_usuario,
        antes ? 'UPDATE' : 'CREATE',
        antes ?? {},
        this.snapshot(despues),
        idActor,
        undefined,
        m,
      );
    });
  }

  private sanitize(usuario: Usuario) {
    const { password: _password, ...rest } = usuario;
    return rest;
  }

  private async resolveRoles(roleIds: number[]): Promise<Rol[]> {
    const uniqueIds = [...new Set(roleIds)];
    const roles = await this.rolRepository.findBy({ id_rol: In(uniqueIds) });
    if (roles.length !== uniqueIds.length) {
      throw new BadRequestException('Uno o más roles indicados no existen');
    }
    return roles;
  }

  private async validateAndBuildAlcances(
    alcances: AlcanceUnidadDto[] | undefined,
    roles: Rol[],
  ): Promise<UsuarioRolUnidad[]> {
    const roleIds = new Set(roles.map((r) => r.id_rol));
    const rolesById = new Map(roles.map((r) => [r.id_rol, r]));

    const obligatorios = roles.filter((r) =>
      (ROLES_ALCANCE_OBLIGATORIO as readonly string[]).includes(r.nombre),
    );

    const items = alcances ?? [];

    for (const a of items) {
      if (!roleIds.has(a.id_rol)) {
        throw new BadRequestException(
          `El alcance referencia un rol (${a.id_rol}) no asignado al usuario`,
        );
      }
      const rol = rolesById.get(a.id_rol);
      if (
        rol &&
        !(ROLES_CON_ALCANCE_UNIDAD as readonly string[]).includes(rol.nombre)
      ) {
        throw new BadRequestException(
          `El rol "${rol.nombre}" no admite alcance por unidad`,
        );
      }
    }

    if (items.length > 0) {
      const unidadIds = [...new Set(items.map((a) => a.id_unidad))];
      const unidades = await this.unidadRepository.findBy({
        id_unidad: In(unidadIds),
      });
      if (unidades.length !== unidadIds.length) {
        throw new BadRequestException(
          'Una o más unidades de alcance no existen',
        );
      }
    }

    for (const rol of obligatorios) {
      const tiene = items.some((a) => a.id_rol === rol.id_rol);
      if (!tiene) {
        throw new BadRequestException(
          `El rol "${rol.nombre}" requiere al menos una unidad autorizada`,
        );
      }
    }

    // Deduplicar
    const seen = new Set<string>();
    const result: UsuarioRolUnidad[] = [];
    for (const a of items) {
      const key = `${a.id_rol}:${a.id_unidad}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(
        this.alcanceRepository.create({
          id_rol: a.id_rol,
          id_unidad: a.id_unidad,
        }),
      );
    }
    return result;
  }

  private usuarioRelations() {
    return {
      relations: ['roles', 'alcances', 'alcances.rol', 'alcances.unidad'],
    };
  }

  async findAllUsuarios(incluirInactivos = false) {
    const usuarios = await this.usuarioRepository.find({
      ...this.usuarioRelations(),
      withDeleted: incluirInactivos,
      order: { id_usuario: 'ASC' },
    });
    return usuarios.map((u) => this.sanitize(u));
  }

  async findOneById(id: number): Promise<Usuario | null> {
    return this.usuarioRepository.findOne({
      where: { id_usuario: id },
      ...this.usuarioRelations(),
    });
  }

  async findOneUsuario(id: number) {
    const usuario = await this.findOneById(id);
    if (!usuario) {
      throw new NotFoundException(`Usuario con id ${id} no encontrado`);
    }
    return this.sanitize(usuario);
  }

  /**
   * Única lectura que trae el hash de la contraseña (la columna es
   * `select: false`): solo la usa el login.
   */
  async findOneByUsername(username: string): Promise<Usuario | null> {
    return this.usuarioRepository
      .createQueryBuilder('usuario')
      .addSelect('usuario.password')
      .leftJoinAndSelect('usuario.roles', 'roles')
      .leftJoinAndSelect('usuario.alcances', 'alcances')
      .leftJoinAndSelect('alcances.rol', 'alcances_rol')
      .leftJoinAndSelect('alcances.unidad', 'alcances_unidad')
      .where('usuario.username = :username', { username })
      .getOne();
  }

  /** Rehace el hash con el coste actual (usuarios creados con uno menor). */
  async actualizarHashPassword(id: number, hash: string): Promise<void> {
    await this.usuarioRepository.update({ id_usuario: id }, { password: hash });
  }

  findAllRoles() {
    return this.rolRepository.find({ order: { id_rol: 'ASC' } });
  }

  /**
   * IDs de unidades autorizadas para un usuario y nombre de rol.
   */
  async getUnidadesAlcance(
    idUsuario: number,
    nombreRol: RolMppNombre,
  ): Promise<number[]> {
    const alcances = await this.alcanceRepository.find({
      where: {
        id_usuario: idUsuario,
        rol: { nombre: nombreRol },
      },
      relations: ['rol'],
    });
    return alcances.map((a) => a.id_unidad);
  }

  async usuarioTieneRol(
    idUsuario: number,
    nombreRol: RolMppNombre,
  ): Promise<boolean> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id_usuario: idUsuario },
      relations: ['roles'],
    });
    return (usuario?.roles || []).some((r) => r.nombre === nombreRol);
  }

  async getNombresRoles(idUsuario: number): Promise<string[]> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id_usuario: idUsuario },
      relations: ['roles'],
    });
    return (usuario?.roles || []).map((r) => r.nombre);
  }

  esSuperAdmin(roleNames: string[]): boolean {
    return roleNames.includes(ROLES_MPP.SUPER_ADMIN);
  }

  /** Tiene al menos un rol que permite escribir, validar o administrar. */
  tieneRolEscritura(roleNames: string[]): boolean {
    const operativosEscritura = new Set<string>([
      ROLES_MPP.ELABORADOR,
      ROLES_MPP.VALIDADOR_PLANIFICACION,
      ROLES_MPP.VALIDADOR_TECNICO,
      ROLES_MPP.SUPER_ADMIN,
    ]);
    return roleNames.some((r) => operativosEscritura.has(r));
  }

  /**
   * Usuario de solo lectura: Consultor puro o sin ningún rol de escritura
   * (incluye usuarios sin roles). Se deniega por defecto.
   */
  esSoloConsultor(roleNames: string[]): boolean {
    return !this.tieneRolEscritura(roleNames);
  }

  async assertNoSoloConsultor(idUsuario?: number): Promise<void> {
    if (!idUsuario) return;
    const roleNames = await this.getNombresRoles(idUsuario);
    if (this.esSoloConsultor(roleNames)) {
      throw new ForbiddenException(
        'El rol Consultor es de solo lectura; no puede crear, modificar ni eliminar recursos',
      );
    }
  }

  async esUsuarioSoloConsultor(idUsuario?: number): Promise<boolean> {
    if (!idUsuario) return false;
    const roleNames = await this.getNombresRoles(idUsuario);
    return this.esSoloConsultor(roleNames);
  }

  async createUsuario(dto: CreateUsuarioDto, idActor?: number) {
    const existingUsername = await this.usuarioRepository.findOne({
      where: { username: dto.username },
    });
    if (existingUsername) {
      throw new BadRequestException('El username ya está en uso');
    }

    const existingCorreo = await this.usuarioRepository.findOne({
      where: { correo: dto.correo },
    });
    if (existingCorreo) {
      throw new BadRequestException('El correo ya está en uso');
    }

    const roles = await this.resolveRoles(dto.roles);
    const alcances = await this.validateAndBuildAlcances(dto.alcances, roles);
    const hashedPassword = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const usuario = this.usuarioRepository.create({
      username: dto.username,
      correo: dto.correo,
      password: hashedPassword,
      activo: dto.activo ?? true,
      roles,
    });

    await this.guardarConAlcances(usuario, null, alcances, idActor);
    return this.findOneUsuario(usuario.id_usuario);
  }

  private async findOneOrThrow(id: number): Promise<Usuario> {
    const usuario = await this.findOneById(id);
    if (!usuario) {
      throw new NotFoundException(`Usuario con id ${id} no encontrado`);
    }
    return usuario;
  }

  async updateUsuario(id: number, dto: UpdateUsuarioDto, idActor?: number) {
    const usuario = await this.findOneOrThrow(id);
    const antes = this.snapshot(usuario);

    if (dto.username && dto.username !== usuario.username) {
      const existing = await this.usuarioRepository.findOne({
        where: { username: dto.username },
      });
      if (existing) {
        throw new BadRequestException('El username ya está en uso');
      }
      usuario.username = dto.username;
    }

    if (dto.correo && dto.correo !== usuario.correo) {
      const existing = await this.usuarioRepository.findOne({
        where: { correo: dto.correo },
      });
      if (existing) {
        throw new BadRequestException('El correo ya está en uso');
      }
      usuario.correo = dto.correo;
    }

    if (dto.password) {
      usuario.password = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    }

    if (dto.activo !== undefined) {
      usuario.activo = dto.activo;
    }

    if (dto.roles) {
      usuario.roles = await this.resolveRoles(dto.roles);
    }

    let nuevosAlcances: UsuarioRolUnidad[] | undefined;
    if (dto.alcances !== undefined || dto.roles) {
      const rolesActuales = usuario.roles;
      const alcancesDto =
        dto.alcances !== undefined
          ? dto.alcances
          : (usuario.alcances || []).map((a) => ({
              id_rol: a.id_rol,
              id_unidad: a.id_unidad,
            }));
      // Filtrar alcances de roles que ya no tiene
      const roleIds = new Set(rolesActuales.map((r) => r.id_rol));
      const filtrados = alcancesDto.filter((a) => roleIds.has(a.id_rol));
      nuevosAlcances = await this.validateAndBuildAlcances(
        filtrados,
        rolesActuales,
      );
    }

    await this.guardarConAlcances(usuario, antes, nuevosAlcances, idActor);
    return this.findOneUsuario(id);
  }

  async removeUsuario(id: number, idActor?: number): Promise<void> {
    const usuario = await this.findOneOrThrow(id);
    const antes = this.snapshot(usuario);
    await this.dataSource.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1)', [LOCK_SUPER_ADMIN]);
      await this.assertQuedaSuperAdmin(m, antes, null);
      await m.softDelete(Usuario, { id_usuario: id });
      await this.auditoria.registrarCambio(
        TABLA_AUDITORIA_USUARIO,
        id,
        'DELETE',
        antes,
        null,
        idActor,
        undefined,
        m,
      );
    });
  }

  async updateEstado(
    id: number,
    dto: UpdateUsuarioEstadoDto,
    idActor?: number,
  ) {
    const usuario = await this.findOneOrThrow(id);
    const antes = this.snapshot(usuario);
    usuario.activo = dto.activo;
    await this.guardarConAlcances(usuario, antes, undefined, idActor);
    return this.findOneUsuario(id);
  }

  async updateRoles(id: number, dto: UpdateUsuarioRolesDto, idActor?: number) {
    const usuario = await this.findOneOrThrow(id);
    const antes = this.snapshot(usuario);
    usuario.roles = await this.resolveRoles(dto.roles);
    // Limpiar alcances de roles removidos y validar obligatorios
    const roleIds = new Set(usuario.roles.map((r) => r.id_rol));
    const alcancesFiltrados = (usuario.alcances || [])
      .filter((a) => roleIds.has(a.id_rol))
      .map((a) => ({ id_rol: a.id_rol, id_unidad: a.id_unidad }));
    const alcances = await this.validateAndBuildAlcances(
      alcancesFiltrados,
      usuario.roles,
    );
    await this.guardarConAlcances(usuario, antes, alcances, idActor);
    return this.findOneUsuario(id);
  }

  async updateAlcances(
    id: number,
    dto: UpdateUsuarioAlcancesDto,
    idActor?: number,
  ) {
    const usuario = await this.findOneOrThrow(id);
    const antes = this.snapshot(usuario);
    const alcances = await this.validateAndBuildAlcances(
      dto.alcances,
      usuario.roles || [],
    );
    await this.guardarConAlcances(usuario, antes, alcances, idActor);
    return this.findOneUsuario(id);
  }
}
