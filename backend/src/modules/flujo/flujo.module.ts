import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FlujoService } from './flujo.service';
import { FlujoMatrizService } from './flujo-matriz.service';
import { FlujoController } from './flujo.controller';
import { Operacion } from './entities/operacion.entity';
import { OperacionCargo } from './entities/operacion-cargo.entity';
import { Actividad } from './entities/actividad.entity';
import { Accion } from './entities/accion.entity';
import { Figura } from './entities/figura.entity';
import { Tarea } from './entities/tarea.entity';
import { CondicionTarea } from './entities/condicion-tarea.entity';
import { Riesgo } from '../recursos/entities/riesgo.entity';
import { Control } from '../recursos/entities/control.entity';
import { Requisitos } from '../recursos/entities/requisitos.entity';
import { DocumentoSalida } from './entities/documento-salida.entity';
import { DocumentoReferencia } from '../recursos/entities/documento-referencia.entity';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { Cargo } from '../estructura-organizacional/entities/cargo.entity';
import { VersionesModule } from '../versiones/versiones.module';
import { AuthModule } from '../auth/auth.module';
import { SeguridadModule } from '../seguridad/seguridad.module';
import { ProcedimientoAccesoModule } from '../procesos/acceso/procedimiento-acceso.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Operacion,
      OperacionCargo,
      Actividad,
      Accion,
      Figura,
      Tarea,
      CondicionTarea,
      Procedimiento,
      Cargo,
      Riesgo,
      Control,
      Requisitos,
      DocumentoSalida,
      DocumentoReferencia,
    ]),
    VersionesModule,
    AuthModule,
    SeguridadModule,
    ProcedimientoAccesoModule,
  ],
  controllers: [FlujoController],
  providers: [FlujoService, FlujoMatrizService],
  exports: [FlujoService],
})
export class FlujoModule {}
