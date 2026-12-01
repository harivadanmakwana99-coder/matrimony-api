import type { AccountStatus, CurrentUserDto, Gender, Language, Role } from '@/shared';

export interface User {
  id: string;
  fullName: string;
  /** normalized lower-case */
  email: string;
  /** E.164 */
  mobile: string;
  passwordHash: string;
  roles: Role[];
  status: AccountStatus;
  preferredLanguage: Language;
  emailVerifiedAt: Date | null;
  mobileVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  /** Denormalized from the profile for admin filtering. */
  gender: Gender | null;
  /** Admin-verified profile badge (denormalized for admin filtering). */
  profileVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type NewUser = Pick<User, 'fullName' | 'email' | 'mobile' | 'passwordHash' | 'preferredLanguage'>;

export type UserPatch = Partial<Pick<User, 'fullName' | 'preferredLanguage' | 'status' | 'roles' | 'gender' | 'profileVerified'>>;

export interface UserListFilter {
  email?: string;
  status?: AccountStatus;
  gender?: Gender;
  profileVerified?: boolean;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface PageRequest {
  offset: number;
  limit: number;
}

export const isStaff = (u: Pick<User, 'roles'>) => u.roles.some((r) => r !== 'USER');
/** Mobile OTP verification is currently disabled, so a verified email is enough. */
export const isFullyVerified = (u: Pick<User, 'emailVerifiedAt'>) => u.emailVerifiedAt !== null;

/** Explicit allow-list mapper — never spread the entity into a response. */
export function toCurrentUserDto(user: User): CurrentUserDto {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    roles: user.roles,
    status: user.status,
    preferredLanguage: user.preferredLanguage,
    emailVerified: user.emailVerifiedAt !== null,
    mobileVerified: user.mobileVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}
