/**
 * SHARED CONTRACT — source of truth lives in matrimony-api/src/shared.
 * Copies exist in matrimony-web and matrimony-admin; keep them in sync.
 */
export * from './constants/enums';
export * from './constants/errorCodes';
export * from './constants/limits';
export * from './schemas/common';
export * from './schemas/auth';
export * from './schemas/profile';
export * from './schemas/discovery';
export * from './schemas/account';
export * from './schemas/admin';
export * from './types/api';
export * from './types/domain';
