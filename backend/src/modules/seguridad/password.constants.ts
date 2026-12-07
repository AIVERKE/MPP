/** Coste de bcrypt para las contraseñas nuevas o cambiadas. */
export const BCRYPT_ROUNDS = 12;

/**
 * Hash de una contraseña aleatoria que nadie conoce, con el mismo coste que
 * BCRYPT_ROUNDS. El login compara contra él cuando el usuario no existe o está
 * inactivo, para que esa respuesta tarde lo mismo que una contraseña incorrecta
 * y no revele qué usuarios existen.
 */
export const DUMMY_BCRYPT_HASH =
  '$2b$12$YYPo87VdhKrAQkPLTP/qjO3MPAIoJLWQqwOY7Rzu/AhVTBt6qUdbq';
