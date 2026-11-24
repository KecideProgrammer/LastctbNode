import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

export class CredentialsDto {
  @ApiProperty({ example: 'alice' })
  @IsString() @Length(3, 20) @Matches(/^[a-zA-Z0-9_]+$/)
  username!: string;

  @ApiProperty({ example: 'secret123' })
  @IsString() @Length(6, 72)
  password!: string;
}
