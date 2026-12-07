import { DataSource, DataSourceOptions } from 'typeorm';
import { runSeeders, SeederOptions } from 'typeorm-extension';
import { config } from 'dotenv';
import { join } from 'path';
import { esProduccion } from './seed-guard';

config();

async function run() {
  const args = process.argv.slice(2);
  const seederPath = args.find((a) => !a.startsWith('--'));
  const force = args.includes('--force');

  if (!seederPath) {
    console.error(
      'Error: Debes proporcionar la ruta del seeder. Ejemplo: src/database/seed-1/initial.seeder.ts',
    );
    process.exit(1);
  }

  // Los seeders pueden vaciar tablas o reescribir datos: en producción
  // solo se ejecutan si se pide de forma explícita.
  if (esProduccion()) {
    if (!force) {
      console.error(
        `Error: NODE_ENV=production. Para ejecutar ${seederPath} igualmente, añade --force ` +
          '(npm run seed -- <ruta> --force) y asegúrate de tener una copia de seguridad.',
      );
      process.exit(1);
    }
    process.env.SEED_FORCE = 'true';
    console.warn(`Aviso: ejecutando ${seederPath} en producción (--force).`);
  }

  const options: DataSourceOptions & SeederOptions = {
    type: 'postgres',
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432'),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    entities: [join(__dirname, '../**/*.entity.ts')],
    synchronize: false,
    seeds: [seederPath],
  };

  const dataSource = new DataSource(options);

  try {
    await dataSource.initialize();
    console.log('DataSource inicializado correctamente.');

    await runSeeders(dataSource);
    console.log('Seed ejecutado con éxito.');

    await dataSource.destroy();
    process.exit(0);
  } catch (error) {
    console.error('Error al ejecutar el seed:', error);
    process.exit(1);
  }
}

void run();
