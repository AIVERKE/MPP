import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateEquipoDto {
  @ApiProperty({
    description: 'Nombre del equipo o infraestructura',
    example: 'Servidor Dell PowerEdge',
  })
  @IsString()
  nombre: string;

  @ApiProperty({
    description: 'Descripción del equipo',
    example: 'Servidor de base de datos principal.',
    required: false,
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiProperty({
    description: 'IDs de los procedimientos asociados al equipo',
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

export class UpdateEquipoDto extends PartialType(CreateEquipoDto) {}
