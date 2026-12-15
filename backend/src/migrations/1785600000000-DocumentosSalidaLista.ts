import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La salida de una operación ("Documento, Registro o Disposición Resultante")
 * pasa de ser el texto libre `Operacion.salida` a una lista ordenada en la
 * tabla `DocumentoSalida`.
 *
 * Backfill: cada línea no vacía de `Operacion.salida` (sin viñetas ni
 * numeración) se convierte en un documento, con `orden` desde 0. Después se
 * elimina la columna. `down` la recrea uniendo los documentos con saltos de
 * línea.
 */
export class DocumentosSalidaLista1785600000000 implements MigrationInterface {
  name = 'DocumentosSalidaLista1785600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "DocumentoSalida" (
        "id_documento_salida" SERIAL NOT NULL,
        "id_operacion" integer NOT NULL,
        "descripcion" text NOT NULL,
        "orden" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_DocumentoSalida" PRIMARY KEY ("id_documento_salida")
      )
    `);
    await queryRunner.query(
      `ALTER TABLE "DocumentoSalida" ADD CONSTRAINT "FK_DocumentoSalida_operacion" FOREIGN KEY ("id_operacion") REFERENCES "Operacion"("id_operaciones") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_DocumentoSalida_id_operacion" ON "DocumentoSalida" ("id_operacion")`,
    );

    await queryRunner.query(`
      INSERT INTO "DocumentoSalida" (id_operacion, descripcion, orden, created_at, updated_at)
      SELECT id_operaciones, texto,
             ROW_NUMBER() OVER (PARTITION BY id_operaciones ORDER BY n) - 1,
             created_at, NOW()
        FROM (
          SELECT o.id_operaciones, o.created_at, l.n,
                 regexp_replace(btrim(l.linea), '^([-•*·]|[0-9]+[.)])\\s*', '') AS texto
            FROM "Operacion" o
            CROSS JOIN LATERAL regexp_split_to_table(o.salida, E'\\r?\\n')
                 WITH ORDINALITY AS l(linea, n)
           WHERE o.deleted_at IS NULL AND o.salida IS NOT NULL
        ) lineas
       WHERE btrim(texto) <> ''
       ORDER BY id_operaciones, n
    `);

    await queryRunner.query(`ALTER TABLE "Operacion" DROP COLUMN "salida"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "Operacion" ADD "salida" text`);
    await queryRunner.query(`
      UPDATE "Operacion" o SET salida = d.texto
        FROM (
          SELECT id_operacion,
                 string_agg(descripcion, E'\\n' ORDER BY orden, id_documento_salida) AS texto
            FROM "DocumentoSalida"
           WHERE deleted_at IS NULL
           GROUP BY id_operacion
        ) d
       WHERE o.id_operaciones = d.id_operacion
    `);
    await queryRunner.query(`DROP TABLE "DocumentoSalida"`);
  }
}
