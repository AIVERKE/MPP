import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.validation';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './modules/auth/auth.module';
import { SeguridadModule } from './modules/seguridad/seguridad.module';
import { EstructuraOrganizacionalModule } from './modules/estructura-organizacional/estructura-organizacional.module';
import { ProcesosModule } from './modules/procesos/procesos.module';
import { FlujoModule } from './modules/flujo/flujo.module';
import { RecursosModule } from './modules/recursos/recursos.module';
import { CalidadModule } from './modules/calidad/calidad.module';
import { MofModule } from './modules/mof/mof.module';
import { VersionesModule } from './modules/versiones/versiones.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    ScheduleModule.forRoot(),
    // Sin APP_GUARD: el límite se aplica solo donde se usa ThrottlerGuard
    // (login, sincronización MOF) para no penalizar a usuarios tras NAT.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
    AuthModule,
    TypeOrmModule.forRootAsync({
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.getOrThrow<string>('DB_HOST'),
        port: Number(configService.get<string>('DB_PORT') ?? 5432),
        username: configService.getOrThrow<string>('DB_USERNAME'),
        password: configService.getOrThrow<string>('DB_PASSWORD'),
        database: configService.getOrThrow<string>('DB_DATABASE'),
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        synchronize: false,
      }),
      inject: [ConfigService],
      imports: [ConfigModule],
    }),
    SeguridadModule,
    EstructuraOrganizacionalModule,
    ProcesosModule,
    FlujoModule,
    RecursosModule,
    CalidadModule,
    MofModule,
    VersionesModule,
    DashboardModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Toda la API exige JWT salvo los endpoints marcados con @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
