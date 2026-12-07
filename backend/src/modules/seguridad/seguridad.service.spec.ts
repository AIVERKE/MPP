import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { SeguridadService } from './seguridad.service';
import { Usuario } from './entities/usuario.entity';
import { Rol } from './entities/rol.entity';
import { UsuarioRolUnidad } from './entities/usuario-rol-unidad.entity';
import { Unidad } from '../estructura-organizacional/entities/unidad.entity';
import { AuditoriaService } from '../versiones/auditoria.service';

const SUPER_ADMIN: Rol = { id_rol: 5, nombre: 'Super admin' } as Rol;
const ELABORADOR: Rol = { id_rol: 2, nombre: 'Elaborador' } as Rol;
const CONSULTOR: Rol = { id_rol: 1, nombre: 'Consultor' } as Rol;

function usuario(parcial: Partial<Usuario> = {}): Usuario {
  return {
    id_usuario: 1,
    username: 'admin',
    correo: 'admin@umsa.bo',
    activo: true,
    roles: [SUPER_ADMIN],
    alcances: [],
    ...parcial,
  } as Usuario;
}

describe('SeguridadService', () => {
  let service: SeguridadService;
  let usuarioRepo: { findOne: jest.Mock };
  let rolRepo: { findBy: jest.Mock };
  let auditoria: { registrarCambio: jest.Mock };
  let manager: {
    query: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
    softDelete: jest.Mock;
    getRepository: jest.Mock;
  };
  /** Super admins activos distintos del usuario afectado. */
  let otrosSuperAdmins: number;

  beforeEach(async () => {
    otrosSuperAdmins = 0;
    usuarioRepo = { findOne: jest.fn() };
    rolRepo = { findBy: jest.fn() };
    auditoria = { registrarCambio: jest.fn() };

    const queryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn(() => Promise.resolve(otrosSuperAdmins)),
    };
    manager = {
      query: jest.fn(),
      save: jest.fn((u: Usuario) => Promise.resolve(u)),
      delete: jest.fn(),
      softDelete: jest.fn(),
      getRepository: jest.fn(() => ({
        createQueryBuilder: () => queryBuilder,
        findOneOrFail: () => Promise.resolve(usuario()),
      })),
    };
    const dataSource = {
      transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
        cb(manager as unknown as EntityManager),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SeguridadService,
        { provide: getRepositoryToken(Usuario), useValue: usuarioRepo },
        { provide: getRepositoryToken(Rol), useValue: rolRepo },
        { provide: getRepositoryToken(UsuarioRolUnidad), useValue: {} },
        { provide: getRepositoryToken(Unidad), useValue: {} },
        { provide: DataSource, useValue: dataSource },
        { provide: AuditoriaService, useValue: auditoria },
      ],
    }).compile();

    service = module.get<SeguridadService>(SeguridadService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('esSoloConsultor detects consultor-only users', () => {
    expect(service.esSoloConsultor(['Consultor'])).toBe(true);
    expect(service.esSoloConsultor(['Consultor', 'Elaborador'])).toBe(false);
    expect(service.esSoloConsultor(['Super admin'])).toBe(false);
    // Sin roles = solo lectura (denegación por defecto)
    expect(service.esSoloConsultor([])).toBe(true);
  });

  describe('último Super admin', () => {
    beforeEach(() => {
      usuarioRepo.findOne.mockResolvedValue(usuario());
    });

    it('no permite eliminarlo', async () => {
      await expect(service.removeUsuario(1, 1)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(manager.softDelete).not.toHaveBeenCalled();
      expect(auditoria.registrarCambio).not.toHaveBeenCalled();
    });

    it('no permite desactivarlo', async () => {
      await expect(
        service.updateEstado(1, { activo: false }, 1),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('no permite quitarle el rol', async () => {
      // Consultor no exige unidad: así solo salta la regla del Super admin.
      rolRepo.findBy.mockResolvedValue([CONSULTOR]);
      await expect(
        service.updateRoles(1, { roles: [CONSULTOR.id_rol] }, 1),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('no permite quitarle el rol con la edición general', async () => {
      await expect(
        service.updateUsuario(1, { activo: false }, 1),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('serializa la comprobación con un bloqueo de transacción', async () => {
      await expect(service.removeUsuario(1, 1)).rejects.toThrow();
      expect(manager.query).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1)',
        [expect.any(Number)],
      );
    });

    it('sí permite eliminarlo si queda otro Super admin activo', async () => {
      otrosSuperAdmins = 1;
      await service.removeUsuario(1, 7);
      expect(manager.softDelete).toHaveBeenCalledWith(Usuario, {
        id_usuario: 1,
      });
      expect(auditoria.registrarCambio).toHaveBeenCalledWith(
        'Usuario',
        1,
        'DELETE',
        expect.objectContaining({ username: 'admin', roles: ['Super admin'] }),
        null,
        7,
        undefined,
        manager,
      );
    });

    it('no comprueba nada al cambiar a un usuario que no es Super admin', async () => {
      usuarioRepo.findOne.mockResolvedValue(
        usuario({ id_usuario: 2, roles: [ELABORADOR] }),
      );
      await service.updateEstado(2, { activo: false }, 1);
      expect(manager.getRepository).toHaveBeenCalled();
      expect(manager.save).toHaveBeenCalled();
    });
  });

  it('la auditoría de un usuario nunca incluye el hash', async () => {
    otrosSuperAdmins = 1;
    usuarioRepo.findOne.mockResolvedValue(usuario({ password: 'hash' }));
    await service.updateEstado(1, { activo: false }, 1);
    const [, , , antes, despues] = auditoria.registrarCambio.mock
      .calls[0] as unknown[];
    expect(antes).not.toHaveProperty('password');
    expect(despues).not.toHaveProperty('password');
  });
});
