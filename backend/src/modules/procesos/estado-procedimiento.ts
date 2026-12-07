import { ROLES_MPP, RolMppNombre } from '../seguridad/roles.constants';
import { ESTADOS_VERSION } from './dto/procedimiento.dto';

/**
 * Máquina de estados de un procedimiento (enum actual, sin estados nuevos).
 *
 *   Borrador ──Elaborador──▶ En revisión ──Validador Técnico──▶ Aprobado
 *       ▲                         │
 *       └──Validador (observa)────┘
 *
 * - Se crea siempre en Borrador y solo en Borrador se edita el contenido.
 * - Aprobado y Renovado quedan congelados: los cambios se hacen en una
 *   nueva versión (POST /procesos/procedimientos/:id/nueva-version).
 * - El Super admin puede forzar cualquier transición (queda auditada), salvo
 *   aprobar un procedimiento que él mismo elaboró (segregación de funciones).
 */
export type EstadoVersion = (typeof ESTADOS_VERSION)[number];

export const ESTADO_INICIAL: EstadoVersion = 'Borrador';
export const ESTADO_EDITABLE: EstadoVersion = 'Borrador';

export interface PermisoTransicion {
  rol: RolMppNombre;
  /** El usuario debe tener alcance con ese rol sobre alguna unidad del procedimiento. */
  exigeAlcance: boolean;
}

export interface ReglaTransicion {
  de: EstadoVersion;
  a: EstadoVersion;
  permitidos: PermisoTransicion[];
}

export const TRANSICIONES: ReadonlyArray<ReglaTransicion> = [
  {
    de: 'Borrador',
    a: 'En revisión',
    permitidos: [{ rol: ROLES_MPP.ELABORADOR, exigeAlcance: true }],
  },
  {
    // Observar: devolver al elaborador.
    de: 'En revisión',
    a: 'Borrador',
    permitidos: [
      // Planificación no tiene alcance por unidad (ver ROLES_CON_ALCANCE_UNIDAD).
      { rol: ROLES_MPP.VALIDADOR_PLANIFICACION, exigeAlcance: false },
      { rol: ROLES_MPP.VALIDADOR_TECNICO, exigeAlcance: true },
    ],
  },
  {
    de: 'En revisión',
    a: 'Aprobado',
    permitidos: [{ rol: ROLES_MPP.VALIDADOR_TECNICO, exigeAlcance: true }],
  },
];

export function buscarTransicion(
  de: string,
  a: string,
): ReglaTransicion | undefined {
  return TRANSICIONES.find((t) => t.de === de && t.a === a);
}

/** Quien elaboró el procedimiento no puede aprobarlo (tampoco el Super admin). */
export function exigeSegregacion(a: string): boolean {
  return a === 'Aprobado';
}

export function esEstadoValido(estado: string): estado is EstadoVersion {
  return (ESTADOS_VERSION as readonly string[]).includes(estado);
}
