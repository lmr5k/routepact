import type z from "zod/v4";

export class ValidationError extends Error {
  readonly status: number;
  override readonly cause: z.ZodError;

  constructor(message: string, status: number, cause: z.ZodError) {
    super(message);
    this.name = "ValidationError";
    this.status = status;
    this.cause = cause;
  }
}

export class RequestValidationError extends ValidationError {
  constructor(cause: z.ZodError) {
    super("Request validation failed", 400, cause);
    this.name = "RequestValidationError";
  }
}

export class ResponseValidationError extends ValidationError {
  constructor(cause: z.ZodError) {
    super("Response validation failed", 500, cause);
    this.name = "ResponseValidationError";
  }
}
