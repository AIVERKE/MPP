import { Module } from '@nestjs/common';
import { SeguridadModule } from '../../seguridad/seguridad.module';
import { ProcedimientoAccesoService } from './procedimiento-acceso.service';

/**
 * Reglas de acceso a procedimientos (estado + rol + alcance por unidad).
 * Módulo aparte para que flujo, recursos y calidad lo usen sin depender de
 * ProcesosModule.
 */
@Module({
  imports: [SeguridadModule],
  providers: [ProcedimientoAccesoService],
  exports: [ProcedimientoAccesoService],
})
export class ProcedimientoAccesoModule {}
