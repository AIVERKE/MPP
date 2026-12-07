import { EntityManager } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { BCRYPT_ROUNDS } from '../../modules/seguridad/password.constants';
import { ProcedimientoDemo } from '../seed-4/procedimientos-demo.data';
import {
  ContextoHistorial,
  ProcedimientosDemoSeeder,
  UsuariosSeed,
} from '../seed-4/procedimientos-demo.seeder';
import { CargoProceso } from '../../modules/procesos/entities/cargo-proceso.entity';
import { Rol } from '../../modules/seguridad/entities/rol.entity';
import { Usuario } from '../../modules/seguridad/entities/usuario.entity';
import {
  ROLES_MPP,
  ROLES_MPP_CATALOG,
} from '../../modules/seguridad/roles.constants';
import { PROCEDIMIENTOS_EXTENDIDOS } from './procedimientos-extendidos.data';
import { PROCEDIMIENTOS_EXTENDIDOS_2 } from './procedimientos-extendidos-2.data';
import {
  codigoBase,
  esCopiaDeVersion,
  registrarHistorialCompleto,
} from './historial-cambios';

const PASSWORD_DEMO = 'Demo123!';

const USUARIOS_DEMO = [
  {
    clave: 'elaborador',
    username: 'elaborador.demo',
    rol: ROLES_MPP.ELABORADOR,
    alcance: true,
  },
  {
    clave: 'validadorPlanificacion',
    username: 'validador.planificacion.demo',
    rol: ROLES_MPP.VALIDADOR_PLANIFICACION,
    alcance: false,
  },
  {
    clave: 'validadorTecnico',
    username: 'validador.tecnico.demo',
    rol: ROLES_MPP.VALIDADOR_TECNICO,
    alcance: true,
  },
  {
    clave: 'consultor',
    username: 'consultor.demo',
    rol: ROLES_MPP.CONSULTOR,
    alcance: false,
  },
] as const;

/**
 * Siembra procedimientos largos (16-24 pasos) en 7 procesos, con versiones,
 * usuarios demo por rol y el historial de cambios completo en Auditoria_Cambios
 * (PRC-DEMO-004..018). Reutiliza la lógica idempotente del seeder de seed-4.
 *
 *   npm run seed -- src/database/seed-6/procedimientos-extendidos.seeder.ts
 *
 * Usuarios demo (contraseña Demo123!): elaborador.demo, validador.planificacion.demo,
 * validador.tecnico.demo, consultor.demo.
 */
export default class ProcedimientosExtendidosSeeder extends ProcedimientosDemoSeeder {
  private idsUsuariosDemo = new Map<string, number>();

  protected datos(): ProcedimientoDemo[] {
    return [...PROCEDIMIENTOS_EXTENDIDOS, ...PROCEDIMIENTOS_EXTENDIDOS_2];
  }

  protected async resolverUsuarios(
    manager: EntityManager,
  ): Promise<UsuariosSeed> {
    const base = await super.resolverUsuarios(manager);
    const rolRepo = manager.getRepository(Rol);
    const userRepo = manager.getRepository(Usuario);

    // Catálogo de roles MPP (igual que seed-3)
    const roles = new Map<string, Rol>();
    for (const item of ROLES_MPP_CATALOG) {
      let rol = await rolRepo.findOne({ where: { nombre: item.nombre } });
      if (!rol) {
        rol = await rolRepo.save(rolRepo.create(item));
        console.log(`  + Rol creado: ${rol.nombre}`);
      }
      roles.set(rol.nombre, rol);
    }

    const hash = await bcrypt.hash(PASSWORD_DEMO, BCRYPT_ROUNDS);
    for (const demo of USUARIOS_DEMO) {
      let usuario = await userRepo.findOne({
        where: { username: demo.username },
        withDeleted: true,
      });
      usuario = await userRepo.save({
        ...(usuario ?? {}),
        username: demo.username,
        correo: `${demo.username}@mpp.com`,
        password: hash,
        activo: true,
        deletedAt: null,
        roles: [roles.get(demo.rol)!],
      });
      this.idsUsuariosDemo.set(demo.clave, usuario.id_usuario);
    }
    console.log(
      `  ~ Usuarios demo listos (${USUARIOS_DEMO.map((u) => u.username).join(', ')}) - contraseña ${PASSWORD_DEMO}`,
    );

    return {
      elaborador: this.idsUsuariosDemo.get('elaborador') ?? base.elaborador,
      validadorPlanificacion:
        this.idsUsuariosDemo.get('validadorPlanificacion') ??
        base.validadorPlanificacion,
      validadorTecnico:
        this.idsUsuariosDemo.get('validadorTecnico') ?? base.validadorTecnico,
      admin: base.admin,
    };
  }

  /** Alcance por unidad para Elaborador y Validador Técnico (usuario_rol_unidad). */
  protected async alFinalizar(
    manager: EntityManager,
    _usuarios: UsuariosSeed,
    idsUnidades: number[],
  ): Promise<void> {
    for (const demo of USUARIOS_DEMO) {
      const idUsuario = this.idsUsuariosDemo.get(demo.clave);
      if (!idUsuario) continue;
      await manager.query(
        'DELETE FROM usuario_rol_unidad WHERE id_usuario = $1',
        [idUsuario],
      );
      if (!demo.alcance) continue;
      const [rol] = await manager.query<Array<{ id_rol: number }>>(
        'SELECT id_rol FROM "Rol" WHERE nombre = $1',
        [demo.rol],
      );
      for (const idUnidad of idsUnidades) {
        await manager.query(
          `INSERT INTO usuario_rol_unidad (id_usuario, id_rol, id_unidad)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [idUsuario, rol.id_rol, idUnidad],
        );
      }
    }
    console.log(
      `\n~ Alcance de elaborador.demo y validador.tecnico.demo: ${idsUnidades.length} unidades`,
    );
  }

  protected async registrarHistorial(
    manager: EntityManager,
    ctx: ContextoHistorial,
  ): Promise<void> {
    const lista = this.datos();
    const { demo, procedimiento } = ctx;

    // Los carriles del proceso se registran con el primer procedimiento del proceso
    const primeroDelProceso =
      lista.findIndex((d) => d.proceso.codigo === demo.proceso.codigo) ===
      ctx.indice;
    const lanesProceso = primeroDelProceso
      ? (JSON.parse(
          JSON.stringify(
            await manager.find(CargoProceso, {
              where: { id_proceso: procedimiento.id_proceso },
              order: { id: 'ASC' },
            }),
          ),
        ) as Array<Record<string, unknown>>)
      : undefined;

    let base: { codigo: string; version: string } | undefined;
    if (esCopiaDeVersion(demo)) {
      const original = lista.find((d) => d.codigo === codigoBase(demo.codigo));
      if (original)
        base = { codigo: original.codigo, version: original.version };
    }

    await registrarHistorialCompleto(manager, ctx, { base, lanesProceso });
  }
}
