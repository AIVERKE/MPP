import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CalidadService } from './calidad.service';
import { CalidadController } from './calidad.controller';
import { Normativa } from './entities/normativa.entity';
import { Indicador } from './entities/indicador.entity';
import { VersionesModule } from '../versiones/versiones.module';
import { AuthModule } from '../auth/auth.module';
import { SeguridadModule } from '../seguridad/seguridad.module';
import { ProcedimientoAccesoModule } from '../procesos/acceso/procedimiento-acceso.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Normativa, Indicador]),
    VersionesModule,
    AuthModule,
    SeguridadModule,
    ProcedimientoAccesoModule,
  ],
  controllers: [CalidadController],
  providers: [CalidadService],
  exports: [CalidadService],
})
export class CalidadModule {}
