import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString, Matches } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateNormativaDto {
  @ApiProperty({
    description: 'Código de la normativa',
    example: 'NORM-001',
    required: false,
  })
  @IsOptional()
  @IsString()
  codigo?: string;

  @ApiProperty({
    description: 'Nombre de la normativa',
    example: 'Norma ISO 9001',
  })
  @IsString()
  nombre: string;

  @ApiProperty({
    description: 'Descripción de la normativa',
    example: 'Sistema de gestión de calidad',
    required: false,
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiProperty({
    description: 'URL de referencia de la normativa',
    example: 'https://example.com/iso9001',
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(/^(?!\s*(javascript|data|vbscript):)/i, {
    message: 'url no puede usar los esquemas javascript:, data: ni vbscript:',
  })
  url?: string;

  @ApiProperty({
    description: 'Fecha de emisión de la normativa',
    example: '2023-01-15',
    required: false,
  })
  @IsOptional()
  @IsString()
  fecha_emision?: string;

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

export class UpdateNormativaDto extends PartialType(CreateNormativaDto) {}
