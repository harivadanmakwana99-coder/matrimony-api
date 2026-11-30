import type { Auth } from 'firebase-admin/auth';
import { ERROR_CODES } from '@/shared';
import { AppError } from '@/lib/errors';

export interface VerifiedPhone {
  phoneNumber: string;
  providerUid: string;
}

/** Proves the caller completed an OTP challenge for a phone number. */
export interface PhoneVerifier {
  verify(proofToken: string): Promise<VerifiedPhone>;
}

/**
 * The web app runs Firebase Phone Auth (reCAPTCHA + SMS OTP) and sends us the
 * resulting Firebase ID token. We verify its signature/expiry/revocation and read
 * the `phone_number` claim. Firebase Auth is NOT used as our session.
 */
export class FirebasePhoneVerifier implements PhoneVerifier {
  constructor(private readonly auth: Auth) {}

  async verify(idToken: string): Promise<VerifiedPhone> {
    try {
      const decoded = await this.auth.verifyIdToken(idToken, true);
      const phone = decoded.phone_number;
      if (!phone || decoded.firebase?.sign_in_provider !== 'phone') {
        throw AppError.badRequest(ERROR_CODES.PHONE_VERIFICATION_FAILED);
      }
      // Token must be fresh: OTP completed within the last 10 minutes.
      if (Date.now() / 1000 - decoded.auth_time > 600) {
        throw AppError.badRequest(ERROR_CODES.PHONE_VERIFICATION_FAILED);
      }
      return { phoneNumber: phone, providerUid: decoded.uid };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw AppError.badRequest(ERROR_CODES.PHONE_VERIFICATION_FAILED);
    }
  }
}
