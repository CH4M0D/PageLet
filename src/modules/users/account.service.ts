/**
 * Changes people make to their own account. Password changes and sessions
 * live in the auth service; this covers the profile.
 */
import { conflict } from '../../shared/errors.js';
import type { Clock } from '../../shared/time.js';
import type { UsersRepository } from './users.repository.js';

export interface AccountService {
  updateProfile(userId: number, profile: { name: string; email: string }): void;
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'SQLITE_CONSTRAINT_UNIQUE';

export function createAccountService(deps: {
  users: UsersRepository;
  clock: Clock;
}): AccountService {
  return {
    updateProfile(userId, profile) {
      try {
        deps.users.updateProfile(userId, profile, deps.clock());
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict('account.profile.emailTaken');
        throw error;
      }
    },
  };
}
