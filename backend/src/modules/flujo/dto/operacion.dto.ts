import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional } from 'class-validator';

export class CreateOperacionDto {
  @ApiProperty({
    description: 'ID del procedimiento al que pertenece',
    example: 1,
  })
  @IsInt()
  id_procedimiento: number;

  @ApiProperty({
    description: 'Orden de la operación',
    example: 1,
    required: false,
  })
  @IsOptional()
  @IsInt()
  orden?: number;

  @ApiProperty({
    description: 'Plazo de ejecución en días',
    example: 5.5,
    required: false,
  })
  @IsOptional()
  @IsNumber()
  plazo?: number;
}

export class UpdateOperacionDto extends PartialType(CreateOperacionDto) {}
