import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString } from 'class-validator';

export class CreateRequisitosDto {
  @ApiProperty({
    description: 'ID de la operación asociada al requisito',
    example: 1,
  })
  @IsInt()
  id_operacion: number;

  @ApiProperty({
    description: 'Descripción del requisito',
    example: 'Disponer de conexión a internet estable.',
    required: false,
  })
  @IsOptional()
  @IsString()
  descripcion?: string;

  @ApiProperty({
    description: 'Tipo de entrada del requisito',
    example: 'Física / Digital',
    required: false,
  })
  @IsOptional()
  @IsString()
  tipo_entrada?: string;
}

export class UpdateRequisitosDto extends PartialType(CreateRequisitosDto) {}
