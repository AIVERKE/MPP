import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Integridad y rendimiento del modelo de procedimientos.
 *
 * - Índices en las FK que se consultan siempre (el flujo de un procedimiento,
 *   los recursos de una operación, el historial de auditoría de un registro).
 * - `codigo` de Proceso y Procedimiento único solo entre registros activos:
 *   un código borrado (soft delete) puede volver a usarse.
 * - CHECK de los valores permitidos de `estado_version` y `tipo_condicion`.
 *
 * Si hay valores de estado o de tipo de condición no reconocidos, la migración
 * se detiene y los lista: hay que decidir a mano a qué estado corresponden.
 */
export class IntegridadIndicesYRestricciones1785400000000 implements MigrationInterface {
  name = 'IntegridadIndicesYRestricciones1785400000000';

  private readonly indices: Array<[string, string, string]> = [
    ['IDX_Operacion_id_procedimiento', '"Operacion"', '"id_procedimiento"'],
    ['IDX_Actividad_id_operaciones', '"Actividad"', '"id_operaciones"'],
    ['IDX_Tarea_id_actividad', '"Tarea"', '"id_actividad"'],
    ['IDX_Tarea_id_accion', '"Tarea"', '"id_accion"'],
    ['IDX_CondicionTarea_id_tarea', '"CondicionTarea"', '"id_tarea"'],
    ['IDX_operacion_cargo_id_operacion', '"operacion_cargo"', '"id_operacion"'],
    ['IDX_Riesgo_id_operacion', '"Riesgo"', '"id_operacion"'],
    ['IDX_Control_id_operacion', '"Control"', '"id_operacion"'],
    ['IDX_Requisitos_id_operacion', '"Requisitos"', '"id_operacion"'],
    ['IDX_cargo_proceso_id_proceso', '"cargo_proceso"', '"id_proceso"'],
    [
      'IDX_Auditoria_Cambios_registro',
      '"Auditoria_Cambios"',
      '"tabla_afectada", "id_registro_original"',
    ],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Valores permitidos (normaliza la variante antigua con mayúscula)
    await queryRunner.query(
      `UPDATE "Procedimiento" SET "estado_version" = 'En revisión' WHERE "estado_version" = 'En Revisión'`,
    );
    type Invalido = { valor: string; n: string };
    // queryRunner.query devuelve any: se recibe como unknown y se tipa aquí.
    const estados: unknown = await queryRunner.query(
      `SELECT "estado_version" AS valor, count(*) AS n FROM "Procedimiento"
        WHERE "estado_version" NOT IN ('Borrador', 'En revisión', 'Aprobado', 'Renovado')
        GROUP BY 1`,
    );
    const tipos: unknown = await queryRunner.query(
      `SELECT "tipo_condicion" AS valor, count(*) AS n FROM "CondicionTarea"
        WHERE "tipo_condicion" NOT IN ('if', 'else', 'fin_si')
        GROUP BY 1`,
    );
    const estadosInvalidos = estados as Invalido[];
    const tiposInvalidos = tipos as Invalido[];
    if (estadosInvalidos.length || tiposInvalidos.length) {
      const lista = (filas: Invalido[]) =>
        filas.map((f) => `"${f.valor}" (${f.n})`).join(', ');
      throw new Error(
        'Hay valores no permitidos; corríjalos antes de migrar. ' +
          (estadosInvalidos.length
            ? `Procedimiento.estado_version: ${lista(estadosInvalidos)}. `
            : '') +
          (tiposInvalidos.length
            ? `CondicionTarea.tipo_condicion: ${lista(tiposInvalidos)}.`
            : ''),
      );
    }
    await queryRunner.query(
      `ALTER TABLE "Procedimiento" ADD CONSTRAINT "CHK_Procedimiento_estado_version"
         CHECK ("estado_version" IN ('Borrador', 'En revisión', 'Aprobado', 'Renovado'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "CondicionTarea" ADD CONSTRAINT "CHK_CondicionTarea_tipo_condicion"
         CHECK ("tipo_condicion" IN ('if', 'else', 'fin_si'))`,
    );

    // 2. Código único solo entre registros activos
    await queryRunner.query(
      `ALTER TABLE "Procedimiento" DROP CONSTRAINT IF EXISTS "UQ_66011474ff425c245570c8912f9"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_Procedimiento_codigo_activo" ON "Procedimiento" ("codigo") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "Proceso" DROP CONSTRAINT IF EXISTS "UQ_75079283623b04db41bd365c7b5"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_Proceso_codigo_activo" ON "Proceso" ("codigo") WHERE "deleted_at" IS NULL`,
    );

    // 3. Índices de FK
    for (const [nombre, tabla, columnas] of this.indices) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "${nombre}" ON ${tabla} (${columnas})`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [nombre] of [...this.indices].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${nombre}"`);
    }

    // Falla si, mientras tanto, se reutilizó el código de un registro borrado.
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_Proceso_codigo_activo"`);
    await queryRunner.query(
      `ALTER TABLE "Proceso" ADD CONSTRAINT "UQ_75079283623b04db41bd365c7b5" UNIQUE ("codigo")`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_Procedimiento_codigo_activo"`,
    );
    await queryRunner.query(
      `ALTER TABLE "Procedimiento" ADD CONSTRAINT "UQ_66011474ff425c245570c8912f9" UNIQUE ("codigo")`,
    );

    await queryRunner.query(
      `ALTER TABLE "CondicionTarea" DROP CONSTRAINT IF EXISTS "CHK_CondicionTarea_tipo_condicion"`,
    );
    await queryRunner.query(
      `ALTER TABLE "Procedimiento" DROP CONSTRAINT IF EXISTS "CHK_Procedimiento_estado_version"`,
    );
  }
}
