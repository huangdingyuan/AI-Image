export class GenerationUnverifiedEmailError extends Error {
  readonly code = "unverified_email";

  constructor() {
    super("Email must be verified before generating images");
    this.name = "GenerationUnverifiedEmailError";
  }
}

export class GenerationAuthorizationError extends Error {
  readonly code = "unauthorized";

  constructor() {
    super("Generation requires an active user account");
    this.name = "GenerationAuthorizationError";
  }
}

export class UnfinishedBatchLimitError extends Error {
  readonly code = "rate_limited";
  readonly retryAfterSeconds = 60;

  constructor() {
    super("At most two unfinished generation batches are allowed");
    this.name = "UnfinishedBatchLimitError";
  }
}

export class GenerationBatchNotFoundError extends Error {
  readonly code = "not_found";

  constructor() {
    super("Generation batch not found");
    this.name = "GenerationBatchNotFoundError";
  }
}
