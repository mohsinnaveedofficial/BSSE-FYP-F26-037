import { IsEmail, IsString, Length, MaxLength, MinLength } from 'class-validator';

export class UpdateTeamDto {
  @IsString()
  @Length(2, 60)
  name: string;
}

export class InviteMemberDto {
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class AcceptInvitationDto {
  @IsString()
  @Length(64, 64)
  token: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}
