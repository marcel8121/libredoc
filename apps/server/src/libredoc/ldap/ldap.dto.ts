import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, TransformFnParams, Type } from 'class-transformer';

const trim = ({ value }: TransformFnParams) =>
  typeof value === 'string' ? value.trim() : value;

const LDAP_URL = /^ldaps?:\/\/[^\s/]+(:\d+)?\/?$/i;
const ATTR = /^[A-Za-z][A-Za-z0-9-]*$/;

export class GroupMappingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @Transform(trim)
  ldapGroup: string;

  @IsUUID()
  groupId: string;
}

export class GroupSettingsDto {
  @IsOptional()
  @IsBoolean()
  sync?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(trim)
  baseDn?: string;

  @IsOptional()
  @ValidateIf((_o, v) => v !== '')
  @IsString()
  @MaxLength(500)
  @Matches(/\{\{(dn|username)\}\}/, {
    message: 'The group filter must contain {{dn}} or {{username}}',
  })
  @Transform(trim)
  filter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(ATTR, { message: 'Invalid attribute name' })
  @Transform(trim)
  nameAttribute?: string;

  @IsOptional()
  @IsBoolean()
  createGroups?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(trim)
  prefix?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => GroupMappingDto)
  mappings?: GroupMappingDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  defaultGroupIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(trim)
  requiredGroup?: string;
}

export class LdapProviderFieldsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  @Transform(trim)
  name?: string;

  @IsOptional()
  @Matches(LDAP_URL, {
    message: 'Server URL must look like ldaps://host:636 or ldap://host:389',
  })
  @Transform(trim)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(trim)
  bindDn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  bindPassword?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @Transform(trim)
  baseDn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/\{\{username\}\}/, {
    message: 'The filter must contain {{username}}',
  })
  @Transform(trim)
  userSearchFilter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(ATTR, { message: 'Invalid attribute name' })
  @Transform(trim)
  usernameAttribute?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(ATTR, { message: 'Invalid attribute name' })
  @Transform(trim)
  emailAttribute?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(ATTR, { message: 'Invalid attribute name' })
  @Transform(trim)
  nameAttribute?: string;

  @IsOptional()
  @IsBoolean()
  startTls?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  caCert?: string;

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

export class CreateLdapProviderDto extends LdapProviderFieldsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  @Transform(trim)
  declare name: string;

  @Matches(LDAP_URL, {
    message: 'Server URL must look like ldaps://host:636 or ldap://host:389',
  })
  @Transform(trim)
  declare url: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @Transform(trim)
  declare baseDn: string;
}

export class UpdateLdapProviderDto extends LdapProviderFieldsDto {
  @IsUUID()
  id: string;
}

export class LdapProviderIdDto {
  @IsUUID()
  id: string;
}

export class LdapTestDto extends LdapProviderIdDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(trim)
  username?: string;
}

export class LdapLoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @Transform(trim)
  username: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  password: string;
}

export class TestLdapConfigDto extends LdapProviderFieldsDto {
  @Matches(LDAP_URL, {
    message: 'Server URL must look like ldaps://host:636 or ldap://host:389',
  })
  @Transform(trim)
  declare url: string;

  @IsOptional()
  @IsUUID()
  id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Transform(trim)
  username?: string;
}
