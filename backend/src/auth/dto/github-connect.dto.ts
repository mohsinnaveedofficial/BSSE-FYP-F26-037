import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class GithubConnectDto {
  /** Frontend path to come back to, e.g. "/onboarding". Must be relative. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^\/(?!\/)[^\\\s]*$/, { message: 'returnTo must be a relative path' })
  returnTo?: string;
}
