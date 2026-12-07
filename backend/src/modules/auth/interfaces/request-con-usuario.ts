import type { AuthUser } from '../strategies/jwt.strategy';

/**
 * Lo que los controladores leen de la petición: el usuario que deja
 * `JwtStrategy.validate`. Es opcional porque las rutas `@Public()` no pasan
 * por la estrategia.
 */
export interface RequestConUsuario {
  user?: AuthUser;
}

/** Id del usuario autenticado, o `undefined` en una ruta pública. */
export function usuarioIdDe(req: RequestConUsuario): number | undefined {
  const id = Number(req.user?.userId);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}
