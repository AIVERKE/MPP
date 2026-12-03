import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'user1', description: 'El nombre de usuario' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  username: string;

  @ApiProperty({
    example: 'password123',
    description: 'La contraseña del usuario',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  password: string;
}
