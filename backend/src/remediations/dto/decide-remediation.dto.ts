import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DecideRemediationDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
