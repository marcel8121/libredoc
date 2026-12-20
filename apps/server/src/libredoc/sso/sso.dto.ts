// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Transform, TransformFnParams, Type } from 'class-transformer';
import { GroupSettingsDto } from '../ldap/ldap.dto';

const trim = ({ value }: TransformFnParams) =>
  typeof value === 'string' ? value.trim() : value;

const URL_OPTS = {
  require_tld: false,
  require_protocol: true,
  protocols: ['http', 'https'],
};

export class CreateSsoProviderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  @Transform(trim)
  name: string;

  @IsUrl(URL_OPTS)
  @Transform(trim)
  issuer: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @Transform(trim)
  clientId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  clientSecret: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Transform(trim)
  scopes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s]+$/, { message: 'Invalid claim name' })
  @Transform(trim)
  groupClaim?: string;

  @IsOptional()
  @IsBoolean()
  allowSignup?: boolean;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => GroupSettingsDto)
  groups?: GroupSettingsDto;
}

export class UpdateSsoProviderDto {
  @IsUUID()
  id: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  @Transform(trim)
  name?: string;

  @IsOptional()
  @IsUrl(URL_OPTS)
  @Transform(trim)
  issuer?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @Transform(trim)
  clientId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  clientSecret?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Transform(trim)
  scopes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s]+$/, { message: 'Invalid claim name' })
  @Transform(trim)
  groupClaim?: string;

  @IsOptional()
  @IsBoolean()
  allowSignup?: boolean;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => GroupSettingsDto)
  groups?: GroupSettingsDto;
}

export class SsoProviderIdDto {
  @IsUUID()
  id: string;
}
