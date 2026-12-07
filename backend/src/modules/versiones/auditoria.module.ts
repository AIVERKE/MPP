import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditoriaCambios } from './entities/auditoria-cambios.entity';
import { AuditoriaService } from './auditoria.service';

/**
 * Solo el registro de auditoría, sin dependencias de otros módulos: así
 * Seguridad y Estructura pueden auditar sin el ciclo que crearía importar
 * VersionesModule (que a su vez importa SeguridadModule).
 */
@Module({
  imports: [TypeOrmModule.forFeature([AuditoriaCambios])],
  providers: [AuditoriaService],
  exports: [AuditoriaService],
})
export class AuditoriaModule {}
