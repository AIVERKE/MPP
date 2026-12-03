import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString } from 'class-validator';

export class CreateControlDto {
  @ApiProperty({
    description: 'ID de la operación asociada al control',
    example: 1,
  })
  @IsInt()
  id_operacion: number;

  @ApiProperty({
    description: 'Descripción del control',
    example: 'Uso de UPS y generadores eléctricos.',
    required: false,
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiProperty({
    description: 'Tipo de control',
    example: 'Preventivo',
    required: false,
  })
  @IsOptional()
  @IsString()
  tipo_control?: string;
}

export class UpdateControlDto extends PartialType(CreateControlDto) {}
