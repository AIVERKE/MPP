/**
 * Protecciones comunes de los seeders.
 *
 * `npm run seed` se niega a ejecutar en producción salvo con `--force`
 * (que activa SEED_FORCE). Los seeders destructivos lo comprueban de nuevo
 * por si se ejecutan por otra vía.
 */

export function esProduccion(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** Detiene un seeder destructivo en producción si no se forzó explícitamente. */
export function assertSeedPermitido(descripcion: string): void {
  if (esProduccion() && process.env.SEED_FORCE !== 'true') {
    throw new Error(
      `${descripcion}: bloqueado con NODE_ENV=production. ` +
        'Si de verdad quiere ejecutarlo, añada --force.',
    );
  }
}

export interface PasswordSeed {
  password: string;
  /** true si vino de SEED_ADMIN_PASSWORD (nunca se imprime). */
  desdeEntorno: boolean;
}

/**
 * Contraseña del administrador que crea el seeder: SEED_ADMIN_PASSWORD o,
 * solo fuera de producción, un valor por defecto de desarrollo.
 */
export function passwordAdminSeed(porDefectoDesarrollo: string): PasswordSeed {
  const desdeEntorno = process.env.SEED_ADMIN_PASSWORD;
  if (desdeEntorno) {
    if (esProduccion() && desdeEntorno.length < 12) {
      throw new Error(
        'SEED_ADMIN_PASSWORD debe tener al menos 12 caracteres en producción.',
      );
    }
    return { password: desdeEntorno, desdeEntorno: true };
  }
  if (esProduccion()) {
    throw new Error(
      'Defina SEED_ADMIN_PASSWORD para crear el administrador en producción.',
    );
  }
  return { password: porDefectoDesarrollo, desdeEntorno: false };
}

/** Texto para el resumen por consola, sin revelar contraseñas reales. */
export function describirPassword(p: PasswordSeed): string {
  return p.desdeEntorno
    ? '(la definida en SEED_ADMIN_PASSWORD)'
    : `${p.password} (valor por defecto de desarrollo)`;
}
