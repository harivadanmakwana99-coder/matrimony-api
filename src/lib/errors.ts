import { ERROR_CODES, type ErrorCode } from '@/shared';

export interface ErrorDetail {
  path: string;
  message: string;
}

/** An expected, client-facing error. Anything else is treated as a 500. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message?: string,
    public readonly details?: ErrorDetail[],
  ) {
    super(message ?? code);
    this.name = 'AppError';
  }

  static badRequest(code: ErrorCode = ERROR_CODES.VALIDATION_ERROR, message?: string, details?: ErrorDetail[]) {
    return new AppError(400, code, message, details);
  }
  static unauthorized(code: ErrorCode = ERROR_CODES.UNAUTHENTICATED, message?: string) {
    return new AppError(401, code, message);
  }
  static forbidden(code: ErrorCode = ERROR_CODES.FORBIDDEN, message?: string) {
    return new AppError(403, code, message);
  }
  static notFound(code: ErrorCode = ERROR_CODES.NOT_FOUND, message?: string) {
    return new AppError(404, code, message);
  }
  static conflict(code: ErrorCode, message?: string) {
    return new AppError(409, code, message);
  }
}
