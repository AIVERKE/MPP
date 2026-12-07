import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { SeguridadService } from '../seguridad/seguridad.service';
import { Usuario } from '../seguridad/entities/usuario.entity';
import {
  BCRYPT_ROUNDS,
  DUMMY_BCRYPT_HASH,
} from '../seguridad/password.constants';

/** Usuario validado por el login, sin el hash de la contraseña. */
export type UsuarioAutenticado = Omit<Usuario, 'password'>;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly seguridadService: SeguridadService,
  ) {}

  /**
   * Siempre ejecuta una comparación bcrypt, exista o no el usuario, para que
   * el tiempo de respuesta no revele qué nombres de usuario son válidos.
   */
  async validateUser(
    username: string,
    pass: string,
  ): Promise<UsuarioAutenticado | null> {
    const user = await this.seguridadService.findOneByUsername(username);
    const hash = user?.password ?? DUMMY_BCRYPT_HASH;
    const coincide = await bcrypt.compare(pass, hash);

    if (!user || !user.password || user.activo !== true || !coincide) {
      return null;
    }

    await this.actualizarCosteSiHaceFalta(user, pass);
    const { password: _password, ...result } = user;
    return result;
  }

  /**
   * Los hashes creados con un coste menor se rehacen al iniciar sesión, que es
   * el único momento en que se conoce la contraseña en claro. Si falla, el
   * login sigue adelante: el hash anterior sigue siendo válido.
   */
  private async actualizarCosteSiHaceFalta(
    user: Usuario,
    pass: string,
  ): Promise<void> {
    try {
      if (bcrypt.getRounds(user.password) >= BCRYPT_ROUNDS) return;
      const nuevo = await bcrypt.hash(pass, BCRYPT_ROUNDS);
      await this.seguridadService.actualizarHashPassword(
        user.id_usuario,
        nuevo,
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo actualizar el coste del hash del usuario ${user.id_usuario}: ${String(error)}`,
      );
    }
  }

  login(user: UsuarioAutenticado) {
    const payload = { username: user.username, sub: user.id_usuario };
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id_usuario,
        username: user.username,
        roles: user.roles,
      },
    };
  }
}
