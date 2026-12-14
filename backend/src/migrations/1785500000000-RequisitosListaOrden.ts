import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los requisitos (entradas) de una fila de la matriz pasan a ser una lista
 * ordenada: varios registros `Requisitos` por operación con columna `orden`.
 *
 * Backfill:
 * - `orden` consecutivo (desde 0) por operación y tipo, según fecha de creación.
 * - Los requisitos de entrada escritos como texto libre con varias líneas se
 *   dividen en un requisito por línea (sin viñetas ni numeración).
 *
 * `down` solo elimina la columna: la división en líneas no se revierte.
 */
export class RequisitosListaOrden1785500000000 implements MigrationInterface {
  name = 'RequisitosListaOrden1785500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "Requisitos" ADD "orden" integer NOT NULL DEFAULT 0`,
    );

    // Líneas limpias de cada requisito de entrada multilínea.
    await queryRunner.query(`
      CREATE TEMP TABLE requisitos_lineas AS
      SELECT r.id_requisitos,
             r.id_operacion,
             r.tipo_entrada,
             l.n,
             regexp_replace(btrim(l.linea), '^([-•*·]|[0-9]+[.)])\\s*', '') AS texto
        FROM "Requisitos" r
        CROSS JOIN LATERAL regexp_split_to_table(r.descripcion, E'\\r?\\n')
             WITH ORDINALITY AS l(linea, n)
       WHERE r.deleted_at IS NULL
         AND (r.tipo_entrada = 'entrada' OR r.tipo_entrada IS NULL)
         AND r.descripcion ~ E'\\n'
    `);
    await queryRunner.query(
      `DELETE FROM requisitos_lineas WHERE btrim(texto) = ''`,
    );

    // La primera línea queda en el registro original; el resto se inserta.
    await queryRunner.query(`
      UPDATE "Requisitos" r SET descripcion = p.texto
        FROM (
          SELECT DISTINCT ON (id_requisitos) id_requisitos, texto
            FROM requisitos_lineas
           ORDER BY id_requisitos, n
        ) p
       WHERE r.id_requisitos = p.id_requisitos
    `);
    await queryRunner.query(`
      INSERT INTO "Requisitos" (id_operacion, descripcion, tipo_entrada, created_at, updated_at)
      SELECT l.id_operacion, l.texto, l.tipo_entrada,
             r.created_at + make_interval(secs => l.n * 0.001), NOW()
        FROM requisitos_lineas l
        JOIN "Requisitos" r ON r.id_requisitos = l.id_requisitos
       WHERE l.n > (SELECT MIN(n) FROM requisitos_lineas x
                     WHERE x.id_requisitos = l.id_requisitos)
       ORDER BY l.id_requisitos, l.n
    `);
    await queryRunner.query(`DROP TABLE requisitos_lineas`);

    await queryRunner.query(`
      UPDATE "Requisitos" r SET orden = o.pos
        FROM (
          SELECT id_requisitos,
                 ROW_NUMBER() OVER (
                   PARTITION BY id_operacion, COALESCE(tipo_entrada, 'entrada')
                   ORDER BY created_at, id_requisitos
                 ) - 1 AS pos
            FROM "Requisitos"
           WHERE deleted_at IS NULL
        ) o
       WHERE r.id_requisitos = o.id_requisitos
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "Requisitos" DROP COLUMN "orden"`);
  }
}
