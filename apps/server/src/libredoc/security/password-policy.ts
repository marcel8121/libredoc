// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { BadRequestException } from '@nestjs/common';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';

export type PasswordPolicy = {
  minLength: number;
  requireNumber: boolean;
  requireMixedCase: boolean;
  requireSymbol: boolean;
};

export const MIN_ALLOWED_LENGTH = 8;
export const MAX_ALLOWED_LENGTH = 64;

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 12,
  requireNumber: false,
  requireMixedCase: false,
  requireSymbol: false,
};

export function normalizePolicy(raw: any): PasswordPolicy {
  const length = Number(raw?.minLength);
  return {
    minLength: Number.isFinite(length)
      ? Math.min(MAX_ALLOWED_LENGTH, Math.max(MIN_ALLOWED_LENGTH, Math.trunc(length)))
      : DEFAULT_PASSWORD_POLICY.minLength,
    requireNumber: raw?.requireNumber === true,
    requireMixedCase: raw?.requireMixedCase === true,
    requireSymbol: raw?.requireSymbol === true,
  };
}

export async function getPasswordPolicy(
  db: KyselyDB | KyselyTransaction,
  workspaceId: string,
): Promise<PasswordPolicy> {
  const ws = await db
    .selectFrom('workspaces')
    .select('settings')
    .where('id', '=', workspaceId)
    .executeTakeFirst();
  return normalizePolicy((ws?.settings as any)?.security?.passwordPolicy);
}

export function checkPassword(
  password: string,
  policy: PasswordPolicy,
): string | null {
  if (typeof password !== 'string' || password.length < policy.minLength) {
    return `Password must be at least ${policy.minLength} characters long`;
  }
  if (policy.requireNumber && !/\d/.test(password)) {
    return 'Password must contain a number';
  }
  if (
    policy.requireMixedCase &&
    !(/\p{Ll}/u.test(password) && /\p{Lu}/u.test(password))
  ) {
    return 'Password must contain upper and lower case letters';
  }
  if (policy.requireSymbol && !/[^\p{L}\p{N}]/u.test(password)) {
    return 'Password must contain a special character';
  }
  return null;
}

export async function assertPasswordPolicy(
  db: KyselyDB | KyselyTransaction,
  workspaceId: string,
  password: string,
): Promise<void> {
  const problem = checkPassword(
    password,
    await getPasswordPolicy(db, workspaceId),
  );
  if (problem) throw new BadRequestException(problem);
}

export function assertDefaultPasswordPolicy(password: string): void {
  const problem = checkPassword(password, DEFAULT_PASSWORD_POLICY);
  if (problem) throw new BadRequestException(problem);
}
