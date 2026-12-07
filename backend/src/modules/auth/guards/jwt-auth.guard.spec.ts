import { Controller, Get, INestApplication, Patch } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';
import { Public } from '../decorators/public.decorator';
import { SeguridadService } from '../../seguridad/seguridad.service';

@Controller('procesos')
class StubProcesosController {
  @Patch('procedimientos/:id')
  updateProcedimiento() {
    return { ok: true };
  }
}

@Controller('auth')
class StubPublicController {
  @Public()
  @Get('ping')
  ping() {
    return { ok: true };
  }
}

const usuarios: Record<number, { activo: boolean } | undefined> = {
  1: { activo: true },
  2: { activo: false },
};

const mockSeguridadService = {
  findOneById: jest.fn((id: number) => {
    const u = usuarios[id];
    if (!u) return Promise.resolve(null);
    return Promise.resolve({
      id_usuario: id,
      username: `user${id}`,
      activo: u.activo,
      roles: [{ nombre: 'Elaborador' }],
    });
  }),
};

describe('JwtAuthGuard (global)', () => {
  const JWT_SECRET = 'test-secret';
  let app: INestApplication<App>;
  let jwtService: JwtService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_SECRET })],
        }),
        PassportModule,
        JwtModule.register({
          secret: JWT_SECRET,
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [StubProcesosController, StubPublicController],
      providers: [
        JwtStrategy,
        { provide: SeguridadService, useValue: mockSeguridadService },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
    jwtService = module.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns 401 without token', async () => {
    await request(app.getHttpServer())
      .patch('/procesos/procedimientos/1')
      .expect(401);
  });

  it('returns 401 when JWT is signed with the wrong secret', async () => {
    const badToken = new JwtService({ secret: 'wrong-secret' }).sign({
      sub: '1',
      username: 'attacker',
    });

    await request(app.getHttpServer())
      .patch('/procesos/procedimientos/1')
      .set('Authorization', `Bearer ${badToken}`)
      .expect(401);
  });

  it('returns 401 for UMSA-like payload without a valid local signature', async () => {
    const umsaLikeToken = new JwtService({ secret: 'umsa-core-secret' }).sign({
      sub: 'umsa-user-id',
      user_name: 'jperez@umsa.bo',
      username: 'jperez@umsa.bo',
    });

    await request(app.getHttpServer())
      .patch('/procesos/procedimientos/1')
      .set('Authorization', `Bearer ${umsaLikeToken}`)
      .expect(401);
  });

  it('returns 200 when JWT is signed with the local secret', async () => {
    const token = jwtService.sign({ sub: '1', username: 'user1' });

    await request(app.getHttpServer())
      .patch('/procesos/procedimientos/1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect({ ok: true });
  });

  it('returns 401 for a valid token of a deactivated user', async () => {
    const token = jwtService.sign({ sub: '2', username: 'user2' });

    await request(app.getHttpServer())
      .patch('/procesos/procedimientos/1')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('returns 401 for a valid token of a deleted user', async () => {
    const token = jwtService.sign({ sub: '99', username: 'ghost' });

    await request(app.getHttpServer())
      .patch('/procesos/procedimientos/1')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('allows @Public() endpoints without token', async () => {
    await request(app.getHttpServer())
      .get('/auth/ping')
      .expect(200)
      .expect({ ok: true });
  });
});
