import { IsEnum, IsObject, IsOptional, IsString, MinLength } from 'class-validator';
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
}
