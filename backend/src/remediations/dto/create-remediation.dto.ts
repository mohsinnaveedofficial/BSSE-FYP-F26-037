import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { RemediationType } from '../enums/remediation.enums';

export class CreateRemediationDto {
  /** PROPOSE_PR is accepted by the schema so the refusal message is clear, and is always refused. */
  @IsEnum(RemediationType)
  type: RemediationType;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
