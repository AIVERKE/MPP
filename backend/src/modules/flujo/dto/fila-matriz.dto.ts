import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

/** Ids ya guardados de una fila de la matriz (los `savedIds` del frontend). */
export class FilaMatrizIdsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  operacion?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  actividad?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  tarea?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  responsable?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  riesgo?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  control?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  requisito?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  solicitante?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  referencia?: number | null;
}

/**
 * Una fila completa de la matriz: operación + actividad + tarea + responsable
 * + recursos de texto. Se guarda en una sola transacción.
 * Un texto vacío (o una acción/cargo nulo) borra el registro correspondiente;
 * un campo ausente no se toca.
 */
export class GuardarFilaMatrizDto {
  @ApiPropertyOptional({ type: FilaMatrizIdsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => FilaMatrizIdsDto)
  ids?: FilaMatrizIdsDto;

  @ApiProperty({
    example: 1,
    description: 'Número de fila (orden de la operación)',
  })
  @IsInt()
  @Min(0)
  orden: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  salida?: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  plazo?: number;

  @ApiPropertyOptional({ description: 'Descripción de la actividad' })
  @IsOptional()
  @IsString()
  actividad?: string;

  @ApiPropertyOptional({ description: 'Descripción de la tarea' })
  @IsOptional()
  @IsString()
  tarea?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  texto_figura?: string;

  @ApiPropertyOptional({
    description: 'Sin acción no hay tarea: null la borra',
  })
  @IsOptional()
  @IsInt()
  id_accion?: number | null;

  @ApiPropertyOptional({ description: 'Cargo responsable: null lo quita' })
  @IsOptional()
  @IsInt()
  id_cargo_responsable?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  id_unidad_responsable?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  riesgo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  control?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  requisitos?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  solicitante?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  referencia?: string;
}
