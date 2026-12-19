export class InsufficientCreditsError extends Error {
  readonly code = "insufficient_credits";

  constructor(message = "Insufficient credits") {
    super(message);
    this.name = "InsufficientCreditsError";
  }
}

export class CreditAuthorizationError extends Error {
  readonly code = "FORBIDDEN";

  constructor(message = "FORBIDDEN") {
    super(message);
    this.name = "CreditAuthorizationError";
  }
}

export class CreditAccountNotFoundError extends Error {
  readonly code = "credit_account_not_found";

  constructor(message = "Credit account not found") {
    super(message);
    this.name = "CreditAccountNotFoundError";
  }
}

export class CreditIdempotencyConflictError extends Error {
  readonly code = "idempotency_conflict";

  constructor(message = "Idempotency key was already used for a different operation") {
    super(message);
    this.name = "CreditIdempotencyConflictError";
  }
}

export class GenerationItemNotFoundError extends Error {
  readonly code = "generation_item_not_found";

  constructor(message = "Generation item not found") {
    super(message);
    this.name = "GenerationItemNotFoundError";
  }
}

export class GenerationItemNotFailedError extends Error {
  readonly code = "generation_item_not_failed";

  constructor(message = "Generation item is not failed") {
    super(message);
    this.name = "GenerationItemNotFailedError";
  }
}
