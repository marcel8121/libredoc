// LibreDoc (AGPL-3.0).
import { IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class ShareGuardIdDto {
  @IsString()
  @IsNotEmpty()
  shareId: string;
}

export class ShareGuardUpdateDto extends ShareGuardIdDto {
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(40)
  expiresAt?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(300)
  password?: string | null;
}

export class ShareUnlockDto extends ShareGuardIdDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  password: string;
}
