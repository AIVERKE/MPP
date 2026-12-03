import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SeguridadService } from '../../seguridad/seguridad.service';
import type { AuthUser } from '../strategies/jwt.strategy';

/**
 * Rechaza mutaciones de usuarios sin un rol de escritura (Consultor puro
 * o usuario sin roles). Se ejecuta después del JwtAuthGuard global.
 */
@Injectable()
export class DenySoloConsultorGuard implements CanActivate {
  constructor(private readonly seguridadService: SeguridadService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: Partial<AuthUser> }>();
    const authUser = request.user;
    const userId = authUser?.userId ? Number(authUser.userId) : undefined;
    if (!userId) {
      throw new UnauthorizedException('Usuario no autenticado');
    }
    const roleNames = Array.isArray(authUser?.roles)
      ? authUser.roles
      : await this.seguridadService.getNombresRoles(userId);
    if (this.seguridadService.esSoloConsultor(roleNames)) {
      throw new ForbiddenException(
        'Su rol es de solo lectura; no puede crear, modificar ni eliminar recursos',
      );
    }
    return true;
  }
}
