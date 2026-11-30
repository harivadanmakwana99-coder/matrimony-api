import type { AccountStatus, Language, Role } from '../constants/enums';
import type { ErrorCode } from '../constants/errorCodes';

export interface ApiSuccess<T> {
  data: T;
  meta?: PaginationMeta;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: Array<{ path: string; message: string }>;
  };
}

/** The signed-in user's own account view. Never returned for other users. */
export interface CurrentUserDto {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  roles: Role[];
  status: AccountStatus;
  preferredLanguage: Language;
  emailVerified: boolean;
  mobileVerified: boolean;
  createdAt: string;
}

export interface AuthResponseDto {
  user: CurrentUserDto;
  accessToken: string;
  /** ISO timestamp when the access token expires */
  accessTokenExpiresAt: string;
}
