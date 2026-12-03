import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { SeguridadService } from '../../seguridad/seguridad.service';

interface JwtPayload {
  sub: string;
  username: string;
}

export interface AuthUser {
  userId: number;
  username: string;
  roles: string[];
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly seguridadService: SeguridadService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  /**
   * El token solo identifica al usuario: su estado y sus roles se leen
   * siempre de la BD, para que desactivar o eliminar un usuario tenga
   * efecto inmediato aunque su token siga vigente.
   */
  async validate(payload: JwtPayload): Promise<AuthUser> {
    const id = Number(payload.sub);
    const usuario = Number.isInteger(id)
      ? await this.seguridadService.findOneById(id)
      : null;

    if (!usuario || !usuario.activo) {
      throw new UnauthorizedException('Sesión no válida');
    }

    return {
      userId: usuario.id_usuario,
      username: usuario.username,
      roles: (usuario.roles || []).map((r) => r.nombre),
    };
  }
}
