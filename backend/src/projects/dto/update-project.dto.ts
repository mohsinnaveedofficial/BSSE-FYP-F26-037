import {
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DeployTargetType } from '../enums/deploy-target-type.enum';
import { ProjectStack } from '../enums/project-stack.enum';

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsEnum(ProjectStack)
  stack?: ProjectStack;

  @IsOptional()
  @IsObject()
  lokiLabels?: Record<string, string> | null;

  @IsOptional()
  @IsString()
  prometheusJob?: string | null;

  @IsOptional()
  @IsEnum(DeployTargetType)
  deployTargetType?: DeployTargetType | null;

  /** Workflow file name under .github/workflows, for example `rollback.yml`. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[A-Za-z0-9._-]+\.ya?ml$/, {
    message: 'rollbackWorkflowFile must be a workflow file name such as rollback.yml',
  })
  rollbackWorkflowFile?: string | null;

  @IsOptional()
  @IsUrl({ require_tld: false, protocols: ['http', 'https'] })
  @MaxLength(500)
  healthUrl?: string | null;

  /** Turns fix-PR attempts on or off for this project. */
  @IsOptional()
  @IsBoolean()
  fixPrEnabled?: boolean;
}
