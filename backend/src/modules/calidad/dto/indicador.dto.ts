import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateIndicadorDto {
  @ApiProperty({
    description: 'Denominación del indicador',
    example: 'Índice de satisfacción al cliente',
  })
  @IsString()
  denominacion: string;

  @ApiProperty({
    description: 'Descripción del indicador',
    example: 'Mide el porcentaje de clientes satisfechos con el servicio',
    required: false,
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiProperty({
    description: 'Fórmula de cálculo',
    example: '(Clientes Satisfechos / Total Encuestados) * 100',
    required: false,
  })
  @IsOptional()
  @IsString()
  formula?: string;

  @ApiProperty({
    description: 'Unidad de medida',
    example: 'Porcentaje (%)',
    required: false,
  })
  @IsOptional()
  @IsString()
  unidad_medida?: string;

  @ApiProperty({
    description: 'Fuente de datos para el indicador',
    example: 'Encuestas de satisfacción mensuales',
    required: false,
  })
  @IsOptional()
  @IsString()
  fuente_datos?: string;

  @ApiProperty({
    description: 'Método de verificación',
    example: 'Revisión de reportes del sistema de encuestas',
    required: false,
  })
  @IsOptional()
  @IsString()
  metodo_verificacion?: string;

  @ApiProperty({
    description: 'Meta a alcanzar',
    example: '95%',
    required: false,
  })
  @IsOptional()
  @IsString()
  meta?: string;

  @ApiProperty({
    description: 'Frecuencia de medición',
    example: 'Mensual',
    required: false,
  })
  @IsOptional()
  @IsString()
  frecuencia?: string;

  @ApiProperty({
    description: 'IDs de los procedimientos asociados',
    example: [1, 2],
    required: false,
    type: [Number],
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Type(() => Number)
  id_procedimientos?: number[];
}

export class UpdateIndicadorDto extends PartialType(CreateIndicadorDto) {}
