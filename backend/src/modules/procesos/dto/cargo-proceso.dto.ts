import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional } from 'class-validator';

export class CreateCargoProcesoDto {
  @ApiProperty({
    description: 'ID del cargo',
    example: 1,
    examples: {
      ejemplo1: { value: 1 },
      ejemplo2: { value: 10 },
    },
  })
  @IsInt()
  id_cargo: number;

  @ApiProperty({
    description: 'ID del proceso',
    example: 1,
    examples: {
      ejemplo1: { value: 1 },
      ejemplo2: { value: 3 },
    },
  })
  @IsInt()
  id_proceso: number;

  @ApiProperty({
    description: 'ID de la unidad organizacional (opcional)',
    example: 1,
    required: false,
  })
  @IsOptional()
  @IsInt()
  id_unidad?: number;

  @ApiProperty({
    description: 'Indica si es el responsable principal del proceso',
    example: true,
    examples: {
      ejemplo1: { value: true },
      ejemplo2: { value: false },
    },
    default: false,
  })
  @IsBoolean()
  es_responsable_principal: boolean;
}

export class UpdateCargoProcesoDto extends PartialType(CreateCargoProcesoDto) {}
