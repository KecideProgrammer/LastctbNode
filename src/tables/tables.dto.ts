import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';

export class CreateTableDto {
  @ApiProperty() @IsString() @Length(2, 30) name!: string;
  @ApiProperty({ example: 5 }) @IsInt() @Min(1) smallBlind!: number;
  @ApiProperty({ example: 10 }) @IsInt() @Min(2) bigBlind!: number;
  @ApiProperty({ example: 400 }) @IsInt() @Min(1) minBuyIn!: number;
  @ApiProperty({ example: 2000 }) @IsInt() @Min(1) maxBuyIn!: number;
  @ApiProperty({ example: 6 }) @IsInt() @Min(2) @Max(9) maxSeats!: number;
}
