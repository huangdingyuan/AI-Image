export const FAILURE_MESSAGES: Record<string, string> = {
  invalid_image: "Generated image was invalid",
  provider_rejected: "Image request was rejected",
  provider_timeout: "Image generation timed out",
  provider_unavailable: "Image provider unavailable",
  download_failed: "Image download failed",
  storage_failed: "Image storage failed",
  internal_error: "Generation worker unavailable",
};

export class RetryableGenerationError extends Error {
  readonly code: string;
  readonly retryable = true;

  constructor(code: string, message?: string) {
    super(message ?? FAILURE_MESSAGES[code] ?? FAILURE_MESSAGES.internal_error);
    this.name = "RetryableGenerationError";
    this.code = code;
  }
}

export class PermanentGenerationError extends Error {
  readonly code: keyof typeof FAILURE_MESSAGES;

  constructor(code: keyof typeof FAILURE_MESSAGES) {
    super(FAILURE_MESSAGES[code]);
    this.name = "PermanentGenerationError";
    this.code = code;
  }
}
