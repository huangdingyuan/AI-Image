import type { AppMessages } from "@/features/i18n/messages";

export type AuthErrorKey = keyof AppMessages["Auth"]["shared"]["errors"];

const ERROR_KEY_BY_CODE: Record<string, AuthErrorKey> = {
  INVALID_EMAIL_OR_PASSWORD: "invalid_credentials",
  EMAIL_NOT_VERIFIED: "email_not_verified",
  INVALID_EMAIL: "invalid_email",
  PASSWORD_TOO_SHORT: "password_too_short",
  PASSWORD_TOO_LONG: "password_too_long",
  INVALID_TOKEN: "invalid_token",
  TOKEN_EXPIRED: "token_expired",
  EMAIL_MISMATCH: "email_mismatch",
  NETWORK_ERROR: "network",
};

export function authErrorKey(error: unknown): AuthErrorKey {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code in ERROR_KEY_BY_CODE) {
      return ERROR_KEY_BY_CODE[code]!;
    }
  }
  return "generic";
}

export function authErrorMessage(error: unknown, messages: AppMessages) {
  return messages.Auth.shared.errors[authErrorKey(error)];
}
