import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Guarda la unidad del cargo responsable de cada operación.
 * Un mismo cargo (p. ej. "Jefe de Departamento") pertenece a varias unidades,
 * así que sin la unidad la matriz no sabe en qué carril dibujar la figura.
 */
export class AddIdUnidadToOperacionCargo1785300000000 implements MigrationInterface {
  name = 'AddIdUnidadToOperacionCargo1785300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "operacion_cargo" ADD "id_unidad" integer NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "operacion_cargo" ADD CONSTRAINT "FK_operacion_cargo_unidad" FOREIGN KEY ("id_unidad") REFERENCES "Unidad"("id_unidad") ON DELETE SET NULL`,
    );

    // Backfill: solo cuando el proceso tiene un único carril (unidad) para ese cargo.
    // Los casos ambiguos quedan en NULL y el frontend usa el primer carril visible.
    await queryRunner.query(`
      UPDATE "operacion_cargo" oc SET "id_unidad" = sub.id_unidad
      FROM (
        SELECT oc2."id", MIN(cp."id_unidad") AS id_unidad
        FROM "operacion_cargo" oc2
        JOIN "Operacion" o ON o."id_operaciones" = oc2."id_operacion"
        JOIN "Procedimiento" p ON p."id_procedimiento" = o."id_procedimiento"
        JOIN "cargo_proceso" cp
          ON cp."id_proceso" = p."id_proceso" AND cp."id_cargo" = oc2."id_cargo"
        WHERE cp."id_unidad" IS NOT NULL AND cp."deleted_at" IS NULL
        GROUP BY oc2."id"
        HAVING COUNT(DISTINCT cp."id_unidad") = 1
      ) sub
      WHERE oc."id" = sub."id"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "operacion_cargo" DROP CONSTRAINT "FK_operacion_cargo_unidad"`,
    );
    await queryRunner.query(
      `ALTER TABLE "operacion_cargo" DROP COLUMN "id_unidad"`,
    );
  }
}
