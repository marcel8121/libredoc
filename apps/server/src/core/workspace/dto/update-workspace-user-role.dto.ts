import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class UpdateWorkspaceUserRoleDto {
  @IsNotEmpty()
  @IsUUID()
  userId: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(64)
  role: string;
}
