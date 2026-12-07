import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export const ESTADOS_VERSION = [
  'Borrador',
  'En revisión',
  'Aprobado',
  'Renovado',
] as const;

export class CreateProcedimientoDto {
  @ApiProperty({
    description: 'ID del proceso al que pertenece el procedimiento',
    example: 1,
    examples: {
      ejemplo1: { value: 1 },
      ejemplo2: { value: 5 },
    },
  })
  @IsInt()
  id_proceso!: number;

  @ApiProperty({
    description: 'Código único del procedimiento',
    example: 'PROCD-001',
    examples: {
      ejemplo1: { value: 'PROCD-001' },
      ejemplo2: { value: 'TI-002' },
    },
    required: false,
  })
  @IsOptional()
  @IsString()
  codigo?: string;

  @ApiProperty({
    description: 'Nombre del procedimiento',
    example: 'Inducción de nuevo personal',
    examples: {
      ejemplo1: { value: 'Inducción de nuevo personal' },
      ejemplo2: { value: 'Backup de base de datos' },
    },
  })
  @IsString()
  nombre!: string;

  @ApiProperty({
    description: 'Objetivos del procedimiento',
    example:
      'Asegurar que el nuevo personal conozca las políticas de la empresa.',
    examples: {
      ejemplo1: {
        value:
          'Asegurar que el nuevo personal conozca las políticas de la empresa.',
      },
      ejemplo2: { value: 'Garantizar la recuperación de datos ante fallos.' },
    },
    required: false,
  })
  @IsOptional()
  @IsString()
  objetivos?: string;

  @ApiProperty({
    description: 'Alcance del procedimiento',
    example: 'Todo el personal de nuevo ingreso.',
    examples: {
      ejemplo1: { value: 'Todo el personal de nuevo ingreso.' },
      ejemplo2: { value: 'Todas las bases de datos de producción.' },
    },
    required: false,
  })
  @IsOptional()
  @IsString()
  alcance?: string;

  @ApiProperty({
    description: 'Periodicidad del procedimiento',
    example: 'Cada vez que ingrese personal',
    examples: {
      ejemplo1: { value: 'Cada vez que ingrese personal' },
      ejemplo2: { value: 'Diario' },
    },
    required: false,
  })
  @IsOptional()
  @IsString()
  periodicidad?: string;

  @ApiProperty({
    description: 'Estado del procedimiento',
    example: 'Activo',
    examples: {
      ejemplo1: { value: 'Activo' },
      ejemplo2: { value: 'En revisión' },
    },
    required: false,
  })
  @IsOptional()
  @IsString()
  estado?: string;

  @ApiProperty({
    description: 'IDs de las instalaciones (unidades) asociadas',
    type: [Number],
    example: [1, 3],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Type(() => Number)
  id_instalaciones?: number[];

  // estado_version no se acepta al crear: todo procedimiento nace en Borrador.
}

export class UpdateProcedimientoDto extends PartialType(
  CreateProcedimientoDto,
) {
  @ApiProperty({
    description:
      'Compatibilidad: si cambia, se trata como PATCH /procedimientos/:id/estado ' +
      'y no puede combinarse con cambios de contenido.',
    enum: ESTADOS_VERSION,
    required: false,
  })
  @IsOptional()
  @IsIn(ESTADOS_VERSION)
  estado_version?: (typeof ESTADOS_VERSION)[number];

  @ApiProperty({
    description: 'Motivo opcional del cambio de estado de versión',
    example: 'Aprobado tras revisión de calidad',
    required: false,
  })
  @IsOptional()
  @IsString()
  motivo_cambio?: string;
}

export class CambiarEstadoProcedimientoDto {
  @ApiProperty({
    description:
      'Estado destino. Borrador→En revisión (Elaborador), En revisión→Borrador ' +
      '(Validador de Planificación o Técnico), En revisión→Aprobado (Validador ' +
      'Técnico, distinto del elaborador). Super admin: cualquiera.',
    enum: ESTADOS_VERSION,
    example: 'En revisión',
  })
  @IsIn(ESTADOS_VERSION)
  estado_version!: (typeof ESTADOS_VERSION)[number];

  @ApiProperty({
    description: 'Motivo del cambio (observaciones al devolver a Borrador)',
    required: false,
  })
  @IsOptional()
  @IsString()
  motivo_cambio?: string;
}

export class ProcedimientoResponseDto extends CreateProcedimientoDto {
  @ApiProperty({
    description: 'Versión actual del procedimiento (gestionada por el sistema)',
    example: '1.0',
    nullable: true,
  })
  version?: string;

  @ApiProperty({
    description: 'ID del procedimiento',
    example: 1,
  })
  id_procedimiento!: number;
}
