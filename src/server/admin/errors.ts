export type AdminServiceErrorCode =
  | "FORBIDDEN"
  | "template_exists"
  | "template_not_found"
  | "user_not_found"
  | "file_too_large"
  | "payload_too_large"
  | "invalid_image"
  | "storage_failed"
  | "invalid_payload";

export class AdminServiceError extends Error {
  constructor(
    readonly code: AdminServiceErrorCode,
    message = code,
  ) {
    super(message);
    this.name = "AdminServiceError";
  }
}
