import { IsString, Matches } from 'class-validator';

export class CreateProjectDto {
  @IsString()
  @Matches(/^[^/\s]+\/[^/\s]+$/, {
    message: 'githubRepoFullName must be in the form owner/repo',
  })
  githubRepoFullName: string;
}
