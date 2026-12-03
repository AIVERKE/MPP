import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString } from 'class-validator';

export class CreateRiesgoDto {
  @ApiProperty({
    description: 'ID de la operación asociada al riesgo',
    example: 1,
  })
  @IsInt()
  id_operacion: number;

  @ApiProperty({
    description: 'Descripción del riesgo',
    example: 'Pérdida de información por fallo eléctrico.',
    required: false,
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiProperty({
    description: 'Nivel del riesgo',
    example: 'Alto',
    required: false,
  })
  @IsOptional()
  @IsString()
  nivel?: string;
}

export class UpdateRiesgoDto extends PartialType(CreateRiesgoDto) {}
