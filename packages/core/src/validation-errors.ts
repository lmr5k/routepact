import type { StandardSchemaV1 } from "./standard-schema.js";

export class ValidationError extends Error {
  readonly status: number;
  override readonly cause: readonly StandardSchemaV1.Issue[];

  constructor(
    message: string,
    status: number,
    cause: readonly StandardSchemaV1.Issue[],
  ) {
    super(message);
    this.name = "ValidationError";
    this.status = status;
    this.cause = cause;
  }
}

export class RequestValidationError extends ValidationError {
  constructor(cause: readonly StandardSchemaV1.Issue[]) {
    super("Request validation failed", 400, cause);
    this.name = "RequestValidationError";
  }
}

export class ResponseValidationError extends ValidationError {
  constructor(cause: readonly StandardSchemaV1.Issue[]) {
    super("Response validation failed", 500, cause);
    this.name = "ResponseValidationError";
  }
}

export class UnsupportedMediaTypeError extends ValidationError {
  constructor(received?: string | null) {
    const message = `Expected a JSON request body, received Content-Type ${
      received ? `"${received}"` : "(none)"
    }`;
    super(message, 415, [{ message }]);
    this.name = "UnsupportedMediaTypeError";
  }
}

export class ResponseContractError extends ValidationError {
  constructor(message: string) {
    super(message, 500, [{ message }]);
    this.name = "ResponseContractError";
  }
}
