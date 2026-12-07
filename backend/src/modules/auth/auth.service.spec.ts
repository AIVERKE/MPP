import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { Usuario } from '../seguridad/entities/usuario.entity';
import {
  BCRYPT_ROUNDS,
  DUMMY_BCRYPT_HASH,
} from '../seguridad/password.constants';

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
  getRounds: jest.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;
  let seguridadService: {
    findOneByUsername: jest.Mock;
    actualizarHashPassword: jest.Mock;
  };
  let jwtService: { sign: jest.Mock };

  const baseUser = {
    id_usuario: 1,
    username: 'jperez',
    password: 'hashed-password',
    correo: 'jperez@umsa.bo',
    activo: true,
    roles: [{ id_rol: 1, nombre: 'Elaborador' }],
  } as unknown as Usuario;

  beforeEach(async () => {
    seguridadService = {
      findOneByUsername: jest.fn(),
      actualizarHashPassword: jest.fn(),
    };
    jwtService = {
      sign: jest.fn().mockReturnValue('signed-jwt'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: SeguridadService, useValue: seguridadService },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    service = module.get(AuthService);
    jest.clearAllMocks();
    (bcrypt.getRounds as jest.Mock).mockReturnValue(BCRYPT_ROUNDS);
  });

  describe('validateUser', () => {
    it('returns null when user is inactive even with correct password', async () => {
      seguridadService.findOneByUsername.mockResolvedValue({
        ...baseUser,
        activo: false,
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const result = await service.validateUser('jperez', 'correct-password');

      expect(result).toBeNull();
    });

    it('returns user without password when active and password matches', async () => {
      seguridadService.findOneByUsername.mockResolvedValue({ ...baseUser });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const result = await service.validateUser('jperez', 'correct-password');

      expect(result).toEqual({
        id_usuario: 1,
        username: 'jperez',
        correo: 'jperez@umsa.bo',
        activo: true,
        roles: [{ id_rol: 1, nombre: 'Elaborador' }],
      });
      expect(result).not.toHaveProperty('password');
    });

    it('returns null when password is incorrect', async () => {
      seguridadService.findOneByUsername.mockResolvedValue({ ...baseUser });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      const result = await service.validateUser('jperez', 'wrong-password');

      expect(result).toBeNull();
    });

    it('returns null when user does not exist, still running bcrypt', async () => {
      seguridadService.findOneByUsername.mockResolvedValue(null);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      const result = await service.validateUser('ghost', 'any-password');

      expect(result).toBeNull();
      // Misma comparación que una contraseña incorrecta: sin diferencia de tiempo.
      expect(bcrypt.compare).toHaveBeenCalledWith(
        'any-password',
        DUMMY_BCRYPT_HASH,
      );
    });

    it('runs bcrypt for inactive users too', async () => {
      seguridadService.findOneByUsername.mockResolvedValue({
        ...baseUser,
        activo: false,
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await service.validateUser('jperez', 'any-password');

      expect(bcrypt.compare).toHaveBeenCalledWith(
        'any-password',
        'hashed-password',
      );
    });

    it('rehashes passwords stored with a lower cost after a valid login', async () => {
      seguridadService.findOneByUsername.mockResolvedValue({ ...baseUser });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      (bcrypt.getRounds as jest.Mock).mockReturnValue(10);
      (bcrypt.hash as jest.Mock).mockResolvedValue('new-hash');

      const result = await service.validateUser('jperez', 'correct-password');

      expect(result).not.toBeNull();
      expect(bcrypt.hash).toHaveBeenCalledWith(
        'correct-password',
        BCRYPT_ROUNDS,
      );
      expect(seguridadService.actualizarHashPassword).toHaveBeenCalledWith(
        1,
        'new-hash',
      );
    });

    it('does not rehash when the cost is already current', async () => {
      seguridadService.findOneByUsername.mockResolvedValue({ ...baseUser });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await service.validateUser('jperez', 'correct-password');

      expect(seguridadService.actualizarHashPassword).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('returns access_token and user payload', () => {
      const result = service.login(baseUser);

      expect(jwtService.sign).toHaveBeenCalledWith({
        username: 'jperez',
        sub: 1,
      });
      expect(result).toEqual({
        access_token: 'signed-jwt',
        user: {
          id: 1,
          username: 'jperez',
          roles: [{ id_rol: 1, nombre: 'Elaborador' }],
        },
      });
    });
  });
});
