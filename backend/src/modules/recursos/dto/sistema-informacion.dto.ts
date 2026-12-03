import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateSistemaInformacionDto {
  @ApiProperty({
    description: 'Nombre del sistema de información',
    example: 'SAP ERP',
  })
  @IsString()
  nombre: string;

  @ApiProperty({
    description: 'Versión del sistema de información',
    example: '6.0',
    required: false,
  })
  @IsOptional()
  @IsString()
  version?: string;

  @ApiProperty({
    description: 'IDs de los procedimientos asociados al sistema',
    type: [Number],
    example: [1, 2],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Type(() => Number)
  id_procedimientos?: number[];
}

export class UpdateSistemaInformacionDto extends PartialType(
  CreateSistemaInformacionDto,
) {}
