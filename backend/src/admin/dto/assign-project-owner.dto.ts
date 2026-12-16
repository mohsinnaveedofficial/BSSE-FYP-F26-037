import { IsUUID } from 'class-validator';

export class AssignProjectOwnerDto {
  /** Account that will own the repository. Its team sees the repository afterwards. */
  @IsUUID()
  ownerId: string;
}
