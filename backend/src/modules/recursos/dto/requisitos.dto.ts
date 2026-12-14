import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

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

  @ApiProperty({
    description: 'Posición del requisito dentro de su fila de la matriz',
    example: 0,
    required: false,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  orden?: number;
}

export class UpdateRequisitosDto extends PartialType(CreateRequisitosDto) {}
