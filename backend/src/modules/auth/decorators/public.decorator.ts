import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marca un endpoint (o controlador) como accesible sin JWT.
 * Por defecto toda la API exige autenticación (JwtAuthGuard global).
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
