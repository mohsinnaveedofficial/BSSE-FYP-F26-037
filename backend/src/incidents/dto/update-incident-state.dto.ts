import { IsEnum, IsOptional, IsString } from 'class-validator';
import { IncidentState } from '../enums/incident-state.enum';

export class UpdateIncidentStateDto {
  @IsEnum(IncidentState)
  state: IncidentState;

  @IsOptional()
  @IsString()
  reason?: string;
}
