import type { StandardSchemaV1 } from "@routepact/core";

export class ClientValidationError extends Error {
  override readonly cause: unknown;

  constructor(
    field: "response" | "request",
    cause: readonly StandardSchemaV1.Issue[] | unknown,
  ) {
    super(`${field} validation failed`);
    this.name = "ClientValidationError";
    this.cause = cause;
  }
}
