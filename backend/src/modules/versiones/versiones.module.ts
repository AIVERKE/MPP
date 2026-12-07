import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditoriaCambios } from './entities/auditoria-cambios.entity';
import { AuditoriaModule } from './auditoria.module';
import { VersionesController } from './versiones.controller';
import { AuthModule } from '../auth/auth.module';
import { VersionesService } from './versiones.service';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { SeguridadModule } from '../seguridad/seguridad.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuditoriaCambios, Procedimiento]),
    AuditoriaModule,
    AuthModule,
    SeguridadModule,
  ],
  controllers: [VersionesController],
  providers: [VersionesService],
  exports: [TypeOrmModule, AuditoriaModule, VersionesService],
})
export class VersionesModule {}
