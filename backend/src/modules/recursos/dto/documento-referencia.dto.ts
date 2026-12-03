import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateDocumentoReferenciaDto {
  @ApiProperty({
    description: 'Código único del documento de referencia',
    example: 'DOC-001',
    required: false,
  })
  @IsOptional()
  @IsString()
  codigo?: string;

  @ApiProperty({
    description: 'Nombre del documento',
    example: 'Manual de Seguridad de la Información',
  })
  @IsString()
  nombre: string;

  @ApiProperty({
    description: 'Tipo de documento',
    example: 'Manual',
    required: false,
  })
  @IsOptional()
  @IsString()
  tipo?: string;

  @ApiProperty({
    description: 'IDs de las operaciones asociadas al documento',
    type: [Number],
    example: [1, 2],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Type(() => Number)
  id_operaciones?: number[];
}

export class UpdateDocumentoReferenciaDto extends PartialType(
  CreateDocumentoReferenciaDto,
) {}
