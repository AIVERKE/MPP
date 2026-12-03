/**
 * Validación de variables de entorno al arrancar (fail fast).
 * Sin valores por defecto para secretos: si faltan, la app no arranca.
 */
const REQUIRED = [
  'JWT_SECRET',
  'DB_HOST',
  'DB_USERNAME',
  'DB_PASSWORD',
  'DB_DATABASE',
] as const;

const INSECURE_JWT_SECRETS = new Set([
  'secret',
  'changeme',
  'super_secret_key_random_string',
]);

const MIN_JWT_SECRET_LENGTH = 32;

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const errors: string[] = [];

  for (const key of REQUIRED) {
    const value = config[key];
    if (typeof value !== 'string' || value.trim() === '') {
      errors.push(`${key} es obligatoria`);
    }
  }

  const isProd = config.NODE_ENV === 'production';
  const jwtSecret = config.JWT_SECRET;
  if (isProd && typeof jwtSecret === 'string') {
    if (INSECURE_JWT_SECRETS.has(jwtSecret)) {
      errors.push('JWT_SECRET usa un valor de ejemplo; genere uno aleatorio');
    } else if (jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
      errors.push(
        `JWT_SECRET debe tener al menos ${MIN_JWT_SECRET_LENGTH} caracteres en producción`,
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Configuración de entorno inválida:\n - ${errors.join('\n - ')}`,
    );
  }
  return config;
}
