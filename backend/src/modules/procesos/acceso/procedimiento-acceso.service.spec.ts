import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProcedimientoAccesoService } from './procedimiento-acceso.service';
import { SeguridadService } from '../../seguridad/seguridad.service';
import { ROLES_MPP } from '../../seguridad/roles.constants';

/**
 * Usuarios de prueba:
 *  1 Super admin · 2 Elaborador(U10) · 3 Elaborador(U20)
 *  4 Validador Técnico(U10) · 5 Validador de Planificación · 6 Consultor
 *  7 Elaborador + Validador Técnico (U10), elaborador del procedimiento 2
 *  8 sin roles
 */
const ROLES: Record<number, string[]> = {
  1: [ROLES_MPP.SUPER_ADMIN],
  2: [ROLES_MPP.ELABORADOR],
  3: [ROLES_MPP.ELABORADOR],
  4: [ROLES_MPP.VALIDADOR_TECNICO],
  5: [ROLES_MPP.VALIDADOR_PLANIFICACION],
  6: [ROLES_MPP.CONSULTOR],
  7: [ROLES_MPP.ELABORADOR, ROLES_MPP.VALIDADOR_TECNICO],
  8: [],
};
const ALCANCE: Record<number, Partial<Record<string, number[]>>> = {
  2: { [ROLES_MPP.ELABORADOR]: [10] },
  3: { [ROLES_MPP.ELABORADOR]: [20] },
  4: { [ROLES_MPP.VALIDADOR_TECNICO]: [10] },
  7: { [ROLES_MPP.ELABORADOR]: [10], [ROLES_MPP.VALIDADOR_TECNICO]: [10] },
};

/**
 * Procedimientos: 1 Borrador(U10) · 2 En revisión(U10, elaborado por 7)
 * · 3 Aprobado(U10) · 4 Borrador sin instalaciones, proceso 5 (U20)
 */
const PROCS = [
  {
    id_procedimiento: 1,
    id_proceso: 1,
    estado_version: 'Borrador',
    id_elaborador: 2,
  },
  {
    id_procedimiento: 2,
    id_proceso: 1,
    estado_version: 'En revisión',
    id_elaborador: 7,
  },
  {
    id_procedimiento: 3,
    id_proceso: 1,
    estado_version: 'Aprobado',
    id_elaborador: 2,
  },
  {
    id_procedimiento: 4,
    id_proceso: 5,
    estado_version: 'Borrador',
    id_elaborador: 3,
  },
];
const INSTALACIONES = [
  { id_procedimiento: 1, id_unidad: 10 },
  { id_procedimiento: 2, id_unidad: 10 },
  { id_procedimiento: 3, id_unidad: 10 },
];
const PROCESO_UNIDAD = [
  { id_proceso: 1, id_unidad: 99 },
  { id_proceso: 5, id_unidad: 20 },
];

function fakeQuery(sql: string, params: unknown[]): Promise<unknown[]> {
  const ids = (params[0] as number[]).map(Number);
  if (sql.includes('FROM "Procedimiento"')) {
    return Promise.resolve(
      PROCS.filter((p) => ids.includes(p.id_procedimiento)),
    );
  }
  if (sql.includes('procedimiento_instalacion')) {
    return Promise.resolve(
      INSTALACIONES.filter((i) => ids.includes(i.id_procedimiento)),
    );
  }
  if (sql.includes('proceso_unidad')) {
    const procesos = Array.isArray(params[0]) ? ids : [Number(params[0])];
    return Promise.resolve(
      PROCESO_UNIDAD.filter((u) => procesos.includes(u.id_proceso)),
    );
  }
  if (sql.includes('FROM "Tarea"')) {
    // tarea 100 → procedimiento 1; tarea 300 → procedimiento 3
    return Promise.resolve(ids.map((id) => ({ id, proc: id === 300 ? 3 : 1 })));
  }
  return Promise.resolve([]);
}

describe('ProcedimientoAccesoService', () => {
  let service: ProcedimientoAccesoService;
  let query: jest.Mock;

  beforeEach(() => {
    query = jest.fn(fakeQuery);
    const dataSource = { manager: { query } } as unknown as DataSource;
    const seguridad = {
      getNombresRoles: jest.fn((id: number) =>
        Promise.resolve(ROLES[id] ?? []),
      ),
      getUnidadesAlcance: jest.fn((id: number, rol: string) =>
        Promise.resolve(ALCANCE[id]?.[rol] ?? []),
      ),
      esSuperAdmin: (r: string[]) => r.includes(ROLES_MPP.SUPER_ADMIN),
      tieneRolEscritura: (r: string[]) =>
        r.some((x) => x !== ROLES_MPP.CONSULTOR),
    } as unknown as SeguridadService;
    service = new ProcedimientoAccesoService(dataSource, seguridad);
  });

  describe('editar contenido', () => {
    it.each([
      [2, 1, 'Elaborador con alcance'],
      [1, 1, 'Super admin'],
      [3, 4, 'Elaborador con alcance sobre las unidades del proceso'],
    ])('usuario %i puede editar el procedimiento %i (%s)', async (u, p) => {
      await expect(service.assertPuedeEditarContenido(u, p)).resolves.toBe(
        undefined,
      );
    });

    it.each([
      [3, 1, 'Elaborador de otra unidad'],
      [4, 1, 'Validador Técnico'],
      [5, 1, 'Validador de Planificación'],
      [6, 1, 'Consultor'],
      [8, 1, 'sin roles'],
    ])('usuario %i NO puede editar el procedimiento %i (%s)', async (u, p) => {
      await expect(
        service.assertPuedeEditarContenido(u, p),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it.each([2, 3])(
      'el procedimiento %i no está en Borrador → 409 (también para Super admin)',
      async (p) => {
        await expect(
          service.assertPuedeEditarContenido(1, p),
        ).rejects.toBeInstanceOf(ConflictException);
      },
    );

    it('mover el procedimiento a unidades sin alcance → 403', async () => {
      await expect(
        service.assertPuedeEditarContenido(2, 1, { unidadesNuevas: [20] }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('resuelve el procedimiento desde una tarea', async () => {
      await expect(
        service.assertPuedeEditarFlujo(2, 'tarea', [100]),
      ).resolves.toBe(undefined);
      await expect(
        service.assertPuedeEditarFlujo(2, 'tarea', [300]),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('dentro de una transacción bloquea las filas (FOR SHARE)', async () => {
      const m = { query: jest.fn(fakeQuery) };
      await service.assertPuedeEditarContenido(2, 1, { m: m as never });
      expect(m.query.mock.calls[0][0]).toContain('FOR SHARE');
    });
  });

  describe('transiciones de estado', () => {
    const proc = async (id: number) => (await service.cargar([id]))[0];

    it.each([
      [2, 1, 'En revisión', 'Elaborador envía a revisión'],
      [4, 2, 'Aprobado', 'Validador Técnico aprueba'],
      [4, 2, 'Borrador', 'Validador Técnico observa'],
      [5, 2, 'Borrador', 'Validador de Planificación observa'],
      [1, 3, 'Borrador', 'Super admin fuerza cualquier transición'],
    ])('usuario %i: procedimiento %i → %s (%s)', async (u, p, a) => {
      await expect(
        service.assertPuedeTransicionar(u, await proc(p), a as never),
      ).resolves.toBe(undefined);
    });

    it.each([
      [3, 1, 'En revisión', 'Elaborador de otra unidad'],
      [5, 2, 'Aprobado', 'Planificación no aprueba'],
      [7, 2, 'Aprobado', 'el elaborador no aprueba lo suyo'],
      [6, 1, 'En revisión', 'Consultor'],
      [2, 2, 'Borrador', 'el Elaborador no retira lo que está en revisión'],
    ])('usuario %i: procedimiento %i → %s prohibido (%s)', async (u, p, a) => {
      await expect(
        service.assertPuedeTransicionar(u, await proc(p), a as never),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it.each([
      [4, 1, 'Aprobado', 'Borrador → Aprobado no existe'],
      [2, 3, 'Borrador', 'Aprobado está congelado'],
    ])('usuario %i: procedimiento %i → %s no existe (%s)', async (u, p, a) => {
      await expect(
        service.assertPuedeTransicionar(u, await proc(p), a as never),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('el Super admin tampoco aprueba lo que elaboró', async () => {
      const propio = { ...(await proc(1)), id_elaborador: 1 };
      await expect(
        service.assertPuedeTransicionar(1, propio, 'Aprobado'),
      ).rejects.toThrow(/Segregación/);
    });

    it('lista las transiciones disponibles para el usuario', async () => {
      await expect(service.transicionesDisponibles(4, 2)).resolves.toEqual([
        'Borrador',
        'Aprobado',
      ]);
      await expect(service.transicionesDisponibles(2, 1)).resolves.toEqual([
        'En revisión',
      ]);
      await expect(service.transicionesDisponibles(6, 3)).resolves.toEqual([]);
    });
  });

  describe('nueva versión', () => {
    it('solo desde un procedimiento publicado', async () => {
      const [borrador] = await service.cargar([1]);
      await expect(
        service.assertPuedeCrearVersion(2, borrador),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('Elaborador con alcance sí; de otra unidad no', async () => {
      const [aprobado] = await service.cargar([3]);
      await expect(service.assertPuedeCrearVersion(2, aprobado)).resolves.toBe(
        undefined,
      );
      await expect(
        service.assertPuedeCrearVersion(3, aprobado),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('procesos', () => {
    it('Elaborador solo gestiona procesos de sus unidades', async () => {
      await expect(
        service.assertPuedeGestionarProceso(2, [10, 30]),
      ).resolves.toBe(undefined);
      await expect(
        service.assertPuedeGestionarProceso(2, [20]),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.assertPuedeGestionarProceso(2, [10], [20]),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.assertPuedeGestionarProceso(4, [10]),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
