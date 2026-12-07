import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { resolveHttpsOptions } from './common/https.util';
import { resolveCorsOrigins } from './common/cors.util';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    httpsOptions: resolveHttpsOptions(),
  });
  app.use(helmet());
  app.enableCors({ origin: resolveCorsOrigins() });
  app.useGlobalPipes(
    new ValidationPipe({
      // Solo se aceptan los campos declarados y decorados en el DTO: evita
      // que el cliente asigne columnas internas (id_elaborador, version, PKs,
      // deletedAt...) vía Object.assign / repo.create. Un campo de más da 400
      // en lugar de ignorarse en silencio, para que el error se vea.
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const swaggerEnabled =
    process.env.NODE_ENV !== 'production' ||
    process.env.SWAGGER_ENABLED === 'true';
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('MPP API')
      .setDescription('The MPP API documentation')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
