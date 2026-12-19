export type ProviderImageInput = {
  prompt: string;
  aspectRatio: "1:1" | "3:4" | "4:3" | "16:9" | "9:16";
};

export type ProviderTaskStatus =
  | { state: "queued" }
  | { state: "processing" }
  | { state: "succeeded"; imageUrl: string }
  | { state: "failed"; code: string; message: string; retryable: boolean };

export interface ImageProvider {
  submit(input: ProviderImageInput): Promise<{ taskId: string }>;
  getStatus(taskId: string): Promise<ProviderTaskStatus>;
}

export class ProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, retryable: boolean, message: string) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.retryable = retryable;
  }
}

export class ProviderRejectedError extends ProviderError {
  constructor(code = "provider_rejected") {
    super(code, false, "Image request was rejected");
    this.name = "ProviderRejectedError";
  }
}
